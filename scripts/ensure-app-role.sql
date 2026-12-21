-- Adopt the existing dev role. Neither PostgreSQL nor DSQL supports CREATE ROLE IF NOT EXISTS.
SELECT 'CREATE ROLE gallery_app WITH LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gallery_app')
\gexec
