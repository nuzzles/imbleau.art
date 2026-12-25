use crate::{
    Error, Result, Shared,
    db::profile::Profile,
    profile::{Decision, ProfileDecision},
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

const HEADER_ID: i64 = 4;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct HeaderText {
    name: String,
    tagline: String,
}

#[derive(Serialize, ToSchema)]
pub struct HeaderPreview {
    header: HeaderText,
    revision: i64,
    has_draft: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct HeaderEdit {
    revision: i64,
    header: HeaderText,
}

fn preview(row: Profile) -> Result<Json<HeaderPreview>> {
    Ok(Json(HeaderPreview {
        header: serde_json::from_str(row.draft.as_ref().unwrap_or(&row.published))?,
        revision: row.revision,
        has_draft: row.draft.is_some(),
    }))
}

async fn save(app: &Shared, mut row: Profile) -> Result<Json<HeaderPreview>> {
    if !app.db.save_profile(&row).await? {
        return Err(Error::Conflict);
    }
    row.revision += 1;
    preview(row)
}

#[utoipa::path(get,path="/gallery/header",tag="Gallery",responses((status=200,body=HeaderText,description="Published header name and tagline")))]
pub async fn public_header(State(app): State<Shared>) -> Result<Json<HeaderText>> {
    Ok(Json(serde_json::from_str(
        &app.db.artist_page(HEADER_ID).await?.published,
    )?))
}

#[utoipa::path(get,path="/draft/header",tag="Drafts",security(("draft_view"=[])),responses((status=200,body=HeaderPreview)))]
pub async fn admin_header(State(app): State<Shared>) -> Result<Json<HeaderPreview>> {
    preview(app.db.artist_page(HEADER_ID).await?)
}

#[utoipa::path(post,path="/draft/header",tag="Drafts",security(("draft_view"=[])),request_body=HeaderEdit,responses((status=200,body=HeaderPreview),(status=400,description="Invalid name or tagline"),(status=409,description="Stale revision")))]
pub async fn save_header(
    State(app): State<Shared>,
    Json(edit): Json<HeaderEdit>,
) -> Result<Json<HeaderPreview>> {
    let mut row = app.db.artist_page(HEADER_ID).await?;
    if row.revision != edit.revision {
        return Err(Error::Conflict);
    }
    let header = HeaderText {
        name: edit.header.name.trim().to_owned(),
        tagline: edit.header.tagline.trim().to_owned(),
    };
    if header.name.is_empty()
        || [&header.name, &header.tagline]
            .iter()
            .any(|text| text.chars().count() > 60 || text.chars().any(char::is_control))
    {
        return Err(Error::Bad(
            "Enter a name and an optional tagline of up to 60 characters each",
        ));
    }
    row.draft = Some(serde_json::to_string(&header)?);
    save(&app, row).await
}

#[utoipa::path(post,path="/draft/header/decision",tag="Drafts",security(("draft_view"=[])),request_body=ProfileDecision,responses((status=200,body=HeaderPreview),(status=409,description="Stale revision")))]
pub async fn decide_header(
    State(app): State<Shared>,
    Json(input): Json<ProfileDecision>,
) -> Result<Json<HeaderPreview>> {
    let mut row = app.db.artist_page(HEADER_ID).await?;
    if row.revision != input.revision {
        return Err(Error::Conflict);
    }
    let draft = row.draft.take().ok_or(Error::Bad("Save a draft first"))?;
    if matches!(input.action, Decision::Publish) {
        row.published = draft;
    }
    save(&app, row).await
}
