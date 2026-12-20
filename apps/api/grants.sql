-- DSQL runs DDL one statement at a time. IAM mapping is separate from dsql:DbConnect.
SELECT 'CREATE ROLE gallery_app WITH LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gallery_app')
\gexec
GRANT SELECT, INSERT, UPDATE ON paintings, recovery TO gallery_app;
AWS IAM GRANT gallery_app TO :'api_role_arn';
