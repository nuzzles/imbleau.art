use crate::{
    Error, Page, Result, Shared, auth,
    gallery::{NewDraft, PaintingEdit, StatusChange},
    profile, public,
};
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

const COOKIE: &str = "__Host-gallery_admin";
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
        "https://api-dev.imbleau.art" => Some("https://admin-dev.imbleau.art"),
        "https://api-stg.imbleau.art" => Some("https://admin-stg.imbleau.art"),
        "https://api.imbleau.art" => Some("https://admin.imbleau.art"),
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
    STANDARD.encode(Sha256::digest(format!("admin:{kind}:{secret}")))
}

fn random() -> String {
    Uuid::new_v4().simple().to_string()
}

// MCP links may select a specific painting after sign-in.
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
        "Open your gallery admin",
        format!(
            "Open this link on the device you want to use, then choose Sign in to gallery:\n\n{link}\n\nPreviewing the link does not use it. This link works once and expires in 15 minutes. It gives you editing access for 8 hours. Keep it private. If you didn’t request it, you can ignore this email."
        ),
    )
}

/// Send a single-use admin link to an imbleau.art mailbox.
#[utoipa::path(post,path="/draft/sign-in", operation_id="request_draft_link",tag="Drafts",request_body=auth::Recovery,
    responses((status=202,description="Request accepted"),(status=400,description="Use an eligible mailbox"),
              (status=429,description="Please wait before requesting another link"),(status=500,description="Unable to send mail")))]
async fn sign_in(
    State(app): State<Shared>,
    Json(input): Json<auth::Recovery>,
) -> Result<StatusCode> {
    let email = input
        .address()
        .ok_or(Error::Bad("Use an imbleau.art email address"))?;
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

/// Exchange a single-use email or MCP link for an admin browser session.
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

/// Revoke the current admin session.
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

/// Check whether to show the admin sign-in form without triggering a failed catalog request.
#[utoipa::path(get,path="/draft/session",tag="Drafts",responses((status=200,body=bool,description="Active admin session")))]
async fn signed_in(State(app): State<Shared>, headers: HeaderMap) -> Result<Json<bool>> {
    Ok(Json(valid_session(&app, &headers).await?))
}

async fn valid_session(app: &Shared, headers: &HeaderMap) -> Result<bool> {
    if let Some(value) = cookie(headers)
        && app
            .db
            .check_access(&digest("session", value), now()?)
            .await?
    {
        return Ok(true);
    }
    Ok(false)
}

async fn authorize(State(app): State<Shared>, req: Request, next: Next) -> Result<Response> {
    if valid_session(&app, req.headers()).await? {
        return Ok(next.run(req).await);
    }
    Ok(StatusCode::UNAUTHORIZED.into_response())
}

#[derive(serde::Serialize, utoipa::ToSchema)]
pub struct SetupGuide {
    endpoint: String,
    instructions: Vec<String>,
}

/// Return the Codex Desktop guide for this gallery. Keys only travel via email.
#[utoipa::path(get,path="/draft/setup",tag="Drafts",security(("draft_view"=[])),responses((status=200,body=SetupGuide,description="Private setup instructions")))]
async fn setup_guide(State(app): State<Shared>) -> Json<SetupGuide> {
    Json(SetupGuide {
        endpoint: format!("{}/mcp", app.origin),
        instructions: vec![
            "Install the ChatGPT Codex app and sign in with your own ChatGPT account. Open Settings and look for MCP servers. It may be under Plugins.".into(),
            "You will need an API key to manage your website with AI.".into(),
            "In Settings, choose MCP servers, then Add server. Name it Gallery, choose Streamable HTTP and paste the server URL below.".into(),
            "Under Headers, add X-API-Key as the name. Paste only the key from the email as its value. Save the server and choose Restart.".into(),
            "Start a new local conversation. Type /mcp to check that Gallery is connected. Then try the request below. Review the result before approving changes or publishing.".into(),
        ],
    })
}

#[utoipa::path(post,path="/draft/setup",tag="Drafts",security(("draft_view"=[])),request_body=auth::Recovery,responses((status=202,description="Accepted"),(status=400,description="Ineligible address"),(status=429,description="Please wait")))]
async fn email_setup(
    State(app): State<Shared>,
    Json(input): Json<auth::Recovery>,
) -> Result<StatusCode> {
    let email = input
        .address()
        .ok_or(Error::Bad("Use a gallery email address"))?;
    auth::deliver(&app, &email, auth::Mail::Setup).await
}

/// Create a private draft with an optional photo.
#[utoipa::path(post,path="/draft/paintings",operation_id="add_painting",tag="Drafts",security(("draft_view"=[])),request_body=NewDraft,
    responses((status=200,body=public::Work,description="New draft"),
        (status=400,description="Invalid painting or photo"),(status=401,description="Sign in required"),
        (status=422,description="Missing or invalid fields")))]
async fn add_painting(
    State(app): State<Shared>,
    Json(draft): Json<NewDraft>,
) -> Result<Json<public::Work>> {
    let painting = app
        .create(draft.details, draft.image_base64, draft.upload)
        .await?;
    Ok(Json(public::Work::admin(painting)))
}

/// Edit a painting in the admin site. Photo replacements must be saved as drafts.
#[utoipa::path(post,path="/draft/painting",operation_id="save_painting",tag="Drafts",security(("draft_view"=[])),request_body=PaintingEdit,
    responses((status=200,body=public::Work,description="Updated painting"),
        (status=400,description="Invalid painting or photo"),(status=401,description="Sign in required"),
        (status=409,description="Stale revision")))]
async fn save_painting(
    State(app): State<Shared>,
    Json(edit): Json<PaintingEdit>,
) -> Result<Json<public::Work>> {
    Ok(Json(public::Work::admin(app.edit_from_admin(edit).await?)))
}

/// Mark a painting sold, undo a sale, move it to Deleted or restore it as a draft.
#[utoipa::path(post,path="/draft/status",tag="Drafts",security(("draft_view"=[])),request_body=StatusChange,
    responses((status=200,body=public::Work,description="Updated work"),(status=409,description="Stale revision")))]
async fn change_status(
    State(app): State<Shared>,
    Json(change): Json<StatusChange>,
) -> Result<Json<public::Work>> {
    Ok(Json(public::Work::admin(app.change_status(change).await?)))
}

/// Browse all works including drafts and deleted paintings.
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
    params(("id"=String,Path,description="Painting ID"),("revision"=Option<i64>,Query,description="Refresh the preview after edits"),("size"=Option<u32>,Query,description="WebP long edge (360, 720, 1200 or 1920)"),("thumbnail"=Option<bool>,Query,description="Resize for the gallery grid")),
    responses((status=200,content((inline(crate::ImageBytes)="image/jpeg"),(inline(crate::ImageBytes)="image/webp")),description="Display copy"),(status=401,description="Sign in by email or MCP")))]
async fn image(
    State(app): State<Shared>,
    Path(id): Path<String>,
    Query(size): Query<public::ImageSize>,
) -> Result<Response> {
    public::Audience::Artist.image(app, id, size).await
}

pub fn routes(app: &Shared) -> Router<Shared> {
    let Some(origin) = site(app) else {
        return Router::new();
    };
    let photo_limit = DefaultBodyLimit::max(crate::photos::MAX * 4 / 3 + 32768);
    Router::new()
        .route(
            "/draft/pages/{page}",
            get(crate::pages::admin_page)
                .post(crate::pages::save_page)
                .layer(photo_limit),
        )
        .route(
            "/draft/pages/{page}/decision",
            post(crate::pages::decide_page),
        )
        .route(
            "/draft/uploads/{id}/{part}",
            post(crate::photos::upload_part).layer(DefaultBodyLimit::max(crate::photos::MAX)),
        )
        .route("/draft/paintings", post(add_painting).layer(photo_limit))
        .route("/draft/painting", post(save_painting).layer(photo_limit))
        .route(
            "/draft/profile",
            get(profile::admin_profile)
                .post(profile::save_profile)
                .layer(photo_limit),
        )
        .route("/draft/profile/portrait", get(profile::admin_portrait))
        .route(
            "/draft/header",
            get(crate::site_header::admin_header).post(crate::site_header::save_header),
        )
        .route(
            "/draft/header/decision",
            post(crate::site_header::decide_header),
        )
        .route("/draft/profile/decision", post(profile::decide_profile))
        .route("/draft/setup", get(setup_guide).post(email_setup))
        .route("/draft/status", post(change_status))
        .route("/draft", get(catalog))
        .route("/draft/{id}/preview", get(image))
        .route_layer(middleware::from_fn_with_state(app.clone(), authorize))
        .route("/draft/sign-in", post(sign_in))
        .route("/draft/session", get(signed_in).post(exchange))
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
                format!("https://admin{suffix}.imbleau.art")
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
