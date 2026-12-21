# Use the account's existing confirmed billing destination. Keep one bandwidth
# alarm per environment and monitor production availability separately.
locals {
  alerts = merge({
    traffic = {
      namespace  = "AWS/ApiGateway"
      metric     = "DataProcessed"
      threshold  = 500000000
      dimensions = { ApiId = aws_apigatewayv2_api.api.id }
    }
    }, var.environment == "prod" ? {
    inquiries = {
      namespace  = "ImbleauArt"
      metric     = "InquiryLimitReached"
      threshold  = 1
      dimensions = {}
    }
    errors = {
      namespace  = "AWS/ApiGateway"
      metric     = "5xx"
      threshold  = 3
      dimensions = { ApiId = aws_apigatewayv2_api.api.id }
    }
    throttles = {
      namespace  = "AWS/Lambda"
      metric     = "Throttles"
      threshold  = 3
      dimensions = { FunctionName = aws_lambda_function.api.function_name }
    }
  } : {})
}

resource "aws_cloudwatch_metric_alarm" "gallery" {
  for_each            = local.alerts
  alarm_name          = "${local.api_name}-${each.key}"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = ["arn:aws:sns:us-east-1:${data.aws_caller_identity.current.account_id}:Billing-Alarms"]
}

# The application logs a constant message without visitor data when the
# quota blocks mail. Emit a metric only when that event actually occurs.
resource "aws_cloudwatch_log_metric_filter" "inquiry_limit" {
  count          = var.environment == "prod" ? 1 : 0
  name           = "inquiry-limit"
  pattern        = "\"Daily inquiry limit reached\""
  log_group_name = aws_cloudwatch_log_group.gallery.name

  metric_transformation {
    name      = "InquiryLimitReached"
    namespace = "ImbleauArt"
    value     = "1"
  }
}
