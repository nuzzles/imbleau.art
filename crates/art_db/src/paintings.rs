use crate::Database;

impl Database {
    pub async fn list_paintings(&self, after: &str) -> anyhow::Result<Vec<String>> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file_scalar!("sql/paintings/list.sql", after)
            .fetch_all(&mut db)
            .await?)
    }

    pub async fn get_painting(&self, id: &str) -> anyhow::Result<Option<String>> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file_scalar!("sql/paintings/get.sql", id)
            .fetch_optional(&mut db)
            .await?)
    }

    pub async fn insert_painting(&self, id: &str, artwork: &str) -> anyhow::Result<()> {
        let mut db = self.connect().await?;
        sqlx::query_file!("sql/paintings/create.sql", id, artwork)
            .execute(&mut db)
            .await?;
        Ok(())
    }

    pub async fn update_painting(
        &self,
        id: &str,
        revision: i64,
        artwork: &str,
    ) -> anyhow::Result<bool> {
        let mut db = self.connect().await?;
        let result = sqlx::query_file!(
            "sql/paintings/update.sql",
            revision,
            artwork,
            id,
            revision - 1
        )
        .execute(&mut db)
        .await?;
        Ok(result.rows_affected() == 1)
    }
}
