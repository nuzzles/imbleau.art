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

impl Recovery {
    pub fn address(self, artist: Option<&str>) -> Option<String> {
        let email = self.email.trim().to_ascii_lowercase();
        allowed(&email, artist).then_some(email)
    }
}

fn allowed(email: &str, artist: Option<&str>) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    (matches!(domain, "imbleau.art" | "imbleau.com")
        || (domain == "gmail.com" && artist == Some(email)))
        && !local.is_empty()
        && local.len() <= 64
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|v| v.is_ascii_alphanumeric() || b".+-_".contains(&v))
}

/// Request the gallery key and a link to the private setup guide by email.
///
/// Only approved gallery addresses qualify. A successful response does not confirm delivery.
#[utoipa::path(post, path = "/forgot", tag = "Service",
    request_body = Recovery,
    responses((status = 202, description = "Request accepted"),
              (status = 413, description = "Body exceeds 1 KiB"),
              (status = 422, description = "Invalid request fields"))
)]
pub async fn forgot(State(app): State<Shared>, Json(input): Json<Recovery>) -> StatusCode {
    if let Some(email) = input.address(app.artist_email.as_deref())
        && deliver(&app, &email, Mail::Setup).await.is_err()
    {
        tracing::error!("Gallery setup mail failed");
    }
    StatusCode::ACCEPTED
}

fn setup_message(origin: &str, key: &str) -> anyhow::Result<Message> {
    let message = format!(include_str!("../setup.txt"), origin = origin, key = key);
    text_message("Set up your imbleau.art gallery", message)
}

pub fn text_message(subject: &str, message: String) -> anyhow::Result<Message> {
    Ok(Message::builder()
        .subject(Content::builder().charset("UTF-8").data(subject).build()?)
        .body(
            Body::builder()
                .text(Content::builder().charset("UTF-8").data(message).build()?)
                .build(),
        )
        .build())
}

pub enum Mail {
    Setup,
    Preview,
}

pub async fn deliver(app: &Shared, email: &str, mail: Mail) -> Result<StatusCode> {
    let Some(cloud) = &app.aws else {
        // Local development must never deliver mail.
        return Ok(StatusCode::ACCEPTED);
    };
    let (kind, claim) = match mail {
        Mail::Setup => ("setup", email.to_string()),
        Mail::Preview => ("preview", format!("preview:{email}")),
    };
    let mut db = app.db.connect().await?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| Error::Internal)?
        .as_secs() as i64;
    if !db::recovery::claim(&mut db, &claim, now).await? {
        tracing::info!(kind, "Gallery mail rate limited");
        return Ok(StatusCode::TOO_MANY_REQUESTS);
    }
    let content = match mail {
        Mail::Setup => setup_message(draft::site(app).ok_or(Error::Internal)?, &app.key),
        Mail::Preview => draft::preview_message(&draft::email_link(app, now).await?),
    }
    .map_err(|_| Error::Internal)?;
    let result = cloud
        .ses
        .send_email()
        .from_email_address(&cloud.sender)
        .destination(Destination::builder().to_addresses(email).build())
        .content(EmailContent::builder().simple(content).build())
        .send()
        .await;
    match result {
        Ok(_) => tracing::info!(kind, "SES accepted gallery mail"),
        Err(error) => {
            // The full SDK error can include the recipient or message contents.
            let status = error.raw_response().map(|r| r.status().as_u16());
            tracing::error!(
                kind,
                ses_code = error.code().unwrap_or("unknown"),
                ses_status = status,
                "SES submission failed"
            );
            // On a timeout the message may already be in flight.
            if status.is_some_and(|code| (400..500).contains(&code)) {
                db::recovery::release_rejected(&mut db, &claim, now).await?;
            }
            return Err(Error::Internal);
        }
    }
    Ok(StatusCode::ACCEPTED)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_mail_links_to_the_admin_guide() {
        let message = setup_message("https://admin-dev.imbleau.art", "test-key").unwrap();
        let text = message.body().unwrap().text().unwrap();
        assert_eq!(text.charset(), Some("UTF-8"));
        assert_eq!(
            text.data(),
            concat!(
                "Your gallery editing API Key is\n\ntest-key\n\n",
                "Keep this private. Anyone with this key can change the gallery. ",
                "Never paste it in a conversation or forward this message.\n\n",
                "Go to https://admin-dev.imbleau.art/mcp for MCP setup instructions.\n"
            )
        );
    }

    #[test]
    fn only_the_configured_mailbox_gets_an_exception() {
        let artist = "example.artist@gmail.com";
        let address = |value: &str| {
            Recovery {
                email: value.into(),
            }
            .address(Some(artist))
        };
        assert_eq!(
            address(" Example.Artist@GMAIL.COM ").as_deref(),
            Some(artist)
        );
        assert!(
            Recovery {
                email: artist.into()
            }
            .address(None)
            .is_none()
        );
        for other in [
            "other@gmail.com",
            "example.artist+tag@gmail.com",
            "exampleartist@gmail.com",
            "example.artist@gmail.com.example.org",
            "example.artist@googlemail.com",
            "example.artist@gmail.com\r\nBcc: other@gmail.com",
        ] {
            assert!(address(other).is_none());
        }
    }

    #[test]
    fn only_exact_family_domains() {
        for domain in ["imbleau.art", "imbleau.com"] {
            assert!(allowed(
                &format!("{}+test@{domain}", uuid::Uuid::new_v4()),
                None
            ));
            for bad in [
                format!("x@{domain}.example.org"),
                format!("x@other.{domain}"),
                format!("x@example.org@{domain}"),
                format!("x\r\nbcc:y@{domain}"),
                format!("@{domain}"),
                format!("x..y@{domain}"),
                format!("x,y@{domain}"),
            ] {
                assert!(!allowed(&bad, None));
            }
        }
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
            artist_email: None,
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
