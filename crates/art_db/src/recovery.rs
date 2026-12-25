const GLOBAL_COOLDOWN: i64 = 30;
const SETUP_ADDRESS_COOLDOWN: i64 = 900;

pub async fn claim(
    db: &mut sqlx::PgConnection,
    setup_mailbox: Option<&str>,
    now: i64,
) -> anyhow::Result<bool> {
    use sqlx::Connection;
    let mut tx = db.begin().await?;
    let global = ("global", GLOBAL_COOLDOWN);
    let mailbox = setup_mailbox.map(|email| (email, SETUP_ADDRESS_COOLDOWN));
    for (name, seconds) in std::iter::once(global).chain(mailbox) {
        let updated = sqlx::query_file!("sql/recovery/claim.sql", name, now + seconds, now)
            .execute(&mut *tx)
            .await?;
        if updated.rows_affected() == 0 {
            let inserted = sqlx::query_file!("sql/recovery/insert.sql", name, now + seconds)
                .execute(&mut *tx)
                .await?;
            if inserted.rows_affected() == 0 {
                return Ok(false);
            }
        }
    }
    tx.commit().await?;
    Ok(true)
}

// Keep the shared limit, and never shorten a newer reservation.
pub async fn release_rejected_setup(
    db: &mut sqlx::PgConnection,
    email: &str,
    now: i64,
) -> sqlx::Result<()> {
    sqlx::query_file!(
        "sql/recovery/release_rejected.sql",
        now,
        email,
        now + SETUP_ADDRESS_COOLDOWN
    )
    .execute(db)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    #[tokio::test]
    #[ignore = "requires a disposable PostgreSQL database"]
    async fn recovery_cooldowns() -> anyhow::Result<()> {
        let mut db = crate::Database::Local(env::var("DATABASE_URL")?)
            .connect()
            .await?;
        sqlx::raw_sql(include_str!("../tests/sql/recovery.sql"))
            .execute(&mut db)
            .await?;
        assert!(claim(&mut db, Some("one"), 100).await?);
        assert!(!claim(&mut db, Some("two"), 129).await?);
        assert!(!claim(&mut db, Some("one"), 130).await?);
        assert!(claim(&mut db, None, 130).await?);
        assert!(!claim(&mut db, None, 159).await?);
        assert!(claim(&mut db, None, 160).await?);
        assert!(!claim(&mut db, Some("two"), 189).await?);
        assert!(claim(&mut db, Some("two"), 190).await?);
        assert!(!claim(&mut db, Some("one"), 999).await?);
        assert!(claim(&mut db, Some("one"), 1000).await?);
        release_rejected_setup(&mut db, "one", 1000).await?;
        assert!(!claim(&mut db, Some("one"), 1029).await?);
        assert!(claim(&mut db, Some("one"), 1030).await?);
        release_rejected_setup(&mut db, "one", 1000).await?;
        assert!(!claim(&mut db, Some("one"), 1060).await?);
        Ok(())
    }
}
