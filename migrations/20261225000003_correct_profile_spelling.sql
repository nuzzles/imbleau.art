UPDATE artist_profile
SET published = replace(published, 'RoseLynn', 'Roselynn'),
    draft = replace(draft, 'RoseLynn', 'Roselynn'),
    revision = revision + 1
WHERE id = 1 AND (published LIKE '%RoseLynn%' OR draft LIKE '%RoseLynn%');
