use crate::Database;

pub struct Profile {
    pub id: i64,
    pub revision: i64,
    pub published: String,
    pub draft: Option<String>,
}

impl Database {
    pub async fn profile(&self) -> anyhow::Result<Profile> {
        self.artist_page(1).await
    }

    pub async fn artist_page(&self, id: i64) -> anyhow::Result<Profile> {
        let mut db = self.connect().await?;
        Ok(sqlx::query_file_as!(Profile, "sql/profile/get.sql", id)
            .fetch_one(&mut db)
            .await?)
    }

    pub async fn save_profile(&self, profile: &Profile) -> anyhow::Result<bool> {
        let mut db = self.connect().await?;
        let result = sqlx::query_file!(
            "sql/profile/save.sql",
            &profile.published,
            profile.draft.as_deref(),
            profile.revision,
            profile.id
        )
        .execute(&mut db)
        .await?;
        Ok(result.rows_affected() == 1)
    }
}
