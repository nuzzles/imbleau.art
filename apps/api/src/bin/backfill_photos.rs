#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let bucket = std::env::var("PHOTO_BUCKET")?;
    anyhow::ensure!(bucket.starts_with("imbleau-art-") && bucket.ends_with("-photos"));
    println!(
        "Created {} missing variants",
        art_api::backfill(&bucket).await?
    );
    Ok(())
}
