CREATE TABLE IF NOT EXISTS paintings (
    id TEXT PRIMARY KEY,
    revision BIGINT NOT NULL,
    artwork TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recovery (
    mailbox TEXT PRIMARY KEY,
    next_send BIGINT NOT NULL
);
