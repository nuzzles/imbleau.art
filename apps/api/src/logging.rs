#[cfg(not(feature = "aws_lambda"))]
use std::sync::atomic::AtomicU64;
#[cfg(not(feature = "aws_lambda"))]
use std::sync::atomic::Ordering;
use std::time::Duration;

use axum::body::Body;
use axum::extract::MatchedPath;
use axum::extract::Request;
use axum::middleware::Next;
use axum::response::IntoResponse;
use axum::response::Response;
#[cfg(feature = "aws_lambda")]
use lambda_http::RequestExt;
use tower::Layer;
use tower::ServiceExt;
use tower_http::classify::ServerErrorsFailureClass;
use tower_http::trace::TraceLayer;
use tracing::Span;
#[cfg(any(feature = "local", feature = "aws_lambda"))]
use tracing_subscriber::filter::Targets;
#[cfg(any(feature = "local", feature = "aws_lambda"))]
use tracing_subscriber::prelude::*;

#[cfg(all(feature = "local", not(feature = "aws_lambda")))]
/// Initialize logging for local development.
pub fn init_dev_logging() {
    tracing_subscriber::registry()
        .with(Targets::new().with_target("art_api", tracing::Level::INFO))
        .with(tracing_subscriber::fmt::layer())
        .init();
}

/// Initialize logging for CloudWatch
#[cfg(feature = "aws_lambda")]
pub fn init_lambda_logging() {
    // CloudWatch supplies timestamps and does not render ANSI colors.
    tracing_subscriber::registry()
        .with(Targets::new().with_target("art_api", tracing::Level::INFO))
        .with(
            tracing_subscriber::fmt::layer()
                .json()
                .with_ansi(false)
                .without_time(),
        )
        .init();
}

#[cfg(not(feature = "aws_lambda"))]
static NEXT_REQUEST_ID: AtomicU64 = AtomicU64::new(1);

fn request_span(request: &axum::http::Request<Body>) -> Span {
    let path = request.uri().path();
    if path == "/swagger-ui" || path.starts_with("/swagger-ui/") {
        return Span::none();
    }
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(MatchedPath::as_str)
        .unwrap_or("unmatched");
    // Lambda context is retained in request extensions by the service adapter.
    // Use AWS's invocation ID so logs correlate across execution environments.
    #[cfg(feature = "aws_lambda")]
    let request_id = request
        .lambda_context_ref()
        .map(|context| context.request_id.as_str());
    #[cfg(not(feature = "aws_lambda"))]
    let request_id = NEXT_REQUEST_ID.fetch_add(1, Ordering::Relaxed);
    tracing::info_span!(
        "http",
        request_id,
        method = %request.method(),
        route,
    )
}

pub async fn trace_request(request: Request, next: Next) -> Response {
    let layer = TraceLayer::new_for_http()
        .make_span_with(request_span)
        .on_request(|_: &Request, span: &Span| {
            if !span.is_disabled() {
                tracing::info!("Request received");
            }
        })
        .on_response(|response: &Response, latency: Duration, span: &Span| {
            if !span.is_disabled() {
                tracing::info!(
                    status = response.status().as_u16(),
                    response_ready_ms = latency.as_millis() as u64,
                    "Response ready"
                );
            }
        })
        .on_failure(|_: ServerErrorsFailureClass, _: Duration, span: &Span| {
            if !span.is_disabled() {
                tracing::error!("Request or response body failed");
            }
        });
    match layer.layer(next).oneshot(request).await {
        Ok(response) => response.into_response(),
        Err(error) => match error {},
    }
}
