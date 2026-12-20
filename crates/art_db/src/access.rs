use crate::Database;

impl Database {
    pub async fn save_access(&self, digest: &str, now: i64, lifetime: i64) -> anyhow::Result<()> {
        let mut db = self.connect().await?;
        let expired = sqlx::query_file_scalar!("sql/access/expired.sql", now)
            .fetch_all(&mut db)
            .await?;
        for old in expired {
            sqlx::query_file!("sql/access/take.sql", old, 0_i64)
                .execute(&mut db)
                .await?;
        }
        sqlx::query_file!("sql/access/save.sql", digest, now + lifetime)
            .execute(&mut db)
            .await?;
        Ok(())
    }

    pub async fn take_access(&self, digest: &str, now: i64) -> anyhow::Result<bool> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file!("sql/access/take.sql", digest, now)
            .execute(&mut db)
            .await?
            .rows_affected()
            == 1)
    }

    pub async fn check_access(&self, digest: &str, now: i64) -> anyhow::Result<bool> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file_scalar!("sql/access/check.sql", digest)
            .fetch_optional(&mut db)
            .await?
            .is_some_and(|expiry| expiry > now))
    }
}
