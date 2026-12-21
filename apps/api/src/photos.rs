use crate::{
    App, Error, Result,
    gallery::{Painting, Selection, Visibility},
};
use image::{ImageDecoder, ImageReader};
use std::io::Cursor;
use uuid::Uuid;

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
        let key = format!("{photo}/preview.jpg");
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
        self.save(p).await
    }

    pub(crate) async fn store_photo(&self, bytes: Vec<u8>) -> Result<String> {
        if bytes.len() > MAX {
            return Err(INVALID);
        }
        let jpeg = preview(&bytes)?;
        let photo_id = Uuid::new_v4().to_string();
        for (suffix, data, mime) in [
            ("original", bytes, "application/octet-stream"),
            ("preview.jpg", jpeg, "image/jpeg"),
        ] {
            let key = format!("{photo_id}/{suffix}");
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
                tokio::fs::create_dir_all(format!("target/photos/{photo_id}"))
                    .await
                    .map_err(|_| Error::Internal)?;
                tokio::fs::write(format!("target/photos/{key}"), data)
                    .await
                    .map_err(|_| Error::Internal)?;
            }
        }
        Ok(photo_id)
    }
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
