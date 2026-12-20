mod auth;
pub mod db;
mod gallery;
mod mcp;
mod photos;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use gallery::{Change, Details, Page, Painting, Selection};
use serde_json::{Value, json};
use std::{env, sync::Arc};

type Result<T> = std::result::Result<T, Error>;
type Shared = Arc<App>;

pub struct App {
    db: db::Database,
    aws: Option<Cloud>,
    key: String,
    origin: String,
}

struct Cloud {
    ses: aws_sdk_sesv2::Client,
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
                "The painting changed. Read it again before saving.",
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
            if matches!(err.code().as_deref(), Some("40001" | "OC000")) {
                return Error::Conflict;
            }
            eprintln!("SQL operation failed: {:?}", err.code());
        }
        Error::Internal
    }
}
impl From<anyhow::Error> for Error {
    fn from(_: anyhow::Error) -> Self {
        eprintln!("Database connection failed");
        Error::Internal
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Error::Internal
    }
}

async fn health() -> Json<Value> {
    Json(json!({"status":"ok"}))
}
async fn whoami() -> Json<Value> {
    Json(json!({"role":"artist"}))
}
async fn list(State(app): State<Shared>, Query(page): Query<Page>) -> Result<Json<Vec<Painting>>> {
    Ok(Json(app.list(page).await?))
}
async fn read(State(app): State<Shared>, Path(id): Path<String>) -> Result<Json<Painting>> {
    Ok(Json(app.get(&id).await?))
}
async fn create(State(app): State<Shared>, Json(details): Json<Details>) -> Result<Json<Painting>> {
    Ok(Json(app.create(details).await?))
}
async fn edit(State(app): State<Shared>, Json(change): Json<Change>) -> Result<Json<Painting>> {
    Ok(Json(app.edit(change).await?))
}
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
async fn upload(
    State(app): State<Shared>,
    Path(target): Path<Selection>,
    data: axum::body::Bytes,
) -> Result<Json<Painting>> {
    Ok(Json(app.photo(target, data.to_vec()).await?))
}

fn router(app: Shared) -> Router {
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
    private
        .route("/", get(health))
        .route("/health", get(health))
        .route(
            "/forgot",
            post(auth::forgot).layer(DefaultBodyLimit::max(1024)),
        )
        .with_state(app)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let app = Arc::new(configure().await?);
    anyhow::ensure!(
        app.key.len() >= 32 && app.key.bytes().all(|c| c.is_ascii_graphic()),
        "Invalid gallery key configuration"
    );
    let router = router(app);
    #[cfg(feature = "aws-lambda")]
    lambda_http::run(router)
        .await
        .map_err(anyhow::Error::from_boxed)?;
    #[cfg(not(feature = "aws-lambda"))]
    axum::serve(
        tokio::net::TcpListener::bind("127.0.0.1:9000").await?,
        router,
    )
    .await?;
    Ok(())
}

#[cfg(feature = "aws-lambda")]
async fn configure() -> anyhow::Result<App> {
    let sdk = aws_config::load_defaults(aws_config::BehaviorVersion::latest()).await;
    let key = aws_sdk_secretsmanager::Client::new(&sdk)
        .get_secret_value()
        .secret_id(env::var("GALLERY_SECRET_ARN")?)
        .send()
        .await?
        .secret_string
        .ok_or_else(|| anyhow::anyhow!("Gallery secret missing"))?;
    Ok(App {
        key,
        origin: env::var("API_ORIGIN")?,
        db: db::Database::Dsql(env::var("DSQL_ENDPOINT")?),
        aws: Some(Cloud {
            ses: aws_sdk_sesv2::Client::new(&sdk),
            s3: aws_sdk_s3::Client::new(&sdk),
            bucket: env::var("PHOTO_BUCKET")?,
            sender: env::var("SENDER")?,
        }),
    })
}
#[cfg(not(feature = "aws-lambda"))]
async fn configure() -> anyhow::Result<App> {
    Ok(App {
        db: db::Database::Local(env::var("DATABASE_URL")?),
        aws: None,
        key: env::var("SERVICE_API_KEY")?,
        origin: "http://127.0.0.1:9000".into(),
    })
}
