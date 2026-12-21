use crate::{
    Details, Error, Page, Painting, Result, Shared,
    gallery::{Availability, Visibility},
};
use aws_sdk_sesv2::{
    error::ProvideErrorMetadata,
    types::{Body, Content, Destination, EmailContent, Message},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

#[derive(utoipa::ToSchema, Serialize)]
pub struct Work {
    id: String,
    details: Details,
    visibility: Visibility,
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    has_photo: Option<bool>,
}

impl From<Painting> for Work {
    fn from(p: Painting) -> Self {
        Self {
            revision: None,
            has_photo: None,
            id: p.id,
            details: p.details,
            visibility: p.visibility,
        }
    }
}

impl Work {
    pub fn admin(p: Painting) -> Self {
        let revision = Some(p.revision);
        let has_photo = Some(p.photo_id.is_some());
        Self {
            revision,
            has_photo,
            ..p.into()
        }
    }
}

pub enum Audience {
    Public,
    Artist,
}

impl Audience {
    pub fn includes(&self, p: &Painting) -> bool {
        match self {
            Self::Public => {
                p.photo_id.is_some()
                    && p.visibility == Visibility::Published
                    && p.details.info.availability != Availability::Private
            }
            Self::Artist => true,
        }
    }
}

/// Browse up to 50 published works. Private records never appear as cursors.
#[utoipa::path(get, path="/gallery", operation_id="gallery_catalog", tag="Gallery",
    params(("after" = Option<String>, Query, description="Last public painting ID")),
    responses((status=200,body=[Work],description="Published works")))]
pub async fn catalog(
    State(app): State<Shared>,
    Query(page): Query<Page>,
) -> Result<Json<Vec<Work>>> {
    Audience::Public.list(app, page).await
}

impl Audience {
    pub async fn list(&self, app: Shared, mut page: Page) -> Result<Json<Vec<Work>>> {
        let mut works = Vec::new();
        loop {
            let batch = app.list(page).await?;
            let more = batch.len() == 50;
            page = Page {
                after: batch.last().map(|p| p.id.clone()),
            };
            for p in batch.into_iter().filter(|p| self.includes(p)) {
                works.push(match self {
                    Self::Artist => Work::admin(p),
                    Self::Public => Work::from(p),
                });
                if works.len() == 50 {
                    return Ok(Json(works));
                }
            }
            if !more {
                return Ok(Json(works));
            }
        }
    }
}

/// Read a published work without revision or storage metadata.
#[utoipa::path(get, path="/gallery/{id}", operation_id="gallery_work", tag="Gallery",
    params(("id"=String,Path,description="Published painting ID")),
    responses((status=200,body=Work,description="Published work"),(status=404,description="Work unavailable")))]
pub async fn work(State(app): State<Shared>, Path(id): Path<String>) -> Result<Json<Work>> {
    let painting = app.get(&id).await?;
    if !Audience::Public.includes(&painting) {
        return Err(Error::Missing);
    }
    Ok(Json(Work::from(painting)))
}

#[derive(Deserialize)]
pub struct ImageSize {
    #[serde(default)]
    thumbnail: bool,
}

/// Display the published JPEG without camera metadata.
#[utoipa::path(get, path="/gallery/{id}/preview", operation_id="gallery_image", tag="Gallery",
    params(("id"=String,Path,description="Published painting ID"),("thumbnail"=Option<bool>,Query,description="Resize for the gallery grid")),
    responses((status=200,body=inline(crate::ImageBytes),content_type="image/jpeg",description="Display copy"),(status=404,description="Work unavailable")))]
pub async fn image(
    State(app): State<Shared>,
    Path(id): Path<String>,
    Query(size): Query<ImageSize>,
) -> Result<Response> {
    Audience::Public.image(app, id, size).await
}
impl Audience {
    pub async fn image(&self, app: Shared, id: String, size: ImageSize) -> Result<Response> {
        let p = app.get(&id).await?;
        if !self.includes(&p) {
            return Err(Error::Missing);
        }
        let jpeg = app.read_preview(&p.photo_id.ok_or(Error::Missing)?).await?;
        Ok((
            [
                ("content-type", "image/jpeg"),
                ("cache-control", "private, max-age=60"),
            ],
            if size.thumbnail {
                crate::photos::thumbnail(jpeg, 720)?
            } else {
                jpeg
            },
        )
            .into_response())
    }
}

#[derive(utoipa::ToSchema, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Inquiry {
    name: String,
    email: String,
    message: String,
    painting_id: Option<String>,
    #[serde(default)]
    website: String,
}

fn valid_reply(address: &str) -> bool {
    let Some((local, domain)) = address.split_once('@') else {
        return false;
    };
    address.len() <= 254
        && !local.is_empty()
        && local.len() <= 64
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._+-'".contains(&b))
        && domain.contains('.')
        && domain.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

fn utf8(s: &str) -> Result<Content> {
    Content::builder()
        .charset("UTF-8")
        .data(s)
        .build()
        .map_err(|_| Error::Internal)
}

fn inquiry_destination(inquiry_to: &str, artist_mail_enabled: bool) -> Destination {
    let contact = concat!("contact", "@", "imbleau.art");
    if artist_mail_enabled && !inquiry_to.eq_ignore_ascii_case(contact) {
        Destination::builder()
            .to_addresses(contact)
            .bcc_addresses(inquiry_to)
            .build()
    } else {
        Destination::builder().to_addresses(inquiry_to).build()
    }
}

/// Send an inquiry to the artist. Visitors cannot specify the recipient.
#[utoipa::path(post,path="/gallery/inquiries",tag="Gallery",request_body=Inquiry,
    responses((status=202,description="Accepted"),(status=400,description="Invalid contact details"),
        (status=404,description="Work unavailable"),(status=500,description="Delivery failed")))]
pub async fn inquire(State(app): State<Shared>, Json(input): Json<Inquiry>) -> Result<StatusCode> {
    if !input.website.is_empty() {
        return Ok(StatusCode::ACCEPTED);
    }
    let name = input.name.trim();
    let message = input.message.trim();
    let email = input.email.trim();
    if name.is_empty()
        || name.len() > 160
        || name.chars().any(char::is_control)
        || !valid_reply(email)
        || message.is_empty()
        || message.len() > 6000
        || message.contains('\0')
    {
        return Err(Error::Bad("Check your name, email and message"));
    }
    let work = match input.painting_id {
        Some(id) => {
            let p = app.get(&id).await?;
            if !Audience::Public.includes(&p) || p.details.info.availability == Availability::Sold {
                return Err(Error::Missing);
            }
            format!("{} ({id})", p.details.info.title)
        }
        None => "General inquiry".to_owned(),
    };
    let body = format!("Artwork: {work}\nFrom: {name} <{email}>\n\n{message}");
    let content = Message::builder()
        .subject(utf8("New gallery inquiry")?)
        .body(Body::builder().text(utf8(&body)?).build())
        .build();
    if let Some(cloud) = &app.aws {
        cloud
            .ses
            .send_email()
            .from_email_address(&cloud.sender)
            .destination(inquiry_destination(
                &cloud.inquiry_to,
                app.artist_email.is_some(),
            ))
            .reply_to_addresses(email)
            .content(EmailContent::builder().simple(content).build())
            .send()
            .await
            .map_err(|err| {
                tracing::error!(
                    ses_code = err.code().unwrap_or("unknown"),
                    "Inquiry delivery failed"
                );
                Error::Internal
            })?;
    }
    Ok(StatusCode::ACCEPTED)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn inquiry_keeps_the_private_mailbox_and_only_adds_a_live_alias() {
        let private = "inquiries@example.org";
        let contact = concat!("contact", "@", "imbleau.art");
        let before = inquiry_destination(private, false);
        assert_eq!(before.to_addresses(), &[private]);
        assert!(before.bcc_addresses().is_empty());
        let enabled = inquiry_destination(private, true);
        assert_eq!(enabled.to_addresses(), &[contact]);
        assert_eq!(enabled.bcc_addresses(), &[private]);
        assert!(
            inquiry_destination(contact, true)
                .bcc_addresses()
                .is_empty()
        );
    }

    #[test]
    fn single_reply_mailbox() {
        assert!(valid_reply("visitor+art@example.org"));
        for address in [
            "",
            "@example.com",
            "a@b",
            "a@b..org",
            "a@-b.org",
            "a@b.org,other@example.org",
            "a@example.org\r\nBcc: x@example.org",
        ] {
            assert!(!valid_reply(address));
        }
    }
}
