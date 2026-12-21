-- no-transaction
CREATE TABLE IF NOT EXISTS paintings (
    id TEXT PRIMARY KEY,
    revision BIGINT NOT NULL,
    artwork TEXT NOT NULL
);
