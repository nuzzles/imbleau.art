INSERT INTO inquiry_quota (utc_day, attempts) VALUES ($1, 1) ON CONFLICT DO NOTHING;
