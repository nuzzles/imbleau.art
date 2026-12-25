use crate::{App, Details, Error, Page, Painting, Result, Shared, public::Audience};
use axum::{
    Json,
    extract::{Query, State},
};
use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

#[derive(Default, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
#[serde(deny_unknown_fields)]
pub struct Day {
    year: Option<i32>,
    month: Option<u8>,
    day: Option<u8>,
}

impl Day {
    fn resolve(self, today: Date) -> Result<Date> {
        let invalid = Error::Bad("Use a complete UTC date from 1970 through today");
        match (self.year, self.month, self.day) {
            (None, None, None) => Ok(today),
            (Some(y), Some(m), Some(d)) if y >= 1970 => m
                .try_into()
                .ok()
                .and_then(|month| Date::from_calendar_date(y, month, d).ok())
                .filter(|date| *date <= today)
                .ok_or(invalid),
            _ => Err(invalid),
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct DailyArt {
    date: String,
    artist: String,
    id: String,
    #[serde(flatten)]
    details: Details,
    painting: String,
    permalink: String,
    image: String,
    json: String,
}

impl App {
    // Reservoir sampling gives each eligible painting the same chance across
    // all pages without keeping the entire catalog in memory.
    async fn choose(&self) -> Result<String> {
        let mut page = Page::default();
        let mut choice = None;
        let mut count = 0u128;
        loop {
            let batch = self.list(page).await?;
            let more = batch.len() == 50;
            page = Page {
                after: batch.last().map(|p| p.id.clone()),
            };
            for painting in batch.into_iter().filter(|p| Audience::Public.includes(p)) {
                count += 1;
                if Uuid::new_v4().as_u128().is_multiple_of(count) {
                    choice = Some(painting.id);
                }
            }
            if !more {
                return choice.ok_or(Error::Missing);
            }
        }
    }

    async fn selection(&self, date: Date) -> Result<Painting> {
        let day = date.to_string();
        let id = match self.db.daily_art(&day).await? {
            Some(id) => id,
            None => {
                self.db
                    .assign_daily_art(&day, &self.choose().await?)
                    .await?
            }
        };
        // A permanent link must never bypass changes to publication status.
        let painting = self.get(&id).await?;
        if !Audience::Public.includes(&painting) {
            return Err(Error::Missing);
        }
        Ok(painting)
    }
}

type Headers = [(&'static str, &'static str); 2];

/// Random public painting for today (UTC). Supply all three fields to revisit a date.
#[utoipa::path(get, path="/today.json", tag="Gallery", params(Day),
    responses((status=200,body=DailyArt,description="The day's work with current public details and dated links"),
        (status=400,description="Invalid, partial or future date"), (status=404,description="No public painting available")))]
pub async fn daily_art(
    State(app): State<Shared>,
    Query(day): Query<Day>,
) -> Result<(Headers, Json<DailyArt>)> {
    let date = day.resolve(OffsetDateTime::now_utc().date())?;
    let p = app.selection(date).await?;
    let query = format!(
        "year={}&month={}&day={}",
        date.year(),
        u8::from(date.month()),
        date.day()
    );
    let art = DailyArt {
        date: date.to_string(),
        artist: "Roselynn Imbleau".into(),
        painting: format!("{}/painting/{}", app.site(), p.id),
        id: p.id,
        details: p.details,
        permalink: format!("{}/today?{query}", app.site()),
        image: format!(
            "{}/today.jpg?{query}",
            if app.aws.is_some() {
                app.site()
            } else {
                &app.origin
            }
        ),
        json: format!("{}/today.json?{query}", app.origin),
    };
    Ok((
        [
            ("content-type", "application/json"),
            ("cache-control", "no-store"),
        ],
        Json(art),
    ))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub enum DailySize {
    #[serde(rename = "360")]
    Small = 360,
    #[serde(rename = "720")]
    Medium = 720,
    #[serde(rename = "1200")]
    Large = 1200,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
#[serde(deny_unknown_fields)]
pub struct DailyImage {
    year: Option<i32>,
    month: Option<u8>,
    day: Option<u8>,
    /// Maximum long edge in pixels. Omit for the full display JPEG (up to 1920 px).
    size: Option<DailySize>,
}

/// Embeddable metadata-free JPEG of the daily painting. Dates use UTC.
#[utoipa::path(get, path="/today.jpg", tag="Gallery", params(DailyImage),
    responses((status=200,body=inline(crate::ImageBytes),content_type="image/jpeg",description="Daily painting"),
        (status=400,description="Invalid size or invalid, partial or future date"), (status=404,description="No public painting available")))]
pub async fn daily_image(
    State(app): State<Shared>,
    Query(query): Query<DailyImage>,
) -> Result<(Headers, Vec<u8>)> {
    let day = Day {
        year: query.year,
        month: query.month,
        day: query.day,
    };
    let p = app
        .selection(day.resolve(OffsetDateTime::now_utc().date())?)
        .await?;
    let bytes = app
        .display(
            &p.photo_id.ok_or(Error::Missing)?,
            query.size.map(|size| size as u32),
        )
        .await?;
    Ok((
        [
            ("content-type", "image/jpeg"),
            ("cache-control", crate::photos::PUBLIC_CACHE),
        ],
        bytes,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utc_dates_are_complete_and_never_assign_future_days() {
        let today = Date::from_calendar_date(2026, time::Month::December, 20).unwrap();
        assert_eq!(Day::default().resolve(today).ok(), Some(today));
        let leap = |year| {
            Day {
                year: Some(year),
                month: Some(2),
                day: Some(29),
            }
            .resolve(today)
        };
        assert!(leap(2024).is_ok());
        assert!(leap(2025).is_err());
        assert!(leap(2028).is_err());
        assert!(leap(1968).is_err());
        assert!(
            Day {
                day: Some(20),
                ..Day::default()
            }
            .resolve(today)
            .is_err()
        );
    }
}
