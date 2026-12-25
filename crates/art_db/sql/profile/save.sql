UPDATE artist_profile
SET revision = revision + 1, published = $1, draft = $2
WHERE id = $4 AND revision = $3;
