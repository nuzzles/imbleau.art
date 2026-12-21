-- no-transaction
CREATE TABLE inquiry_quota (
    utc_day TEXT PRIMARY KEY,
    attempts BIGINT NOT NULL
);
