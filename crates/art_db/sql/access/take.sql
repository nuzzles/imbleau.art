DELETE FROM draft_access WHERE digest = $1 AND expires_at > $2;
