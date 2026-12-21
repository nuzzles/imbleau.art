use crate::Database;

impl Database {
    pub async fn daily_art(&self, day: &str) -> anyhow::Result<Option<String>> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file_scalar!("sql/daily_art/get.sql", day)
            .fetch_optional(&mut db)
            .await?)
    }

    /// First writer wins. PostgreSQL reports a duplicate key and DSQL may
    /// report an optimistic write conflict when two requests race at midnight.
    pub async fn assign_daily_art(&self, day: &str, id: &str) -> anyhow::Result<String> {
        let mut db = self.connect().await?;
        match sqlx::query_file!("sql/daily_art/insert.sql", day, id)
            .execute(&mut db)
            .await
        {
            Ok(_) => Ok(id.to_owned()),
            Err(sqlx::Error::Database(e))
                if matches!(e.code().as_deref(), Some("23505" | "40001" | "OC000")) =>
            {
                Ok(sqlx::query_file_scalar!("sql/daily_art/get.sql", day)
                    .fetch_one(&mut db)
                    .await?)
            }
            Err(e) => Err(e.into()),
        }
    }
}
