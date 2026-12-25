use crate::{
    App, Error, Result,
    gallery::{Painting, Selection, Visibility},
};
use image::{ImageDecoder, ImageReader};
use std::io::Cursor;
use uuid::Uuid;

pub(crate) const PUBLIC_CACHE: &str =
    "public, max-age=0, s-maxage=60, must-revalidate, stale-if-error=0";
const SIZES: [u32; 3] = [360, 720, 1200];

pub const MAX: usize = 4 * 1024 * 1024;
const INVALID: Error =
    Error::Bad("Provide a JPEG, PNG or WebP photo within the size and resolution limits");

// Re-encode the display copy without GPS or other private metadata.
fn preview(input: &[u8]) -> Result<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .map_err(|_| INVALID)?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| INVALID)?;
    if decoder.total_bytes() > 200 * 1024 * 1024 {
        return Err(INVALID);
    }
    let orientation = decoder.orientation().map_err(|_| INVALID)?;
    let mut image = image::DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?;
    image.apply_orientation(orientation);
    if image.width() > 1920 || image.height() > 1920 {
        image = image.thumbnail(1920, 1920);
    }
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90)
        .encode_image(&image.into_rgb8())
        .map_err(|_| INVALID)?;
    Ok(out)
}

// Only decode a bounded, metadata-free JPEG previously created by preview().
pub fn thumbnail(jpeg: Vec<u8>, max_edge: u32) -> Result<Vec<u8>> {
    let reader = ImageReader::with_format(Cursor::new(&jpeg), image::ImageFormat::Jpeg);
    let (width, height) = reader.into_dimensions().map_err(|_| Error::Internal)?;
    if width.max(height) <= max_edge {
        return Ok(jpeg);
    }
    let image = image::load_from_memory_with_format(&jpeg, image::ImageFormat::Jpeg)
        .map_err(|_| Error::Internal)?
        .thumbnail(max_edge, max_edge);
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 84)
        .encode_image(&image)
        .map_err(|_| Error::Internal)?;
    Ok(out)
}

impl App {
    pub(crate) async fn store_encoded_photo(&self, data: String) -> Result<String> {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| Error::Bad("Invalid image"))?;
        self.store_photo(bytes).await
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
        if bytes.len() > MAX {
            return Err(INVALID);
        }
        let jpeg = preview(&bytes)?;
        let photo_id = Uuid::new_v4().to_string();
        let mut files = Vec::new();
        for edge in SIZES {
            files.push((
                format!("{edge}.jpg"),
                thumbnail(jpeg.clone(), edge)?,
                "image/jpeg",
            ));
        }
        files.push(("original".to_owned(), bytes, "application/octet-stream"));
        files.push(("preview.jpg".to_owned(), jpeg, "image/jpeg"));
        for (suffix, data, mime) in files {
            self.write_asset(&photo_id, &suffix, data, mime).await?;
        }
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

// Use the same metadata-free JPEG input as new uploads. Never read originals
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
        let mut preview = None;
        for edge in SIZES {
            let target = format!("{photo}/{edge}.jpg");
            if keys.contains(&target) {
                continue;
            }
            if preview.is_none() {
                preview = Some(
                    s3.get_object()
                        .bucket(bucket)
                        .key(key)
                        .send()
                        .await?
                        .body
                        .collect()
                        .await?
                        .into_bytes(),
                );
            }
            let bytes = thumbnail(preview.as_ref().unwrap().to_vec(), edge)
                .map_err(|_| anyhow::anyhow!("Invalid preview"))?;
            s3.put_object()
                .bucket(bucket)
                .key(target)
                .if_none_match("*")
                .content_type("image/jpeg")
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
    fn rejects_invalid_images() {
        assert!(preview(b"bad image").is_err());
    }
}
