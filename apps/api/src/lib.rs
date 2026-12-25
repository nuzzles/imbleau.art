mod auth;
mod daily;
mod draft;
pub use art_db as db;
mod gallery;
pub mod logging;
mod mcp;
mod pages;
mod photos;
#[cfg(feature = "local")]
pub use photos::backfill;
mod profile;
mod public;
pub mod service;
mod site_header;

use axum::http::{HeaderMap, header};
use axum::response::Redirect;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use gallery::{Change, Details, NewPainting, Page, Painting, Selection};
use serde_json::{Value, json};
use std::sync::Arc;
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

#[derive(OpenApi)]
#[openapi(
    info(title = "imbleau.art Gallery API", description = "Browse published works and send inquiries without a key. Use the artist key to manage paintings and photos. Gallery administration requires a browser session issued through email or MCP."),
    components(schemas(daily::DailySize)),
    paths(health, daily::daily_art, daily::daily_image, draft::setup_guide, draft::email_setup, profile::public_profile, profile::public_portrait, profile::admin_profile, profile::admin_portrait, profile::save_profile, profile::decide_profile, pages::public_page, pages::admin_page, pages::save_page, pages::decide_page, pages::public_cv, pages::admin_cv, site_header::public_header, site_header::admin_header, site_header::save_header, site_header::decide_header, draft::add_painting, draft::save_painting, draft::change_status, draft::signed_in, draft::catalog, draft::sign_in, draft::image, draft::exchange, draft::logout, public::catalog, public::work, public::image, public::inquire, whoami, auth::forgot, list, read, create, edit, upload, preview, mcp::service),
    modifiers(&SecurityAddon),
    tags((name = "Service"), (name = "Drafts", description = "Gallery administration through email or MCP"), (name = "Gallery"), (name = "Paintings"), (name = "Photos"), (name = "MCP"))
)]
pub struct ApiDoc;

struct SecurityAddon;

impl utoipa::Modify for SecurityAddon {
    fn modify(&self, api: &mut utoipa::openapi::OpenApi) {
        use utoipa::openapi::security::{ApiKey, ApiKeyValue, SecurityScheme};
        api.components
            .get_or_insert_with(Default::default)
            .add_security_scheme(
                "draft_view",
                SecurityScheme::ApiKey(ApiKey::Cookie(ApiKeyValue::new("__Host-gallery_admin"))),
            );
        api.components
            .get_or_insert_with(Default::default)
            .add_security_scheme(
                "service_api_key",
                SecurityScheme::ApiKey(ApiKey::Header(ApiKeyValue::new("X-API-Key"))),
            );
    }
}

type Result<T> = std::result::Result<T, Error>;
type Shared = Arc<App>;

pub struct App {
    db: db::Database,
    aws: Option<Cloud>,
    key: String,
    origin: String,
}

impl App {
    fn site(&self) -> &'static str {
        match self.origin.as_str() {
            "https://api.imbleau.art" => "https://imbleau.art",
            "https://api-dev.imbleau.art" => "https://dev.imbleau.art",
            "https://api-stg.imbleau.art" => "https://stg.imbleau.art",
            _ => "http://localhost:5173",
        }
    }
}

struct Cloud {
    ses: aws_sdk_sesv2::Client,
    cdn: aws_sdk_cloudfront::Client,
    distribution: String,
    s3: aws_sdk_s3::Client,
    bucket: String,
    sender: String,
}

pub enum Error {
    Bad(&'static str),
    Conflict,
    Missing,
    Internal,
}

impl Error {
    fn parts(&self) -> (StatusCode, &'static str) {
        match self {
            Error::Bad(msg) => (StatusCode::BAD_REQUEST, msg),
            Error::Missing => (StatusCode::NOT_FOUND, "Painting not found"),
            Error::Conflict => (
                StatusCode::CONFLICT,
                "This item changed. Read it again before saving.",
            ),
            Error::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gallery operation failed",
            ),
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, message) = self.parts();
        (status, Json(json!({"error":message}))).into_response()
    }
}

impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        if let Some(err) = e.as_database_error() {
            if matches!(err.code().as_deref(), Some("40001" | "OC000" | "OC001")) {
                return Error::Conflict;
            }
            tracing::error!(sqlstate = ?err.code(), "SQL operation failed");
        }
        Error::Internal
    }
}
impl From<anyhow::Error> for Error {
    fn from(error: anyhow::Error) -> Self {
        if let Ok(sql) = error.downcast::<sqlx::Error>() {
            return sql.into();
        }
        tracing::error!("Database connection failed");
        Error::Internal
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Error::Internal
    }
}

// Browsers land on Swagger. Preserve the original JSON probe for API clients.
async fn index(headers: HeaderMap) -> Response {
    let html = headers
        .get_all(header::ACCEPT)
        .iter()
        .filter_map(|h| h.to_str().ok())
        .flat_map(|value| value.split(','))
        .any(|mime| mime.split(';').next().unwrap_or_default().trim() == "text/html");
    let mut response = if html {
        Redirect::temporary("/swagger-ui/").into_response()
    } else {
        health().await.into_response()
    };
    response
        .headers_mut()
        .insert(header::VARY, header::HeaderValue::from_static("Accept"));
    response
}

/// Check service health.
#[utoipa::path(get, path = "/health", tag = "Service",
    responses((status = 200, description = "API is online", body = Object, example = json!({"status":"ok"}))))]
async fn health() -> Json<Value> {
    Json(json!({"status":"ok"}))
}

/// Verify the artist key.
#[utoipa::path(get, path = "/whoami", tag = "Service",
    security(("service_api_key" = [])),

    responses(
        (status = 200, description = "Authenticated artist", body = Object, example = json!({"role":"artist"})),
        (status = 401, description = "Missing or invalid X-API-Key")
    )
)]
async fn whoami() -> Json<Value> {
    Json(json!({"role":"artist"}))
}

/// List up to 50 paintings.
#[utoipa::path(get, path = "/paintings", tag = "Paintings",
    security(("service_api_key" = [])),
    params(("after" = Option<String>, Query, description = "Last ID from the previous page")),
    responses(
        (status = 200, description = "Catalog page", body = [Painting]),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn list(State(app): State<Shared>, Query(page): Query<Page>) -> Result<Json<Vec<Painting>>> {
    Ok(Json(app.list(page).await?))
}

/// Read a painting.
#[utoipa::path(get, path = "/paintings/{id}", tag = "Paintings",
    security(("service_api_key" = [])),
    params(("id" = String, Path, description = "Painting ID")),
    responses(
        (status = 200, description = "Painting with current revision", body = Painting),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 404, description = "Painting or photo not found"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn read(State(app): State<Shared>, Path(id): Path<String>) -> Result<Json<Painting>> {
    Ok(Json(app.get(&id).await?))
}

/// Create a private draft.
#[utoipa::path(post, path = "/paintings", tag = "Paintings",
    security(("service_api_key" = [])),
    request_body(content = NewPainting, example = json!({"title":"Morning", "painted_on":"2024-05-12", "availability":"available"})),
    responses(
        (status = 200, description = "Painting with current revision", body = Painting),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 400, description = "Invalid input"),
        (status = 422, description = "Invalid JSON fields"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn create(
    State(app): State<Shared>,
    Json(details): Json<NewPainting>,
) -> Result<Json<Painting>> {
    Ok(Json(app.create(details, None).await?))
}

/// Update details, price or visibility using the latest revision.
#[utoipa::path(patch, path = "/paintings", tag = "Paintings",
    security(("service_api_key" = [])),
    request_body(content = Change, example = json!({"id":"painting-id","revision":1,"price_usd_cents":40000})),
    responses(
        (status = 200, description = "Painting with current revision", body = Painting),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 400, description = "Invalid input"),
        (status = 404, description = "Painting or photo not found"),
        (status = 409, description = "Revision changed. Read the painting again."),
        (status = 422, description = "Invalid JSON fields"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn edit(State(app): State<Shared>, Json(change): Json<Change>) -> Result<Json<Painting>> {
    Ok(Json(app.edit(change).await?))
}

// OpenAPI binary format makes browsers and Hey API treat these as files.
#[derive(utoipa::ToSchema)]
#[schema(value_type = String, format = Binary)]
struct ImageBytes(#[allow(dead_code)] Vec<u8>);

/// View the JPEG preview without original metadata.
#[utoipa::path(get, path = "/paintings/{id}/photo", tag = "Photos",
    security(("service_api_key" = [])),
    params(("id" = String, Path, description = "Painting ID")),
    responses(
        (status = 200, description = "JPEG preview", body = inline(ImageBytes), content_type = "image/jpeg"),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 404, description = "Painting or photo not found"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn preview(State(app): State<Shared>, Path(id): Path<String>) -> Result<Response> {
    Ok((
        [
            ("content-type", "image/jpeg"),
            ("cache-control", "private, no-store"),
        ],
        app.preview_bytes(&id).await?,
    )
        .into_response())
}

/// Attach a JPEG, PNG or WebP file up to 4 MiB to a draft.
#[utoipa::path(put, path = "/paintings/{id}/photo/{revision}", tag = "Photos",
    security(("service_api_key" = [])),
    params(("id" = String, Path, description = "Draft ID"), ("revision" = i64, Path, description = "Current revision")),
    request_body(content((inline(ImageBytes) = "image/jpeg"), (inline(ImageBytes) = "image/png"), (inline(ImageBytes) = "image/webp"))),
    responses(
        (status = 200, description = "Painting with current revision", body = Painting),
        (status = 401, description = "Missing or invalid X-API-Key"),
        (status = 400, description = "Invalid input"),
        (status = 404, description = "Painting or photo not found"),
        (status = 409, description = "Revision changed. Read the painting again."),
        (status = 413, description = "Photo exceeds 4 MiB"),
        (status = 500, description = "Gallery operation failed")
    )
)]
async fn upload(
    State(app): State<Shared>,
    Path(target): Path<Selection>,
    data: axum::body::Bytes,
) -> Result<Json<Painting>> {
    Ok(Json(app.photo(target, data.to_vec()).await?))
}

pub fn router(app: App) -> anyhow::Result<Router> {
    anyhow::ensure!(
        app.key.len() >= 32 && app.key.bytes().all(|c| c.is_ascii_graphic()),
        "Invalid gallery key configuration"
    );
    let app = Arc::new(app);
    let private = Router::new()
        .route("/whoami", get(whoami))
        .route("/paintings", get(list).post(create).patch(edit))
        .route("/paintings/{id}", get(read))
        .route("/paintings/{id}/photo", get(preview))
        .route(
            "/paintings/{id}/photo/{revision}",
            put(upload).layer(DefaultBodyLimit::max(photos::MAX)),
        )
        .route_service("/mcp", mcp::service(app.clone()))
        .route_layer(axum::middleware::from_fn_with_state(
            app.clone(),
            auth::authenticate,
        ));
    use tower_http::cors::CorsLayer;
    let site = app.site();
    let daily = Router::new()
        .route("/today.json", get(daily::daily_art))
        .route("/today.jpg", get(daily::daily_image))
        .layer(
            CorsLayer::new()
                .allow_origin(tower_http::cors::Any)
                .allow_methods([axum::http::Method::GET, axum::http::Method::HEAD]),
        );
    let gallery = Router::new()
        .route("/gallery/pages/{page}", get(pages::public_page))
        .route("/gallery/cv.pdf", get(pages::public_cv))
        .route("/gallery/header", get(site_header::public_header))
        .route("/gallery/profile", get(profile::public_profile))
        .route("/gallery/profile/portrait", get(profile::public_portrait))
        .route("/gallery", get(public::catalog))
        .route("/gallery/{id}", get(public::work))
        .route("/gallery/{id}/preview", get(public::image))
        .route(
            "/gallery/inquiries",
            post(public::inquire).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .layer(
            CorsLayer::new()
                .allow_origin(header::HeaderValue::from_static(site))
                .allow_methods([axum::http::Method::GET, axum::http::Method::POST])
                .allow_headers([header::CONTENT_TYPE]),
        );
    Ok(private
        .merge(gallery)
        .merge(daily)
        .merge(draft::routes(&app))
        .route("/", get(index))
        .route("/health", get(health))
        .route(
            "/forgot",
            post(auth::forgot).layer(DefaultBodyLimit::max(1024)),
        )
        .with_state(app)
        .merge(SwaggerUi::new("/swagger-ui").url("/openapi.json", ApiDoc::openapi()))
        .route(
            "/swagger-ui/swagger-initializer.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
                    include_str!("swagger_initializer.js"),
                )
            }),
        )
        .layer(axum::middleware::from_fn(logging::trace_request)))
}
