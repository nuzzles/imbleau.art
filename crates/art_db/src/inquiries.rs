use crate::Database;

const DAILY_LIMIT: i64 = 25;

impl Database {
    // Reserve before SES. A failed or ambiguous delivery still consumes a slot.
    // A conflicting DSQL write fails closed and never retries the email.
    pub async fn reserve_inquiry(&self, day: &str) -> anyhow::Result<bool> {
        let mut db = self.connect().await?;
        if sqlx::query_file!("sql/inquiries/first.sql", day)
            .execute(&mut db)
            .await?
            .rows_affected()
            == 1
        {
            return Ok(true);
        }
        Ok(
            sqlx::query_file!("sql/inquiries/next.sql", day, DAILY_LIMIT)
                .execute(&mut db)
                .await?
                .rows_affected()
                == 1,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires a disposable PostgreSQL database"]
    async fn concurrent_inquiries_share_one_daily_limit() -> anyhow::Result<()> {
        let url = std::env::var("DATABASE_URL")?;
        let day = format!("test-{:?}", std::time::SystemTime::now());
        let mut tasks = tokio::task::JoinSet::new();
        for _ in 0..DAILY_LIMIT + 3 {
            let db = Database::Local(url.clone());
            let day = day.clone();
            tasks.spawn(async move { db.reserve_inquiry(&day).await });
        }
        let mut accepted = 0;
        while let Some(result) = tasks.join_next().await {
            accepted += i64::from(result??);
        }
        assert_eq!(accepted, DAILY_LIMIT);
        let db = Database::Local(url);
        assert!(!db.reserve_inquiry(&day).await?);
        assert!(db.reserve_inquiry(&format!("{day}-tomorrow")).await?);
        Ok(())
    }
}
