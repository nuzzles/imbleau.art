use super::*;
use aws_sdk_sesv2::error::ProvideErrorMetadata;
use aws_sdk_sesv2::types::{Body, Content, Destination, EmailContent, Message};
use axum::{extract::Request, middleware::Next};
use serde::Deserialize;
use subtle::ConstantTimeEq;

pub async fn authenticate(State(app): State<Shared>, req: Request, next: Next) -> Response {
    let mut supplied = req.headers().get_all("x-api-key").iter();
    if let Some(value) = supplied.next()
        && supplied.next().is_none()
        && bool::from(app.key.as_bytes().ct_eq(value.as_bytes()))
    {
        return next.run(req).await;
    }
    StatusCode::UNAUTHORIZED.into_response()
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Recovery {
    email: String,
}

fn allowed(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    matches!(domain, "imbleau.art" | "imbleau.com")
        && !local.is_empty()
        && local.len() <= 64
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|v| v.is_ascii_alphanumeric() || b".+-_".contains(&v))
}

/// Request setup instructions and the gallery key by email.
///
/// Only addresses on imbleau.art or imbleau.com qualify. A successful response does not confirm delivery.
#[utoipa::path(post, path = "/forgot", tag = "Service",
    request_body = Recovery,
    responses((status = 202, description = "Request accepted"),
              (status = 413, description = "Body exceeds 1 KiB"),
              (status = 422, description = "Invalid request fields"))
)]
pub async fn forgot(State(app): State<Shared>, Json(input): Json<Recovery>) -> StatusCode {
    let email = input.email.trim().to_ascii_lowercase();
    if allowed(&email)
        && let Some(cloud) = &app.aws
        && send_setup(&app, cloud, &email).await.is_err()
    {
        tracing::error!("Gallery setup mail failed");
    }
    StatusCode::ACCEPTED
}

const ADDRESS_COOLDOWN: i64 = 900;

async fn claim(db: &mut sqlx::PgConnection, email: &str, now: i64) -> anyhow::Result<bool> {
    // A shared cooldown bounds alias abuse. Both claims commit together.
    use sqlx::Connection;
    let mut tx = db.begin().await?;
    for (name, seconds) in [("global", 30), (email, ADDRESS_COOLDOWN)] {
        let updated =
            sqlx::query("UPDATE recovery SET next_send=$2 WHERE mailbox=$1 AND next_send <= $3")
                .bind(name)
                .bind(now + seconds)
                .bind(now)
                .execute(&mut *tx)
                .await?;
        if updated.rows_affected() == 0 {
            let inserted = sqlx::query(
                "INSERT INTO recovery (mailbox,next_send) VALUES ($1,$2) ON CONFLICT DO NOTHING",
            )
            .bind(name)
            .bind(now + seconds)
            .execute(&mut *tx)
            .await?;
            if inserted.rows_affected() == 0 {
                return Ok(false);
            }
        }
    }
    tx.commit().await?;
    Ok(true)
}

// Keep the shared limit, and never shorten a newer reservation.
async fn release_rejected(db: &mut sqlx::PgConnection, email: &str, now: i64) -> sqlx::Result<()> {
    sqlx::query("UPDATE recovery SET next_send=$1 WHERE mailbox=$2 AND next_send=$3")
        .bind(now)
        .bind(email)
        .bind(now + ADDRESS_COOLDOWN)
        .execute(db)
        .await?;
    Ok(())
}

fn setup_message(origin: &str, key: &str) -> anyhow::Result<Message> {
    let message = format!(include_str!("../setup.txt"), origin = origin, key = key);
    Ok(Message::builder()
        .subject(
            Content::builder()
                .charset("UTF-8")
                .data("Set up your imbleau.art gallery")
                .build()?,
        )
        .body(
            Body::builder()
                .text(Content::builder().charset("UTF-8").data(message).build()?)
                .build(),
        )
        .build())
}

async fn send_setup(app: &App, cloud: &Cloud, email: &str) -> anyhow::Result<()> {
    let content = setup_message(&app.origin, &app.key)?;
    let mut db = app.db.connect().await?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_secs() as i64;
    if !claim(&mut db, email, now).await? {
        tracing::info!("Gallery setup mail rate limited");
        return Ok(());
    }
    let result = cloud
        .ses
        .send_email()
        .from_email_address(&cloud.sender)
        .destination(Destination::builder().to_addresses(email).build())
        .content(EmailContent::builder().simple(content).build())
        .send()
        .await;
    match result {
        Ok(_) => tracing::info!("SES accepted gallery setup mail"),
        Err(error) => {
            // The full SDK error can include the recipient or message contents.
            let status = error.raw_response().map(|r| r.status().as_u16());
            tracing::error!(
                ses_code = error.code().unwrap_or("unknown"),
                ses_status = status,
                "SES submission failed"
            );
            // On a timeout the message may already be in flight.
            if status.is_some_and(|code| (400..500).contains(&code)) {
                release_rejected(&mut db, email, now).await?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn setup_mail_declares_utf8() {
        let message = setup_message("https://example.org", "test-key").unwrap();
        let text = message.body().unwrap().text().unwrap();
        assert_eq!(text.charset(), Some("UTF-8"));
        assert!(text.data().contains("https://example.org/mcp"));
        assert!(text.data().contains("test-key"));
    }

    #[test]
    fn only_exact_family_domains() {
        for domain in ["imbleau.art", "imbleau.com"] {
            assert!(allowed(&format!("{}+test@{domain}", uuid::Uuid::new_v4())));
            for bad in [
                format!("x@{domain}.example.org"),
                format!("x@other.{domain}"),
                format!("x@example.org@{domain}"),
                format!("x\r\nbcc:y@{domain}"),
                format!("@{domain}"),
                format!("x..y@{domain}"),
                format!("x,y@{domain}"),
            ] {
                assert!(!allowed(&bad));
            }
        }
    }

    #[tokio::test]
    #[ignore = "requires a disposable PostgreSQL database"]
    async fn recovery_cooldowns() -> anyhow::Result<()> {
        let mut db = db::Database::Local(env::var("DATABASE_URL")?)
            .connect()
            .await?;
        sqlx::query("CREATE TEMP TABLE recovery (LIKE public.recovery INCLUDING ALL)")
            .execute(&mut db)
            .await?;
        assert!(claim(&mut db, "one", 100).await?);
        assert!(!claim(&mut db, "two", 129).await?);
        assert!(!claim(&mut db, "one", 130).await?);
        assert!(claim(&mut db, "two", 130).await?);
        assert!(claim(&mut db, "one", 1000).await?);
        release_rejected(&mut db, "one", 1000).await?;
        assert!(!claim(&mut db, "one", 1029).await?);
        assert!(claim(&mut db, "one", 1030).await?);
        release_rejected(&mut db, "one", 1000).await?;
        assert!(!claim(&mut db, "one", 1060).await?);
        Ok(())
    }

    #[tokio::test]
    async fn rejects_missing_bad_and_duplicate_keys() {
        use axum::body::Body;
        use tower::ServiceExt;
        let key = uuid::Uuid::new_v4().to_string();
        let router = router(App {
            db: db::Database::Local(String::new()),
            key: key.clone(),
            origin: "http://127.0.0.1:9000".into(),
            aws: None,
        })
        .unwrap();
        for path in [
            "/whoami",
            "/paintings",
            "/paintings/abc",
            "/paintings/abc/photo",
            "/mcp",
        ] {
            for values in [vec![], vec!["wrong"], vec![key.as_str(), key.as_str()]] {
                let mut request = axum::http::Request::builder().uri(path);
                for value in values {
                    request = request.header("X-API-Key", value);
                }
                let response = router
                    .clone()
                    .oneshot(request.body(Body::empty()).unwrap())
                    .await
                    .unwrap();
                assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
            }
        }
    }
}
