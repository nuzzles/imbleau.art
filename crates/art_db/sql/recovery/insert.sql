INSERT INTO recovery (mailbox,next_send) VALUES ($1,$2) ON CONFLICT DO NOTHING;
