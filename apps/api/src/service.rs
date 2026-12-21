#[cfg(all(feature = "local", not(feature = "aws_lambda")))]
use std::path::PathBuf;

#[cfg(feature = "aws_lambda")]
use crate::Cloud;
use crate::{App, db};
#[cfg(any(feature = "local", feature = "aws_lambda"))]
use anyhow::Context;
#[cfg(any(feature = "local", feature = "aws_lambda"))]
use axum::Router;
use std::env;
use tracing::info;

fn artist_email() -> Option<String> {
    env::var("GALLERY_ARTIST_EMAIL")
        .ok()
        .map(|email| email.trim().to_ascii_lowercase())
        .filter(|email| !email.is_empty())
}

#[cfg(feature = "aws_lambda")]
pub async fn configure_lambda() -> anyhow::Result<App> {
    let sdk = aws_config::load_defaults(aws_config::BehaviorVersion::latest()).await;
    let key = aws_sdk_secretsmanager::Client::new(&sdk)
        .get_secret_value()
        .secret_id(env::var("GALLERY_SECRET_ARN")?)
        .send()
        .await?
        .secret_string
        .ok_or_else(|| anyhow::anyhow!("Gallery secret missing"))?;
    Ok(App {
        key,
        origin: env::var("API_ORIGIN")?,
        artist_email: artist_email(),
        db: db::Database::Dsql(env::var("DSQL_ENDPOINT")?),
        aws: Some(Cloud {
            ses: aws_sdk_sesv2::Client::new(&sdk),
            s3: aws_sdk_s3::Client::new(&sdk),
            bucket: env::var("PHOTO_BUCKET")?,
            sender: env::var("SENDER")?,
            inquiry_to: env::var("GALLERY_INQUIRY_TO")?,
        }),
    })
}

#[cfg(all(feature = "local", not(feature = "aws_lambda")))]
fn local_settings() -> anyhow::Result<(String, u16, bool)> {
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_owned());
    let port = env::var("PORT")
        .unwrap_or_else(|_| "9000".to_owned())
        .parse::<u16>()
        .context("Invalid PORT")?;
    let https =
        env::var("HTTPS").is_ok_and(|value| value == "1" || value.eq_ignore_ascii_case("true"));
    Ok((host, port, https))
}

#[cfg(all(feature = "local", not(feature = "aws_lambda")))]
pub async fn configure_dev() -> anyhow::Result<App> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".env");
    if path.try_exists()? {
        dotenvy::from_path(path).map_err(|_| anyhow::anyhow!("Could not load apps/api/.env"))?;
    }
    let (host, port, https) = local_settings()?;
    let scheme = if https { "https" } else { "http" };
    Ok(App {
        db: db::Database::Local(env::var("DATABASE_URL")?),
        key: env::var("SERVICE_API_KEY")?,
        origin: format!("{scheme}://{host}:{port}"),
        aws: None,
        artist_email: artist_email(),
    })
}

#[cfg(all(feature = "local", not(feature = "aws_lambda")))]
pub async fn serve_dev(router: Router) -> anyhow::Result<()> {
    let (host, port, https) = local_settings()?;
    let listener = tokio::net::TcpListener::bind((host.as_str(), port)).await?;
    let addr = listener.local_addr()?;
    async fn shutdown_signal() {
        tokio::signal::ctrl_c()
            .await
            .expect("Failed to listen for Ctrl+C");
    }

    if https {
        fn tls_path(name: &str) -> anyhow::Result<PathBuf> {
            let value =
                std::env::var(name).with_context(|| format!("Set {name} when HTTPS is enabled"))?;
            Ok(match value.strip_prefix("~/") {
                Some(relative) => PathBuf::from(std::env::var("HOME")?).join(relative),
                None => PathBuf::from(value),
            })
        }

        rustls::crypto::aws_lc_rs::default_provider()
            .install_default()
            .map_err(|_| anyhow::anyhow!("Failed to install TLS crypto provider"))?;
        let config = axum_server::tls_rustls::RustlsConfig::from_pem_file(
            tls_path("TLS_CERT_PATH")?,
            tls_path("TLS_KEY_PATH")?,
        )
        .await
        .context("Failed to load TLS certificate and private key")?;
        let handle = axum_server::Handle::new();
        let shutdown_handle = handle.clone();
        tokio::spawn(async move {
            shutdown_signal().await;
            shutdown_handle.graceful_shutdown(Some(std::time::Duration::from_secs(10)));
        });
        info!("Serving API: https://{addr}");
        axum_server::from_tcp_rustls(listener.into_std()?, config)?
            .handle(handle)
            .serve(router.into_make_service())
            .await?;
    } else {
        info!("Serving API: http://{addr}");
        axum::serve(listener, router)
            .with_graceful_shutdown(shutdown_signal())
            .await?;
    }
    Ok(())
}

#[cfg(feature = "aws_lambda")]
pub async fn serve_lambda(router: Router) -> anyhow::Result<()> {
    info!("Starting Lambda API");
    // HTTP API v2 uses the $default stage and buffered proxy responses.
    lambda_http::run(router)
        .await
        .map_err(anyhow::Error::from_boxed)
        .context("Lambda runtime failed")
}
