#[tokio::main]
async fn main() -> anyhow::Result<()> {
    #[cfg(all(feature = "local", not(feature = "aws_lambda")))]
    {
        art_api::logging::init_dev_logging();
        let app = art_api::service::configure_dev().await?;
        art_api::service::serve_dev(art_api::router(app)?).await
    }

    #[cfg(not(any(feature = "local", feature = "aws_lambda")))]
    {
        anyhow::bail!("Enable the local or aws_lambda feature to run the API")
    }

    #[cfg(feature = "aws_lambda")]
    {
        art_api::logging::init_lambda_logging();
        let app = art_api::service::configure_lambda().await?;
        art_api::service::serve_lambda(art_api::router(app)?).await
    }
}
