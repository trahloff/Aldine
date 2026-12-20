# Aldine on AWS (serverless, all-IaC)

> **Note:** the app is named **Aldine**; AWS resource names (cluster `papyr`,
> ECR `papyr-server`/`papyr-compiler`, SSM `/papyr/*`) keep the legacy prefix
> to avoid a destroy/recreate of live infrastructure.

Deploys Aldine to `https://latex.example.com` on **AWS Fargate** — no servers
to manage, everything as Terraform. This is the cheapest AWS shape that actually
fits the app; see [Why this architecture](#why-this-architecture-and-not-pure-lambda).

## What gets created

```
Route53  latex.example.com ─(alias)─►  ALB ─► Fargate task ── EFS (/data, /secrets)
ACM      TLS cert (DNS-validated)                     ├─ server  container  (:3000)
                                                       └─ compiler container (:4020, localhost)
ECR      papyr-server, papyr-compiler images
SSM      OAuth/API secrets (SecureString) ─► injected into the server
```

- **One Fargate service, two containers** sharing an EFS filesystem. The compiler
  is reached over `localhost:4020` (same task network namespace).
- **No NAT gateway** (tasks run in public subnets with locked-down inbound) —
  saves ~$32/mo, the usual "cheap AWS" trap.
- **EFS** holds the git repos + JSON datastore, so replacing/redeploying the task
  loses nothing. `/secrets` is a **separate access point the compiler never
  mounts**, preserving the code's rule that the compiler can't read API keys.
- **Daily EFS backups** via AWS Backup (`aws_efs_backup_policy`, the built-in
  `aws/efs` vault, 35-day retention). EFS is the only copy of every user's
  work — restore a point-in-time copy from the AWS Backup console if anything
  is ever lost or fat-fingered.

## The compiler is not sandboxed here as it is under compose

The compose files give the compiler, which runs untrusted TeX, a network
with no route out and no reach to anything but the app. This stack does
not: the compiler is a second container in the app's task, so it shares the
task's network namespace and security group and the task role. Code that
escapes TeX inside it could reach the internet and the app on
`localhost:3000`, and use the task role's credentials (`ses:SendEmail`, and
ECS Exec when enabled). Both containers serve as the unprivileged user
`aldine` without the capabilities the task drops, but that limits what
such code can do to the files, not where it can connect. Separating the
compiler into its own service, in a security group with no egress, reached
through Service Connect and without a task role, is not built. Prefer the
compose stacks where users are not trusted.

## Prerequisites

1. **AWS account + SSO configured** (`aws configure sso`, then `aws sso login --profile papyr`).
   Pick the region once, in `terraform.tfvars`. Terraform defaults to
   `eu-central-1` and the helper scripts read the same file, so a region set in
   only one of the two is the usual cause of `docker push` failing with
   "repository does not exist".
2. **The hosted zone `example.com` already exists in Route53** in this account.
   (Registering/delegating the domain is a one-time manual step Terraform doesn't do.)
   If the domain's DNS is hosted elsewhere (Cloudflare, your registrar), set
   `route53_zone_name = ""`: Terraform then writes no records, and
   `terraform output dns_records` lists the ones to create there. The first
   apply waits for the certificate until its validation record exists.
3. `terraform` (or `tofu`) ≥ 1.6, `docker` with buildx, `aws` CLI.

## Deploy

```bash
cd deploy/aws
cp terraform.tfvars.example terraform.tfvars   # fill in secret_env (gitignored)
export AWS_PROFILE=papyr                        # or export AWS_ACCESS_KEY_ID / _SECRET_ACCESS_KEY

./deploy.sh        # preflight → terraform apply → build+push images → wait → smoke-test the URL
```

`deploy.sh` is idempotent and fails early with a clear reason if a prerequisite
is missing (no creds, Route53 zone absent, Docker daemon off, empty tfvars). To
run the steps by hand instead:

```bash
terraform init && terraform apply     # infra + empty ECR repos + the ECS service
./push-images.sh                      # build server+compiler (arm64) → ECR → roll the service
aws ecs wait services-stable --cluster papyr --services papyr
```

DNS + the ACM cert validate automatically through the Route53 zone (a few minutes
on first apply). When it's stable, open **https://latex.example.com**.

### OAuth redirect URLs

Update the Google / GitHub OAuth apps so their callback URLs point at the new host:

- Google:  `https://latex.example.com/api/auth/oauth/google/callback`
- GitHub sync: `https://latex.example.com/api/github/oauth/callback`

Set the corresponding client id/secret in `secret_env`.

## Updating the app later

- **New app version:** run the **Deploy to AWS** GitHub Action (manual trigger,
  ships images via OIDC without touching infra). It tags both images with the
  commit SHA and registers a task definition pinned to those tags, so the
  running revision always answers "which commit is this?":
  ```bash
  aws ecs describe-services --cluster papyr --services papyr \
    --query 'services[0].taskDefinition'      # → the revision; its image tag is the SHA
  ```
  `./push-images.sh` is the fallback from an authenticated machine. It pushes
  `:latest`, which is *not* SHA-pinned, so prefer the Action.
- **Rolling back:** run the **Rollback AWS deploy** Action. An empty input takes
  the previous task-definition revision; pass a revision number to go further
  back. Nothing is rebuilt, so it takes about as long as one deploy cycle.
- **Infra change:** edit the `.tf` files → `terraform apply`.
- **A shell in the running container** (`enable_ecs_exec = true`, then one
  deploy so the task starts with it): needs the
  [Session Manager plugin](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html)
  on your machine and `ecs:ExecuteCommand` on your IAM principal.
  ```bash
  TASK=$(aws ecs list-tasks --cluster papyr --service-name papyr --query 'taskArns[0]' --output text)
  aws ecs execute-command --cluster papyr --task "$TASK" --container server \
    --interactive --command "/bin/sh"
  ```
  The JSON datastore lives under `META_DIR` (`/secrets` in the task), so
  `users.json` there is the account list. The task sets
  `ALDINE_DATASTORE=json`: `/secrets` is EFS, an NFS volume, where SQLite's
  file locking is not reliable. Leave it off when nobody needs it:
  it is a door into the container that IAM alone guards.

The ECS deployment circuit breaker also rolls back on its own if the new tasks
never reach a healthy state.

## Staging on the same load balancer (optional)

Set `staging_domain_name` (a hostname in the same Route53 zone) and apply:

```hcl
staging_domain_name    = "staging.latex.example.com"
staging_env            = { ALDINE_MCP = "1" }   # anything you want to try before prod (agent_api = true turns it on for prod)
staging_secret_env     = { OPENROUTER_API_KEY = "..." }  # staging's own keys; prod's never reach it
github_deploy_branches = ["my-feature"]         # branches CI may deploy to staging
```

That adds a second certificate on the HTTPS listener, a host-header rule to a
second target group, and a second Fargate Spot service (`papyr-staging`) with
its own security groups, EFS filesystem, log group (`/papyr/staging`), ECR
repositories (`papyr-staging-server`, `papyr-staging-compiler`), SSM secrets
(`/papyr/staging/*`), execution role and deploy role. It shares only the VPC,
the load balancer and the cluster with prod. Staging runs whatever a feature
branch pushes, so nothing it can reach is a prod asset: its tasks are not in
the security group the prod filesystem admits, its execution role can read
only its own parameters, and the role a feature branch assumes can push and
roll staging alone. OAuth sign-in works on staging only with OAuth apps of its
own in `staging_secret_env`; password sign-in always works (`ALDINE_SSO_ONLY`
is not inherited). Cost is roughly one extra Spot task plus a few GB of EFS.

Set the repository variable `AWS_STAGING_DEPLOY_ROLE_ARN` to the
`github_staging_deploy_role_arn` output, then deploy a branch from the Actions
tab: **Deploy to AWS → branch: my-feature → target: staging**. Roll back the
same way with **Rollback AWS deploy → target: staging**. Scale the service to
0 in the console to pause it; unset `staging_domain_name` and apply to remove
it entirely (the EFS filesystem goes with it — staging data is disposable by
design).

Upgrading a staging that predates the split: the apply moves the service into
its own security group and registers a task definition on the new repositories
and role, but the running task keeps the old revision until the next
**Deploy to AWS → target: staging** run, which also fills the new repositories.

## Cost (eu-central-1, low traffic, ballpark)

| Item | ~Monthly |
|------|----------|
| Application Load Balancer (fixed) | $16–18 |
| Fargate task, 1 vCPU / 3 GB, always-on **Spot** | $8–12 |
| EFS (a few GB, with IA lifecycle) | $1–3 |
| Route53 hosted zone + queries | $0.50 |
| ECR storage, CloudWatch logs, data transfer | $1–3 |
| **Total** | **~$27–37/mo** |

On-demand Fargate (`use_fargate_spot = false`) adds ~$15/mo for reclaim-proof
stability. The ALB is the dominant fixed cost — see below.

## Why this architecture (and not "pure Lambda")

Aldine is a **stateful real-time server**: it holds live Yjs documents in memory
and serves persistent `/collab` WebSockets, runs a **multi-GB TeX Live** compiler,
and keeps project state as **git repos on a filesystem**. That shape doesn't fit
scale-to-zero Lambda without rewriting the collaboration layer onto API Gateway
WebSockets + a shared document store, and the compiler's image size makes Lambda
cold starts painful. Fargate is the "serverless" (no VMs, no patching) option that
runs the app as-is.

Consequences worth knowing:

- **No true scale-to-zero.** The ALB + one small task are always on (~$27/mo floor).
  A single small VM would be cheaper but isn't serverless — that's the tradeoff you
  chose. Genuine scale-to-zero would need the collab-layer rewrite above.
- **Single task by default.** Collaboration is per-node; `desired_count` stays 1
  unless you also set `REDIS_URL` (+ sticky routing) so multiple tasks share docs.
- **Fargate Spot** can reclaim the task (~2 min notice); the app autosaves open
  docs on `SIGTERM`. Set `use_fargate_spot = false` to avoid that.

## Teardown

```bash
./teardown.sh          # empties ECR, then terraform destroy
```

> EFS is deleted with the stack — **back up `/data` first** if it holds real
> projects (`aws efs` / mount + copy, or the app's GitHub sync).
