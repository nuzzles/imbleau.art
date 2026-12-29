use crate::{
    App, Error, Result,
    gallery::{Painting, Selection, Visibility},
};
use image::{DynamicImage, ImageDecoder, ImageReader};
use std::io::Cursor;
use uuid::Uuid;

pub(crate) const PUBLIC_CACHE: &str =
    "public, max-age=0, s-maxage=60, must-revalidate, stale-if-error=0";
const SIZES: [u32; 3] = [360, 720, 1200];

pub const MAX: usize = 4 * 1024 * 1024;
const MAX_PARTS: u8 = 16;
const MAX_PIXELS: u64 = 64_000_000;
const DISPLAY: [u32; 4] = [360, 720, 1200, 1920];
const INVALID: Error =
    Error::Bad("Could not open this photo. Choose a different photo or try a screenshot.");
const INCOMPLETE: Error = Error::Bad("The photo upload is incomplete. Save again to retry.");

#[derive(serde::Deserialize, utoipa::ToSchema, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    id: String,
    parts: u8,
}

fn folder(id: &str) -> Result<String> {
    let id = Uuid::parse_str(id).map_err(|_| INCOMPLETE)?;
    Ok(format!("incoming/{id}"))
}

/// Stage one 0-based part (up to 4 MiB). No draft changes until the artist saves.
#[utoipa::path(post,path="/draft/uploads/{id}/{part}",tag="Drafts",security(("draft_view"=[])),
    params(("id"=String,Path,description="Random UUID per file"),("part"=u8,Path,description="0 through 15")),
    request_body(content=inline(crate::ImageBytes),content_type="application/octet-stream"),
    responses((status=204,description="Part stored"),(status=400,description="Invalid part"),(status=401,description="Sign in required"),(status=413,description="Part too large")))]
pub async fn upload_part(
    axum::extract::State(app): axum::extract::State<crate::Shared>,
    axum::extract::Path((id, part)): axum::extract::Path<(String, u8)>,
    data: axum::body::Bytes,
) -> Result<axum::http::StatusCode> {
    if part >= MAX_PARTS || data.is_empty() || data.len() > MAX {
        return Err(INCOMPLETE);
    }
    app.write_asset(
        &folder(&id)?,
        &part.to_string(),
        data.to_vec(),
        "application/octet-stream",
    )
    .await?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}

// Decode by content. HEIF transforms and colour conversion are handled by heifer.
fn decode(input: &[u8]) -> Result<DynamicImage> {
    if input.get(4..8) == Some(b"ftyp") {
        let options = heifer::Options::new()
            .with_max_pixels(MAX_PIXELS)
            .with_max_memory_bytes(768 * 1024 * 1024)
            .with_max_threads(1);
        let rgba = heifer::decode_srgb_rgba8(input, &options).map_err(|_| INVALID)?;
        return image::RgbaImage::from_raw(rgba.width, rgba.height, rgba.data)
            .map(DynamicImage::ImageRgba8)
            .ok_or(INVALID);
    }
    let mut reader = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .map_err(|_| INVALID)?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(20000);
    limits.max_image_height = Some(20000);
    limits.max_alloc = Some(384 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| INVALID)?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS
        || decoder.total_bytes() > 320 * 1024 * 1024
    {
        return Err(INVALID);
    }
    let orientation = decoder.orientation().map_err(|_| INVALID)?;
    let mut image = image::DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?;
    image.apply_orientation(orientation);
    Ok(image)
}

fn preview(input: &[u8]) -> Result<DynamicImage> {
    let mut image = decode(input)?;
    if image.width() == 0 || image.height() == 0 || image.width().max(image.height()) > 20000 {
        return Err(INVALID);
    }
    if image.width() > 1920 || image.height() > 1920 {
        image = image.thumbnail(1920, 1920);
    }
    Ok(image)
}

fn fit(image: &DynamicImage, edge: u32) -> std::borrow::Cow<'_, DynamicImage> {
    if image.width().max(image.height()) > edge {
        std::borrow::Cow::Owned(image.thumbnail(edge, edge))
    } else {
        std::borrow::Cow::Borrowed(image)
    }
}

fn webp(image: &DynamicImage, edge: u32) -> Result<Vec<u8>> {
    let pixels = image.to_rgba8();
    let quality = if edge <= 720 { 82.0 } else { 89.0 };
    webp::Encoder::from_rgba(&pixels, pixels.width(), pixels.height())
        .encode_simple(false, quality)
        .map(|bytes| bytes.to_vec())
        .map_err(|_| Error::Internal)
}

fn jpeg(image: &DynamicImage, quality: u8) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
        .encode_image(&image.to_rgb8())
        .map_err(|_| INVALID)?;
    Ok(out)
}

// Only decode a bounded, metadata-free JPEG previously created by preview().
pub fn thumbnail(bytes: Vec<u8>, max_edge: u32) -> Result<Vec<u8>> {
    let reader = ImageReader::with_format(Cursor::new(&bytes), image::ImageFormat::Jpeg);
    let (width, height) = reader.into_dimensions().map_err(|_| Error::Internal)?;
    if width.max(height) <= max_edge {
        return Ok(bytes);
    }
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::Jpeg)
        .map_err(|_| Error::Internal)?
        .thumbnail(max_edge, max_edge);
    jpeg(&image, 84)
}

impl App {
    pub(crate) async fn save_photo(
        &self,
        inline: Option<String>,
        upload: Option<Upload>,
    ) -> Result<Option<String>> {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let bytes = match (inline, upload) {
            (None, None) => return Ok(None),
            (Some(data), None) => {
                let bytes = STANDARD.decode(data).map_err(|_| INVALID)?;
                if bytes.len() > MAX {
                    return Err(INVALID);
                }
                bytes
            }
            (None, Some(Upload { id, parts })) if (1..=MAX_PARTS).contains(&parts) => {
                let folder = folder(&id)?;
                let mut bytes = Vec::with_capacity(usize::from(parts) * MAX);
                for part in 0..parts {
                    let data = self
                        .read_asset(format!("{folder}/{part}"))
                        .await
                        .map_err(|_| INCOMPLETE)?;
                    if data.is_empty()
                        || data.len() > MAX
                        || (part + 1 < parts && data.len() != MAX)
                    {
                        return Err(INCOMPLETE);
                    }
                    bytes.extend(data);
                }
                bytes
            }
            _ => return Err(INCOMPLETE),
        };
        self.store_photo(bytes).await.map(Some)
    }

    pub(crate) async fn web_image(
        &self,
        photo: &str,
        edge: Option<u32>,
        thumbnail_only: bool,
    ) -> Result<(&'static str, Vec<u8>)> {
        if let Some(edge) = edge {
            if !DISPLAY.contains(&edge) {
                return Err(Error::Bad("Unknown image size"));
            }
            if let Ok(bytes) = self.read_asset(format!("{photo}/{edge}.webp")).await {
                return Ok(("image/webp", bytes));
            }
            // During rollout a legacy photo may only have JPEG variants.
        }
        let size = edge
            .or(thumbnail_only.then_some(720))
            .filter(|&size| size != 1920);
        Ok(("image/jpeg", self.display(photo, size).await?))
    }

    pub async fn preview_bytes(&self, id: &str) -> Result<Vec<u8>> {
        let photo = self.get(id).await?.photo_id.ok_or(Error::Missing)?;
        self.read_preview(&photo).await
    }

    pub(crate) async fn read_preview(&self, photo: &str) -> Result<Vec<u8>> {
        self.read_asset(format!("{photo}/preview.jpg")).await
    }

    pub(crate) async fn display(&self, photo: &str, size: Option<u32>) -> Result<Vec<u8>> {
        let Some(edge) = size else {
            return self.read_preview(photo).await;
        };
        match self.read_asset(format!("{photo}/{edge}.jpg")).await {
            Ok(bytes) => Ok(bytes),
            // Old uploads can still be served while the backfill runs.
            Err(_) => thumbnail(self.read_preview(photo).await?, edge),
        }
    }

    pub(crate) async fn read_asset(&self, key: String) -> Result<Vec<u8>> {
        if let Some(cloud) = &self.aws {
            let response = cloud
                .s3
                .get_object()
                .bucket(&cloud.bucket)
                .key(key)
                .send()
                .await
                .map_err(|_| Error::Internal)?;
            Ok(response
                .body
                .collect()
                .await
                .map_err(|_| Error::Internal)?
                .to_vec())
        } else {
            tokio::fs::read(format!("target/photos/{key}"))
                .await
                .map_err(|_| Error::Internal)
        }
    }

    pub async fn photo(&self, sel: Selection, bytes: Vec<u8>) -> Result<Painting> {
        let mut p = self.get(&sel.id).await?;
        if sel.revision != p.revision {
            return Err(Error::Conflict);
        }
        if p.visibility != Visibility::Draft {
            return Err(Error::Bad(
                "Move the painting to draft before changing its photo",
            ));
        }
        p.photo_id = Some(self.store_photo(bytes).await?);
        self.save(p, false).await
    }

    pub(crate) async fn store_photo(&self, bytes: Vec<u8>) -> Result<String> {
        if bytes.len() > MAX * usize::from(MAX_PARTS) {
            return Err(INVALID);
        }
        let image = preview(&bytes).inspect_err(|_| tracing::warn!("Photo decoding failed"))?;
        let photo_id = Uuid::new_v4().to_string();
        let mut files = Vec::new();
        // Resize once per size. Keep JPEG for embeds and pre-WebP clients.
        let full = jpeg(&image, 90)?;
        for edge in DISPLAY {
            let scaled = fit(&image, edge);
            files.push((format!("{edge}.webp"), webp(&scaled, edge)?, "image/webp"));
            if SIZES.contains(&edge) {
                let copy = match scaled {
                    std::borrow::Cow::Borrowed(_) => full.clone(),
                    std::borrow::Cow::Owned(smaller) => jpeg(&smaller, 84)?,
                };
                files.push((format!("{edge}.jpg"), copy, "image/jpeg"));
            }
        }
        files.push(("original".to_owned(), bytes, "application/octet-stream"));
        files.push(("preview.jpg".to_owned(), full, "image/jpeg"));
        for (suffix, data, mime) in files {
            self.write_asset(&photo_id, &suffix, data, mime).await?;
        }
        tracing::info!("Private photo and display copies stored");
        Ok(photo_id)
    }

    pub(crate) async fn write_asset(
        &self,
        folder: &str,
        filename: &str,
        data: Vec<u8>,
        mime: &str,
    ) -> Result<()> {
        let key = format!("{folder}/{filename}");
        if let Some(cloud) = &self.aws {
            cloud
                .s3
                .put_object()
                .bucket(&cloud.bucket)
                .key(key)
                .body(data.into())
                .content_type(mime)
                .send()
                .await
                .map_err(|_| Error::Internal)?;
        } else {
            tokio::fs::create_dir_all(format!("target/photos/{folder}"))
                .await
                .map_err(|_| Error::Internal)?;
            tokio::fs::write(format!("target/photos/{key}"), data)
                .await
                .map_err(|_| Error::Internal)?;
        }
        Ok(())
    }
}

// Use existing metadata-free display JPEGs for older photos. Never read originals
// or overwrite an existing variant, even if another writer won the race.
#[cfg(feature = "local")]
pub async fn backfill(bucket: &str) -> anyhow::Result<usize> {
    let sdk = aws_config::load_defaults(aws_config::BehaviorVersion::latest()).await;
    let s3 = aws_sdk_s3::Client::new(&sdk);
    let mut pages = s3.list_objects_v2().bucket(bucket).into_paginator().send();
    let mut keys = std::collections::HashSet::new();
    while let Some(page) = pages.next().await {
        keys.extend(
            page?
                .contents
                .unwrap_or_default()
                .into_iter()
                .filter_map(|o| o.key),
        );
    }
    let mut count = 0;
    for key in &keys {
        let Some(photo) = key.strip_suffix("/preview.jpg") else {
            continue;
        };
        if Uuid::parse_str(photo).is_err() {
            continue;
        }
        let mut source = None;
        for (edge, ext, mime) in SIZES
            .map(|size| (size, "jpg", "image/jpeg"))
            .into_iter()
            .chain(DISPLAY.map(|size| (size, "webp", "image/webp")))
        {
            let target = format!("{photo}/{edge}.{ext}");
            if keys.contains(&target) {
                continue;
            }
            if source.is_none() {
                let jpeg = s3
                    .get_object()
                    .bucket(bucket)
                    .key(key)
                    .send()
                    .await?
                    .body
                    .collect()
                    .await?
                    .into_bytes();
                let decoded = preview(&jpeg).map_err(|_| anyhow::anyhow!("Invalid preview"))?;
                source = Some((jpeg, decoded));
            }
            let (jpeg, decoded) = source.as_ref().unwrap();
            let bytes = if ext == "jpg" {
                thumbnail(jpeg.to_vec(), edge)
            } else {
                webp(&fit(decoded, edge), edge)
            }
            .map_err(|_| anyhow::anyhow!("Failed to resize preview"))?;
            s3.put_object()
                .bucket(bucket)
                .key(target)
                .if_none_match("*")
                .content_type(mime)
                .body(bytes.into())
                .send()
                .await?;
            count += 1;
        }
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn thumbnails_fit_the_long_edge_without_upscaling() {
        for (width, height) in [(1440, 720), (720, 1440)] {
            let mut jpeg = Vec::new();
            image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
                .encode_image(&image::RgbImage::new(width, height))
                .unwrap();
            for edge in [360, 720, 1200] {
                let Ok(resized) = thumbnail(jpeg.clone(), edge) else {
                    panic!("could not resize preview")
                };
                let size =
                    ImageReader::with_format(Cursor::new(&resized), image::ImageFormat::Jpeg)
                        .into_dimensions()
                        .unwrap();
                assert_eq!(size, (width * edge / 1440, height * edge / 1440));
                assert!(resized.len() < jpeg.len());
                assert_eq!(thumbnail(resized.clone(), 1920).ok(), Some(resized));
            }
        }
    }

    #[test]
    fn webp_preserves_aspect_ratio_and_never_enlarges() {
        for (width, height) in [(1280, 640), (640, 1280), (80, 40)] {
            let image = DynamicImage::new_rgb8(width, height);
            for edge in DISPLAY {
                let bytes = webp(&fit(&image, edge), edge).ok().unwrap();
                assert_eq!(&bytes[8..12], b"WEBP");
                let frame = image::load_from_memory(&bytes).unwrap();
                assert_eq!(
                    frame.width().max(frame.height()),
                    edge.min(width.max(height))
                );
                assert_eq!(frame.width() * height, frame.height() * width);
            }
        }
    }

    #[test]
    fn rejects_invalid_images() {
        assert!(preview(b"bad image").is_err());
    }
}
