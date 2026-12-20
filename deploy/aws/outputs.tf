output "app_url" {
  description = "The deployed app."
  value       = "https://${var.domain_name}"
}

output "alb_dns_name" {
  description = "ALB hostname (the app A/AAAA records alias to this)."
  value       = try(aws_lb.main[0].dns_name, null)
}

output "ecr_server_repo" {
  description = "Push the server image here (see push-images.sh)."
  value       = try(aws_ecr_repository.repos["papyr-server"].repository_url, null)
}

output "ecr_compiler_repo" {
  description = "Push the compiler image here."
  value       = try(aws_ecr_repository.repos["papyr-compiler"].repository_url, null)
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}

output "ecs_service" {
  value = try(aws_ecs_service.app[0].name, null)
}

output "github_infra_role_arn" {
  description = "Assume this from the infra repo's CI (empty github_infra_repo → null)."
  value       = try(aws_iam_role.github_infra[0].arn, null)
}

output "github_deploy_role_arn" {
  description = "Assume this from the app repo's image-deploy workflow for target=production (GitHub variable AWS_DEPLOY_ROLE_ARN; empty github_deploy_repo → null)."
  value       = try(aws_iam_role.github_deploy["deploy"].arn, null)
}

output "github_staging_deploy_role_arn" {
  description = "Assume this for target=staging (GitHub variable AWS_STAGING_DEPLOY_ROLE_ARN; null without staging or github_deploy_repo)."
  value       = try(aws_iam_role.github_deploy["deploy_staging"].arn, null)
}

output "staging_url" {
  description = "The staging deployment (null when staging_domain_name is empty)."
  value       = local.staging_enabled ? "https://${var.staging_domain_name}" : null
}

output "dns_records" {
  description = "Records to create at the DNS host when route53_zone_name is empty (null otherwise). Certificate validation records appear once the certificate exists."
  value = local.route53 ? null : concat(
    [{
      name  = var.domain_name
      type  = var.app_ipv4 != "" ? "A" : "CNAME"
      value = var.app_ipv4 != "" ? var.app_ipv4 : try(aws_lb.main[0].dns_name, "")
    }],
    [for dvo in aws_acm_certificate.main.domain_validation_options : {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
    }],
    var.enable_ses ? concat(
      [for t in aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens : {
        name  = "${t}._domainkey.${var.domain_name}"
        type  = "CNAME"
        value = "${t}.dkim.amazonses.com"
      }],
      [
        { name = local.ses_mail_from, type = "MX", value = "10 feedback-smtp.${var.region}.amazonses.com" },
        { name = local.ses_mail_from, type = "TXT", value = "v=spf1 include:amazonses.com ~all" },
        { name = "_dmarc.${var.domain_name}", type = "TXT", value = "v=DMARC1; p=none;" },
      ]
    ) : [],
    local.staging_enabled ? concat(
      [{ name = var.staging_domain_name, type = "CNAME", value = aws_lb.main[0].dns_name }],
      [for dvo in aws_acm_certificate.staging[0].domain_validation_options : {
        name  = dvo.resource_record_name
        type  = dvo.resource_record_type
        value = dvo.resource_record_value
      }]
    ) : []
  )
}
