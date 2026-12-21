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

impl Details {
    fn validate(&self) -> Result<()> {
        if self.title.trim().is_empty()
            || self.title.len() > 256
            || self.price_usd_cents.is_some_and(|v| v <= 0)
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

    pub async fn create(&self, details: Details) -> Result<Painting> {
        details.validate()?;
        let p = Painting {
            id: Uuid::new_v4().to_string(),
            revision: 1,
            visibility: Visibility::Draft,
            details,
            photo_id: None,
            previous_availability: None,
        };
        self.db
            .insert_painting(&p.id, &serde_json::to_string(&p)?)
            .await?;
        Ok(p)
    }

    pub async fn edit(&self, change: Change) -> Result<Painting> {
        let mut p = self.get(&change.id).await?;
        if p.revision != change.revision {
            return Err(Error::Conflict);
        }
        if let Some(price) = change.price_usd_cents {
            if change.details.is_some() {
                return Err(Error::Bad("Specify either details or a price adjustment"));
            }
            p.details.price_usd_cents = Some(price);
            p.details.validate()?;
        } else if change.details.is_none() && change.visibility.is_none() {
            return Err(Error::Bad("Specify a change"));
        }
        if let Some(details) = change.details {
            details.validate()?;
            if details.availability != Availability::Sold {
                p.previous_availability = None;
            }
            p.details = details;
        }
        if let Some(visibility) = change.visibility {
            p.visibility = visibility;
        }
        if p.visibility == Visibility::Published {
            if p.photo_id.is_none() || p.details.availability == Availability::Private {
                return Err(Error::Bad(
                    "A public painting needs a photo and non-private availability",
                ));
            }
            if p.details.availability == Availability::Available
                && p.details.price_usd_cents.is_none()
            {
                return Err(Error::Bad("Provide a price or choose on_request"));
            }
        }
        self.save(p).await
    }

    pub async fn change_status(&self, change: StatusChange) -> Result<Painting> {
        let mut p = self.get(&change.id).await?;
        if p.revision != change.revision {
            return Err(Error::Conflict);
        }
        let deleted = p.visibility == Visibility::Archived;
        match change.action {
            Action::Delete if !deleted => p.visibility = Visibility::Archived,
            Action::Restore if deleted => p.visibility = Visibility::Draft,
            Action::Sell if !deleted && p.details.availability != Availability::Sold => {
                p.previous_availability = Some(p.details.availability);
                p.details.availability = Availability::Sold;
            }
            Action::UndoSale if !deleted && p.details.availability == Availability::Sold => {
                let prior = p
                    .previous_availability
                    .take()
                    .unwrap_or(Availability::OnRequest);
                // Never republish a private work or invent an asking price on undo.
                p.details.availability = match prior {
                    Availability::Available if p.details.price_usd_cents.is_none() => {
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
        self.save(p).await
    }

    pub async fn save(&self, mut p: Painting) -> Result<Painting> {
        p.revision += 1;
        let updated = self
            .db
            .update_painting(&p.id, p.revision, &serde_json::to_string(&p)?)
            .await?;
        if !updated {
            return Err(Error::Conflict);
        }
        Ok(p)
    }
}
