SELECT digest FROM draft_access WHERE expires_at <= $1 LIMIT 10;
