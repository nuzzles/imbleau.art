-- no-transaction
CREATE TABLE IF NOT EXISTS recovery (
    mailbox TEXT PRIMARY KEY,
    next_send BIGINT NOT NULL
);
