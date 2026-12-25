use crate::{
    Error, Result, Shared,
    db::profile::Profile,
    profile::{Decision, ProfileDecision},
};
use axum::{
    Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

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
            Self::Cv => 3,
        }
    }
}

#[derive(Serialize, ToSchema)]
pub struct PagePreview {
    page: ArtistPage,
    revision: i64,
    has_draft: bool,
    text: Option<String>,
}

fn preview(page: ArtistPage, row: &Profile, admin: bool) -> PagePreview {
    let draft = row.draft.as_ref().filter(|_| admin);
    PagePreview {
        page,
        revision: if admin { row.revision } else { 0 },
        has_draft: draft.is_some(),
        text: matches!(page, ArtistPage::Bio).then(|| draft.unwrap_or(&row.published).clone()),
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct PageEdit {
    revision: i64,
    text: Option<String>,
    pdf_base64: Option<String>,
}

#[utoipa::path(get,path="/gallery/pages/{page}",tag="Gallery",params(("page" = ArtistPage, Path)),responses((status=200,body=PagePreview)))]
pub async fn public_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
) -> Result<Json<PagePreview>> {
    Ok(Json(preview(
        page,
        &app.db.artist_page(page.id()).await?,
        false,
    )))
}

#[utoipa::path(get,path="/draft/pages/{page}",tag="Drafts",security(("draft_view"=[])),params(("page" = ArtistPage, Path)),responses((status=200,body=PagePreview)))]
pub async fn admin_page(
    State(app): State<Shared>,
    Path(page): Path<ArtistPage>,
) -> Result<Json<PagePreview>> {
    Ok(Json(preview(
        page,
        &app.db.artist_page(page.id()).await?,
        true,
    )))
}

async fn save(app: &Shared, page: ArtistPage, mut row: Profile) -> Result<Json<PagePreview>> {
    if !app.db.save_profile(&row).await? {
        return Err(Error::Conflict);
    }
    row.revision += 1;
    Ok(Json(preview(page, &row, true)))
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
    row.draft = Some(match (page, edit.text, edit.pdf_base64) {
        (ArtistPage::Bio, Some(text), None)
            if !text.trim().is_empty() && text.chars().count() <= 4000 && !text.contains('\0') =>
        {
            text.trim().to_owned()
        }
        (ArtistPage::Cv, None, Some(encoded)) => {
            let invalid = || Error::Bad("Choose a PDF no larger than 4 MiB");
            let pdf = STANDARD.decode(encoded).map_err(|_| invalid())?;
            if pdf.len() > crate::photos::MAX
                || !pdf.starts_with(b"%PDF-")
                || !pdf.trim_ascii_end().ends_with(b"%%EOF")
            {
                return Err(invalid());
            }
            let key = Uuid::new_v4().to_string();
            app.write_asset(&key, "cv.pdf", pdf, "application/pdf")
                .await?;
            key
        }
        _ => {
            return Err(Error::Bad(
                "Provide a biography or a CV PDF for the selected page",
            ));
        }
    });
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

async fn pdf(app: &Shared, admin: bool) -> Result<Response> {
    let row = app.db.artist_page(ArtistPage::Cv.id()).await?;
    let key = row.draft.filter(|_| admin).unwrap_or(row.published);
    let bytes = if key.is_empty() {
        include_bytes!("../assets/blank-cv.pdf").to_vec()
    } else {
        app.read_asset(format!("{key}/cv.pdf")).await?
    };
    Ok((
        [
            ("content-type", "application/pdf"),
            (
                "content-disposition",
                "attachment; filename=\"artist-cv.pdf\"",
            ),
            ("x-content-type-options", "nosniff"),
            ("cache-control", "private, no-store"),
        ],
        bytes,
    )
        .into_response())
}

#[utoipa::path(get,path="/gallery/cv.pdf",tag="Gallery",responses((status=200,body=inline(crate::ImageBytes),content_type="application/pdf")))]
pub async fn public_cv(State(app): State<Shared>) -> Result<Response> {
    pdf(&app, false).await
}

#[utoipa::path(get,path="/draft/cv.pdf",tag="Drafts",security(("draft_view"=[])),responses((status=200,body=inline(crate::ImageBytes),content_type="application/pdf")))]
pub async fn admin_cv(State(app): State<Shared>) -> Result<Response> {
    pdf(&app, true).await
}
