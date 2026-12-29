use crate::{App, Error, Result, Shared, db::profile::Profile};
use axum::{
    Json,
    extract::{Query, State},
    response::{IntoResponse, Response},
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Contents {
    headline: Option<String>,
    summary: Option<String>,
    portrait: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct Biography {
    headline: String,
    summary: String,
    has_portrait: bool,
}

#[derive(Serialize, ToSchema)]
pub struct ProfilePreview {
    pub revision: i64,
    has_draft: bool,
    profile: Biography,
}

#[derive(Deserialize, ToSchema, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ProfileEdit {
    revision: i64,
    headline: Option<String>,
    summary: Option<String>,
    /// Optional JPEG, PNG or WebP up to 4 MiB. Omit to keep the existing portrait.
    image_base64: Option<String>,
    upload: Option<crate::photos::Upload>,
    /// Restore the original site portrait in this draft.
    #[serde(default)]
    reset_portrait: bool,
}

#[derive(Deserialize, ToSchema, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Decision {
    Publish,
    Discard,
}

#[derive(Deserialize, ToSchema, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ProfileDecision {
    pub(crate) revision: i64,
    pub(crate) action: Decision,
}

impl Contents {
    fn read(row: &Profile, preview: bool) -> Result<Self> {
        let data = if preview {
            row.draft.as_ref().unwrap_or(&row.published)
        } else {
            &row.published
        };
        Ok(serde_json::from_str(data)?)
    }

    fn biography(self) -> Biography {
        Biography {
            headline: self.headline.unwrap_or_else(|| "About the artist".into()),
            summary: self.summary.unwrap_or_else(|| "Roselynn Imbleau is a painter, children’s book illustrator and pastel workshop teacher. She holds an MFA in Visual Arts from Jacksonville University.\n\nRoselynn calls her practice “Coalesced Play.” Working from observation and memory, she moves between landscape and abstraction, looking for a sense of stillness in the act of painting.\n\nHer work has appeared at the Alexander Brest Gallery, in Elder Gallery’s juried exhibition Carolinas Got Art, and at art fairs in Miami, New York, San Diego and Santa Fe.".into()),
            has_portrait: self.portrait.is_some(),
        }
    }
}

fn preview(row: &Profile) -> Result<ProfilePreview> {
    Ok(ProfilePreview {
        revision: row.revision,
        has_draft: row.draft.is_some(),
        profile: Contents::read(row, true)?.biography(),
    })
}

impl App {
    pub async fn profile(&self) -> Result<ProfilePreview> {
        preview(&self.db.profile().await?)
    }

    async fn save_profile(&self, mut row: Profile) -> Result<ProfilePreview> {
        if !self.db.save_profile(&row).await? {
            return Err(Error::Conflict);
        }
        row.revision += 1;
        preview(&row)
    }

    pub async fn edit_profile(&self, edit: ProfileEdit) -> Result<ProfilePreview> {
        let mut row = self.db.profile().await?;
        if row.revision != edit.revision {
            return Err(Error::Conflict);
        }
        let mut content = Contents::read(&row, true)?;
        if edit.headline.is_none()
            && edit.summary.is_none()
            && edit.image_base64.is_none()
            && edit.upload.is_none()
            && !edit.reset_portrait
        {
            return Err(Error::Bad("Choose a field to edit"));
        }
        if let Some(headline) = edit.headline {
            let title = headline.trim();
            if title.is_empty()
                || title.chars().count() > 120
                || title.chars().any(char::is_control)
            {
                return Err(Error::Bad("Enter a headline of 1–120 characters"));
            }
            content.headline = Some(title.to_owned());
        }
        if let Some(summary) = edit.summary {
            let body = summary.trim();
            if body.is_empty() || body.chars().count() > 4000 || body.contains('\0') {
                return Err(Error::Bad("Enter a summary of 1–4000 characters"));
            }
            content.summary = Some(body.to_owned());
        }
        if edit.reset_portrait {
            if edit.image_base64.is_some() || edit.upload.is_some() {
                return Err(Error::Bad("Choose one portrait change"));
            }
            content.portrait = None;
        } else if let Some(photo) = self.save_photo(edit.image_base64, edit.upload).await? {
            content.portrait = Some(photo);
        }
        row.draft = Some(serde_json::to_string(&content)?);
        self.save_profile(row).await
    }

    pub async fn decide_profile(&self, input: ProfileDecision) -> Result<ProfilePreview> {
        let mut row = self.db.profile().await?;
        if row.revision != input.revision {
            return Err(Error::Conflict);
        }
        let draft = row.draft.take().ok_or(Error::Bad("Save a draft first"))?;
        if matches!(input.action, Decision::Publish) {
            row.published = draft;
        }
        self.save_profile(row).await
    }

    async fn portrait(&self, admin: bool, size: crate::public::ImageSize) -> Result<Response> {
        let photo = Contents::read(&self.db.profile().await?, admin)?
            .portrait
            .ok_or(Error::Missing)?;
        let (mime, bytes) = self.web_image(&photo, size.size, false).await?;
        Ok((
            [
                ("content-type", mime),
                ("cache-control", "private, no-store"),
            ],
            bytes,
        )
            .into_response())
    }
}

#[utoipa::path(get, path="/gallery/profile",tag="Gallery", responses((status=200,body=Biography,description="Published biography")))]
pub async fn public_profile(State(app): State<Shared>) -> Result<Json<Biography>> {
    Ok(Json(
        Contents::read(&app.db.profile().await?, false)?.biography(),
    ))
}

#[utoipa::path(get, path="/gallery/profile/portrait",params(("size"=Option<u32>,Query,description="WebP long edge in pixels")),tag="Gallery",responses((status=200,content((inline(crate::ImageBytes)="image/jpeg"),(inline(crate::ImageBytes)="image/webp")),description="Published portrait"),(status=404,description="Use default portrait")))]
pub async fn public_portrait(
    State(app): State<Shared>,
    Query(size): Query<crate::public::ImageSize>,
) -> Result<Response> {
    app.portrait(false, size).await
}

#[utoipa::path(get,path="/draft/profile/portrait",params(("revision"=Option<i64>,Query,description="Refresh the preview after edits"),("size"=Option<u32>,Query,description="WebP long edge in pixels")),tag="Drafts",security(("draft_view"=[])),responses((status=200,content((inline(crate::ImageBytes)="image/jpeg"),(inline(crate::ImageBytes)="image/webp")),description="Portrait preview"),(status=404,description="Use default portrait")))]
pub async fn admin_portrait(
    State(app): State<Shared>,
    Query(size): Query<crate::public::ImageSize>,
) -> Result<Response> {
    app.portrait(true, size).await
}

#[utoipa::path(get,path="/draft/profile",tag="Drafts",security(("draft_view"=[])),responses((status=200,body=ProfilePreview,description="Latest biography, including unpublished changes")))]
pub async fn admin_profile(State(app): State<Shared>) -> Result<Json<ProfilePreview>> {
    Ok(Json(app.profile().await?))
}

#[utoipa::path(post,path="/draft/profile",tag="Drafts",security(("draft_view"=[])),request_body=ProfileEdit,responses((status=200,body=ProfilePreview,description="Draft saved"),(status=400,description="Invalid biography or portrait"),(status=409,description="Stale revision")))]
pub async fn save_profile(
    State(app): State<Shared>,
    Json(edit): Json<ProfileEdit>,
) -> Result<Json<ProfilePreview>> {
    Ok(Json(app.edit_profile(edit).await?))
}

#[utoipa::path(post,path="/draft/profile/decision",tag="Drafts",security(("draft_view"=[])),request_body=ProfileDecision,responses((status=200,body=ProfilePreview,description="Changes published or discarded"),(status=409,description="Stale revision")))]
pub async fn decide_profile(
    State(app): State<Shared>,
    Json(input): Json<ProfileDecision>,
) -> Result<Json<ProfilePreview>> {
    Ok(Json(app.decide_profile(input).await?))
}
