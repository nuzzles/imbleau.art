use crate::{Error, Page, Result, Shared, auth, public};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tower_http::cors::CorsLayer;
use uuid::Uuid;

const COOKIE: &str = "__Host-gallery_view";
const SESSION_SECONDS: i64 = 8 * 60 * 60;

pub fn site(app: &Shared) -> Option<&'static str> {
    if app.aws.is_none() {
        Some("http://localhost:5173")
    } else {
        mirror(&app.origin)
    }
}

fn mirror(api: &str) -> Option<&'static str> {
    match api {
        "https://api-dev.imbleau.art" => Some("https://draft-dev.imbleau.art"),
        "https://api-stg.imbleau.art" => Some("https://draft-stg.imbleau.art"),
        "https://api.imbleau.art" => Some("https://draft.imbleau.art"),
        _ => None,
    }
}

fn now() -> Result<i64> {
    Ok(std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| Error::Internal)?
        .as_secs() as i64)
}

fn digest(kind: &str, secret: &str) -> String {
    STANDARD.encode(Sha256::digest(format!("{kind}:{secret}")))
}

fn random() -> String {
    Uuid::new_v4().simple().to_string()
}

// MCP links open immediately and may select a specific painting.
pub async fn link(app: &Shared, id: Option<String>) -> Result<String> {
    let host = site(app).ok_or(Error::Internal)?;
    let painting = match id {
        Some(id) => {
            let p = app.get(&id).await?;
            if !public::Audience::Artist.includes(&p) {
                return Err(Error::Missing);
            }
            format!("&painting={}", p.id)
        }
        None => String::new(),
    };
    let token = random();
    app.db
        .save_access(&digest("link", &token), now()?, 120)
        .await?;
    let query = if app.aws.is_none() { "?draft" } else { "" };
    Ok(format!("{host}/{query}#access={token}{painting}"))
}

pub async fn email_link(app: &Shared, time: i64) -> Result<String> {
    let host = site(app).ok_or(Error::Internal)?;
    let token = random();
    app.db
        .save_access(&digest("link", &token), time, 15 * 60)
        .await?;
    Ok(format!("{host}/?code={token}"))
}

pub fn preview_message(link: &str) -> anyhow::Result<aws_sdk_sesv2::types::Message> {
    auth::text_message(
        "Open your private gallery",
        format!(
            "Follow this link to view your paintings and drafts:\n\n{link}\n\nThis link works once and expires in 15 minutes. It gives you read-only access for 8 hours. Keep it private. If you didn’t request it, you can ignore this email."
        ),
    )
}

/// Send a read-only, single-use preview link to an imbleau.com or imbleau.art mailbox.
#[utoipa::path(post,path="/draft/sign-in", operation_id="request_draft_link",tag="Drafts",request_body=auth::Recovery,
    responses((status=202,description="Request accepted"),(status=400,description="Use an eligible mailbox"),
              (status=429,description="Please wait before requesting another link"),(status=500,description="Unable to send mail")))]
async fn sign_in(
    State(app): State<Shared>,
    Json(input): Json<auth::Recovery>,
) -> Result<StatusCode> {
    let email = input.address().ok_or(Error::Bad(
        "Use an imbleau.com or imbleau.art email address",
    ))?;
    auth::deliver(&app, &email, auth::Mail::Preview).await
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Handoff {
    token: String,
}

fn cookie(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .filter_map(|s| s.trim().split_once('='))
        .find_map(|(name, value)| (name == COOKIE && value.len() == 32).then_some(value))
}

fn session_response(secret: &str, age: i64) -> Response {
    let value =
        format!("{COOKIE}={secret}; Path=/; Max-Age={age}; Secure; HttpOnly; SameSite=Strict");
    (StatusCode::NO_CONTENT, [(header::SET_COOKIE, value)]).into_response()
}

/// Exchange a single-use email or MCP link for a read-only browser session.
#[utoipa::path(post,path="/draft/session",tag="Drafts",request_body=Handoff,
    responses((status=204,description="Browser signed in"),(status=401,description="Expired or consumed link")))]
async fn exchange(State(app): State<Shared>, Json(input): Json<Handoff>) -> Result<Response> {
    let time = now()?;
    if input.token.len() != 32
        || !app
            .db
            .take_access(&digest("link", &input.token), time)
            .await?
    {
        return Ok(StatusCode::UNAUTHORIZED.into_response());
    }
    let secret = random();
    app.db
        .save_access(&digest("session", &secret), time, SESSION_SECONDS)
        .await?;
    Ok(session_response(&secret, SESSION_SECONDS))
}

/// Revoke the current read-only session.
#[utoipa::path(post,path="/draft/logout",tag="Drafts",security(("draft_view"=[])),
    responses((status=204,description="Signed out")))]
async fn logout(State(app): State<Shared>, headers: HeaderMap) -> Result<Response> {
    if let Some(value) = cookie(&headers) {
        app.db
            .take_access(&digest("session", value), now()?)
            .await?;
    }
    Ok(session_response("", 0))
}

async fn authorize(State(app): State<Shared>, req: Request, next: Next) -> Result<Response> {
    if let Some(value) = cookie(req.headers())
        && app
            .db
            .check_access(&digest("session", value), now()?)
            .await?
    {
        return Ok(next.run(req).await);
    }
    Ok(StatusCode::UNAUTHORIZED.into_response())
}

/// Browse drafts and published works with photos.
#[utoipa::path(get,path="/draft", operation_id="draft_catalog",tag="Drafts",security(("draft_view"=[])),
    params(("after"=Option<String>,Query,description="Last painting ID")),
    responses((status=200,body=[public::Work],description="Artist preview"),(status=401,description="Sign in by email or MCP")))]
async fn catalog(
    State(app): State<Shared>,
    Query(page): Query<Page>,
) -> Result<Json<Vec<public::Work>>> {
    public::Audience::Artist.list(app, page).await
}

/// Read a draft display copy.
#[utoipa::path(get,path="/draft/{id}/preview", operation_id="draft_image",tag="Drafts",security(("draft_view"=[])),
    params(("id"=String,Path,description="Painting ID")),
    responses((status=200,body=inline(crate::ImageBytes),content_type="image/jpeg",description="Display copy"),(status=401,description="Sign in by email or MCP")))]
async fn image(State(app): State<Shared>, Path(id): Path<String>) -> Result<Response> {
    public::Audience::Artist.image(app, id).await
}

pub fn routes(app: &Shared) -> Router<Shared> {
    let Some(origin) = site(app) else {
        return Router::new();
    };
    Router::new()
        .route("/draft", get(catalog))
        .route("/draft/{id}/preview", get(image))
        .route_layer(middleware::from_fn_with_state(app.clone(), authorize))
        .route("/draft/sign-in", post(sign_in))
        .route("/draft/session", post(exchange))
        .route("/draft/logout", post(logout))
        .layer(DefaultBodyLimit::max(1024))
        .layer(middleware::from_fn(
            move |req: Request, next: Next| async move {
                let mut response = if req
                    .headers()
                    .get(header::ORIGIN)
                    .is_some_and(|o| o == origin)
                {
                    next.run(req).await
                } else {
                    StatusCode::FORBIDDEN.into_response()
                };
                response.headers_mut().insert(
                    header::CACHE_CONTROL,
                    header::HeaderValue::from_static("private, no-store"),
                );
                response.headers_mut().insert(
                    "x-robots-tag",
                    header::HeaderValue::from_static("noindex, nofollow, noarchive"),
                );
                response
            },
        ))
        .layer(
            CorsLayer::new()
                .allow_credentials(true)
                .allow_origin(header::HeaderValue::from_static(origin))
                .allow_methods([Method::GET, Method::POST])
                .allow_headers([header::CONTENT_TYPE]),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mirror_matches_the_api_environment() {
        for suffix in ["-dev", "-stg", ""] {
            let origin = format!("https://api{suffix}.imbleau.art");
            assert_eq!(
                mirror(&origin).unwrap(),
                format!("https://draft{suffix}.imbleau.art")
            );
        }
        assert_eq!(mirror("https://example.org"), None);
    }

    #[tokio::test]
    #[ignore = "requires a disposable PostgreSQL database"]
    async fn email_codes_expire_and_work_only_once() {
        let app = Shared::new(crate::App {
            db: crate::db::Database::Local(std::env::var("DATABASE_URL").unwrap()),
            key: random(),
            origin: "http://localhost:9000".to_string(),
            aws: None,
        });
        let time = now().ok().unwrap();
        for (issued, expected) in [
            (time - 901, StatusCode::UNAUTHORIZED),
            (time, StatusCode::NO_CONTENT),
        ] {
            let link = email_link(&app, issued).await.ok().unwrap();
            let token = link.split_once("?code=").unwrap().1;
            for status in [expected, StatusCode::UNAUTHORIZED] {
                let response = exchange(
                    State(app.clone()),
                    Json(Handoff {
                        token: token.to_owned(),
                    }),
                )
                .await
                .ok()
                .unwrap();
                assert_eq!(response.status(), status);
                assert_eq!(
                    response.headers().contains_key(header::SET_COOKIE),
                    status == StatusCode::NO_CONTENT
                );
            }
        }
    }

    #[test]
    fn preview_mail_contains_only_a_viewing_link() {
        let link = "https://example.org/?code=test";
        let message = preview_message(link).unwrap();
        let text = message.body().unwrap().text().unwrap();
        assert_eq!(text.charset(), Some("UTF-8"));
        assert!(text.data().contains(link));
        assert!(text.data().contains("15 minutes"));
        assert!(!text.data().contains("key"));
    }
}
