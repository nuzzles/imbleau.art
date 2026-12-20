use aurora_dsql_sqlx_connector::DsqlConnectOptionsBuilder;
use sqlx::postgres::{PgConnectOptions, PgSslMode};
use sqlx::{Connection, PgConnection};

pub enum Database {
    Local(String),
    Dsql(String),
}

impl Database {
    // Open on demand so a frozen Lambda never reuses an expired IAM token.
    pub async fn connect(&self) -> anyhow::Result<PgConnection> {
        match self {
            Self::Local(url) => Ok(PgConnection::connect(url).await?),
            Self::Dsql(endpoint) => {
                let options = DsqlConnectOptionsBuilder::default()
                    .pg_connect_options(
                        PgConnectOptions::new()
                            .host(endpoint)
                            .username("gallery_app")
                            .database("postgres")
                            .ssl_mode(PgSslMode::VerifyFull),
                    )
                    .build()?;
                Ok(aurora_dsql_sqlx_connector::connection::connect_with(&options).await?)
            }
        }
    }
}
