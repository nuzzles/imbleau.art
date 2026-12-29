use crate::{App, Error, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(utoipa::ToSchema, Serialize, Deserialize, JsonSchema, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Availability {
    Available,
    OnRequest,
    Sold,
    Reserved,
    Gallery,
    Private,
}

#[derive(utoipa::ToSchema, Serialize, Deserialize, JsonSchema, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    Draft,
    Published,
    Archived,
}

#[derive(utoipa::ToSchema, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Details {
    /// Older imports may have no known creation date.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(format = Date)]
    pub painted_on: Option<String>,
    #[serde(flatten)]
    pub info: PaintingInfo,
}

#[derive(utoipa::ToSchema, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NewPainting {
    /// Date the artist painted the work, in YYYY-MM-DD format.
    #[schema(format = Date)]
    pub painted_on: String,
    #[serde(flatten)]
    pub info: PaintingInfo,
}

#[derive(utoipa::ToSchema, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewDraft {
    pub details: NewPainting,
    pub image_base64: Option<String>,
    pub upload: Option<crate::photos::Upload>,
}

#[derive(utoipa::ToSchema, Serialize, Deserialize, JsonSchema)]
pub struct PaintingInfo {
    pub title: String,
    pub medium: Option<String>,
    /// Include the units given by the artist.
    pub dimensions: Option<String>,
    pub description: Option<String>,
    pub collection: Option<String>,
    pub alt_text: Option<String>,
    /// Whole US cents. Never infer a price from a photograph.
    pub price_usd_cents: Option<i64>,
    pub availability: Availability,
    pub gallery_name: Option<String>,
}

#[derive(utoipa::ToSchema, Serialize, Deserialize)]
pub struct Painting {
    pub id: String,
    pub revision: i64,
    pub visibility: Visibility,
    pub details: Details,
    pub photo_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_availability: Option<Availability>,
}

#[derive(utoipa::ToSchema, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub id: String,
    /// Revision returned by the most recent read.
    pub revision: i64,
    /// Complete replacement of artwork details. Omit to preserve them.
    pub details: Option<Details>,
    pub visibility: Option<Visibility>,
    /// Set just the price, preserving other fields. Use details to clear a price.
    pub price_usd_cents: Option<i64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub id: String,
    pub revision: i64,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Page {
    /// Use the last ID returned to request the next page.
    pub after: Option<String>,
}

#[derive(utoipa::ToSchema, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Sell,
    UndoSale,
    Delete,
    Restore,
}

#[derive(utoipa::ToSchema, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StatusChange {
    id: String,
    revision: i64,
    action: Action,
}

#[derive(utoipa::ToSchema, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PaintingEdit {
    id: String,
    revision: i64,
    details: Details,
    visibility: Visibility,
    /// Only drafts accept a replacement photo. Save and review it before publishing.
    image_base64: Option<String>,
    upload: Option<crate::photos::Upload>,
}

impl Details {
    fn validate(&self) -> Result<()> {
        if let Some(value) = &self.painted_on {
            let format = time::macros::format_description!("[year]-[month]-[day]");
            if value.len() != 10 || !time::Date::parse(value, format).is_ok_and(|d| d.year() > 0) {
                return Err(Error::Bad("Enter the painting date as YYYY-MM-DD"));
            }
        }
        if self.info.title.trim().is_empty()
            || self.info.title.len() > 256
            || self.info.price_usd_cents.is_some_and(|v| v <= 0)
            || serde_json::to_vec(self)?.len() > 8192
        {
            return Err(Error::Bad(
                "Provide a title of 1–256 bytes, a positive price or null, and at most 8 KiB of details",
            ));
        }
        Ok(())
    }
}

impl App {
    pub async fn list(&self, page: Page) -> Result<Vec<Painting>> {
        let rows = self
            .db
            .list_paintings(&page.after.unwrap_or_default())
            .await?;
        rows.iter().map(|s| Ok(serde_json::from_str(s)?)).collect()
    }

    pub async fn get(&self, id: &str) -> Result<Painting> {
        let row = self.db.get_painting(id).await?;
        Ok(serde_json::from_str(&row.ok_or(Error::Missing)?)?)
    }

    pub async fn create(
        &self,
        new: NewPainting,
        image_base64: Option<String>,
        upload: Option<crate::photos::Upload>,
    ) -> Result<Painting> {
        let details = Details {
            painted_on: Some(new.painted_on),
            info: new.info,
        };
        details.validate()?;
        let p = Painting {
            id: Uuid::new_v4().to_string(),
            revision: 1,
            visibility: Visibility::Draft,
            details,
            photo_id: self.save_photo(image_base64, upload).await?,
            previous_availability: None,
        };
        self.db
            .insert_painting(&p.id, &serde_json::to_string(&p)?)
            .await?;
        Ok(p)
    }

    pub async fn edit(&self, change: Change) -> Result<Painting> {
        let mut p = self.get(&change.id).await?;
        let was_public = crate::public::Audience::Public.includes(&p);
        p.apply_change(change)?;
        self.save(p, was_public).await
    }

    pub async fn edit_from_admin(&self, edit: PaintingEdit) -> Result<Painting> {
        let mut p = self.get(&edit.id).await?;
        let was_public = crate::public::Audience::Public.includes(&p);
        if p.visibility == Visibility::Archived || edit.visibility == Visibility::Archived {
            return Err(Error::Bad("Use the delete or restore action"));
        }
        if (edit.image_base64.is_some() || edit.upload.is_some())
            && (p.visibility != Visibility::Draft || edit.visibility != Visibility::Draft)
        {
            return Err(Error::Bad("Only drafts can receive a new photo"));
        }
        p.apply_change(Change {
            id: edit.id,
            revision: edit.revision,
            details: Some(edit.details),
            visibility: Some(edit.visibility),
            price_usd_cents: None,
        })?;
        if let Some(photo) = self.save_photo(edit.image_base64, edit.upload).await? {
            p.photo_id = Some(photo);
        }
        self.save(p, was_public).await
    }

    pub async fn change_status(&self, change: StatusChange) -> Result<Painting> {
        let mut p = self.get(&change.id).await?;
        let was_public = crate::public::Audience::Public.includes(&p);
        if p.revision != change.revision {
            return Err(Error::Conflict);
        }
        let deleted = p.visibility == Visibility::Archived;
        match change.action {
            Action::Delete if !deleted => p.visibility = Visibility::Archived,
            Action::Restore if deleted => p.visibility = Visibility::Draft,
            Action::Sell if !deleted && p.details.info.availability != Availability::Sold => {
                p.previous_availability = Some(p.details.info.availability);
                p.details.info.availability = Availability::Sold;
            }
            Action::UndoSale if !deleted && p.details.info.availability == Availability::Sold => {
                let prior = p
                    .previous_availability
                    .take()
                    .unwrap_or(Availability::OnRequest);
                // Never republish a private work or invent an asking price on undo.
                p.details.info.availability = match prior {
                    Availability::Available if p.details.info.price_usd_cents.is_none() => {
                        Availability::OnRequest
                    }
                    Availability::Private if p.visibility == Visibility::Published => {
                        Availability::OnRequest
                    }
                    other => other,
                };
            }
            _ => return Err(Error::Bad("This action is unavailable for this painting")),
        }
        self.save(p, was_public).await
    }

    pub(crate) async fn save(&self, mut p: Painting, was_public: bool) -> Result<Painting> {
        p.revision += 1;
        let updated = self
            .db
            .update_painting(&p.id, p.revision, &serde_json::to_string(&p)?)
            .await?;
        if !updated {
            return Err(Error::Conflict);
        }
        // A replacement requires withdrawing the work first. Remove all sizes
        // and dated embeds on that transition, including MCP and admin edits.
        if was_public
            && !crate::public::Audience::Public.includes(&p)
            && let Some(cloud) = &self.aws
        {
            use aws_sdk_cloudfront::types::{InvalidationBatch, Paths};
            let paths = Paths::builder()
                .quantity(2)
                .items(format!("/gallery/{}/preview*", p.id))
                .items("/today.jpg*")
                .build()
                .map_err(|_| Error::Internal)?;
            let batch = InvalidationBatch::builder()
                .paths(paths)
                .caller_reference(format!("withdraw-{}-{}", p.id, p.revision))
                .build()
                .map_err(|_| Error::Internal)?;
            if cloud
                .cdn
                .create_invalidation()
                .distribution_id(&cloud.distribution)
                .invalidation_batch(batch)
                .send()
                .await
                .is_err()
            {
                // The edit is committed. Don't invite a retry with a stale revision.
                tracing::error!("CloudFront invalidation failed, waiting for short cache expiry");
            }
        }
        Ok(p)
    }
}

impl Painting {
    fn apply_change(&mut self, change: Change) -> Result<()> {
        if self.revision != change.revision {
            return Err(Error::Conflict);
        }
        if let Some(price) = change.price_usd_cents {
            if change.details.is_some() {
                return Err(Error::Bad("Specify either details or a price adjustment"));
            }
            self.details.info.price_usd_cents = Some(price);
            self.details.validate()?;
        } else if change.details.is_none() && change.visibility.is_none() {
            return Err(Error::Bad("Specify a change"));
        }
        if let Some(mut details) = change.details {
            // Older clients can still edit a painting without dropping its date.
            if details.painted_on.is_none() {
                details.painted_on = self.details.painted_on.take();
            }
            details.validate()?;
            if details.info.availability == Availability::Sold
                && self.details.info.availability != Availability::Sold
            {
                self.previous_availability = Some(self.details.info.availability);
            } else if details.info.availability != Availability::Sold {
                self.previous_availability = None;
            }
            self.details = details;
        }
        if let Some(visibility) = change.visibility {
            self.visibility = visibility;
        }
        if self.visibility == Visibility::Published {
            if self.photo_id.is_none() || self.details.info.availability == Availability::Private {
                return Err(Error::Bad(
                    "A public painting needs a photo and non-private availability",
                ));
            }
            if self.details.info.availability == Availability::Available
                && self.details.info.price_usd_cents.is_none()
            {
                return Err(Error::Bad("Provide a price or choose on_request"));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_paintings_can_be_dated_later() {
        let mut details: Details =
            serde_json::from_str(r#"{"title":"Study","availability":"private"}"#).unwrap();
        assert!(details.validate().is_ok());
        assert!(details.painted_on.is_none());
        for invalid in [
            "",
            "0000-01-01",
            "2024",
            "2024-2-28",
            "2025-02-29",
            "2024-10-01T00:00Z",
        ] {
            details.painted_on = Some(invalid.into());
            assert!(details.validate().is_err());
        }
        details.painted_on = Some("2024-02-29".into());
        assert!(details.validate().is_ok());
    }
}
