-- no-transaction
CREATE TABLE artist_profile (
    id BIGINT PRIMARY KEY,
    revision BIGINT NOT NULL,
    published TEXT NOT NULL,
    draft TEXT
);
