UPDATE inquiry_quota SET attempts = attempts + 1 WHERE utc_day = $1 AND attempts < $2;
