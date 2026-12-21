-- no-transaction
CREATE TABLE draft_access (
    digest TEXT PRIMARY KEY,
    expires_at BIGINT NOT NULL
);
