-- Lets the app reach the wellthy schema through the Supabase API. Run once, after schema.sql.
-- Same effect as adding "wellthy" under Project Settings -> Data API -> Exposed schemas. While this line is set it wins over
-- the dashboard, so keep the two lists the same. To undo: alter role authenticator reset pgrst.db_schemas; then the notify line.
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, wellthy';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
