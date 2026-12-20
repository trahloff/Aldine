# The hosted zone must already exist (registering/delegating a domain is a
# one-time manual step). We look it up and add records under it. With
# route53_zone_name empty the domain's DNS lives elsewhere: no record is
# written, and output dns_records lists what to create there.
locals {
  route53 = var.route53_zone_name != ""
}

data "aws_route53_zone" "main" {
  count        = local.route53 ? 1 : 0
  name         = var.route53_zone_name
  private_zone = false
}

# Point the app domain at the ALB (free alias record, no CloudFront needed),
# or at a box outside AWS when app_ipv4 is set (deploy/hetzner).
resource "aws_route53_record" "app" {
  count   = local.route53 ? 1 : 0
  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = var.domain_name
  type    = "A"
  ttl     = var.app_ipv4 != "" ? 300 : null
  records = var.app_ipv4 != "" ? [var.app_ipv4] : null

  lifecycle {
    precondition {
      condition     = var.fargate || var.app_ipv4 != ""
      error_message = "Without Fargate there is no ALB to point at: set app_ipv4."
    }
  }

  dynamic "alias" {
    for_each = var.app_ipv4 == "" ? [1] : []
    content {
      name                   = aws_lb.main[0].dns_name
      zone_id                = aws_lb.main[0].zone_id
      evaluate_target_health = true
    }
  }
}

moved {
  from = aws_route53_record.app
  to   = aws_route53_record.app[0]
}
