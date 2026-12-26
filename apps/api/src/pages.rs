use crate::{
    Error, Result, Shared,
    db::profile::Profile,
    profile::{Decision, ProfileDecision},
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ArtistPage {
    Bio,
    Cv,
}

impl ArtistPage {
    fn id(self) -> i64 {
        match self {
            Self::Bio => 2,
            // Row 3 belongs to the retired PDF upload workflow.
            Self::Cv => 5,
        }
    }
}

#[derive(Serialize, ToSchema)]
pub struct PagePreview {
    page: ArtistPage,
    revision: i64,
    has_draft: bool,
    text: String,
}

fn preview(page: ArtistPage, row: Profile, admin: bool) -> Json<PagePreview> {
    let draft = row.draft.filter(|_| admin);
    Json(PagePreview {
        page,
        revision: if admin { row.revision } else { 0 },
        has_draft: draft.is_some(),
        text: draft.unwrap_or(row.published),
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct PageEdit {
    revision: i64,
    /// Biography (up to 4,000 characters) or editable CV source (up to 32,000).
    text: String,
}

#[utoipa::path(get,path="/gallery/pages/{page}",tag="Gallery",params(("page" = ArtistPage, Path)),responses((status=200,body=PagePreview)))]
pub async fn public_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
) -> Result<Json<PagePreview>> {
    Ok(preview(page, app.db.artist_page(page.id()).await?, false))
}

#[utoipa::path(get,path="/draft/pages/{page}",tag="Drafts",security(("draft_view"=[])),params(("page" = ArtistPage, Path)),responses((status=200,body=PagePreview)))]
pub async fn admin_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
) -> Result<Json<PagePreview>> {
    Ok(preview(page, app.db.artist_page(page.id()).await?, true))
}

async fn save(app: &Shared, page: ArtistPage, mut row: Profile) -> Result<Json<PagePreview>> {
    if !app.db.save_profile(&row).await? {
        return Err(Error::Conflict);
    }
    row.revision += 1;
    Ok(preview(page, row, true))
}

#[utoipa::path(post,path="/draft/pages/{page}",tag="Drafts",security(("draft_view"=[])),params(("page" = ArtistPage, Path)),request_body=PageEdit,responses((status=200,body=PagePreview),(status=400,description="Invalid page content"),(status=409,description="Stale revision")))]
pub async fn save_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
    Json(edit): Json<PageEdit>,
) -> Result<Json<PagePreview>> {
    let mut row = app.db.artist_page(page.id()).await?;
    if edit.revision != row.revision {
        return Err(Error::Conflict);
    }
    let (limit, message) = match page {
        ArtistPage::Bio => (4000, "Enter up to 4,000 characters of biography text"),
        ArtistPage::Cv => (32_000, "Enter up to 32,000 characters of CV text"),
    };
    let text = edit.text.trim();
    if text.is_empty() || edit.text.chars().count() > limit || text.contains('\0') {
        return Err(Error::Bad(message));
    }
    row.draft = Some(text.to_owned());
    save(&app, page, row).await
}

#[utoipa::path(post,path="/draft/pages/{page}/decision",tag="Drafts",security(("draft_view"=[])),params(("page" = ArtistPage, Path)),request_body=ProfileDecision,responses((status=200,body=PagePreview),(status=409,description="Stale revision")))]
pub async fn decide_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
    Json(input): Json<ProfileDecision>,
) -> Result<Json<PagePreview>> {
    let mut row = app.db.artist_page(page.id()).await?;
    if input.revision != row.revision {
        return Err(Error::Conflict);
    }
    let draft = row.draft.take().ok_or(Error::Bad("Save a draft first"))?;
    if matches!(input.action, Decision::Publish) {
        row.published = draft;
    }
    save(&app, page, row).await
}
