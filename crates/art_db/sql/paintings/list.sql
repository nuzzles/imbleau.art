SELECT artwork FROM paintings WHERE id > $1 ORDER BY id LIMIT 50;
