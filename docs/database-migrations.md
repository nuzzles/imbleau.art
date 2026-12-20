# Database migrations

The gallery uses Aurora DSQL, SQLx 0.9.0 and ordered SQL files in
[`migrations/`](../migrations/). DSQL implements a PostgreSQL subset.
Rehearse each schema change on the **dedicated DSQL test cluster** before merging.
Run commands from the repository root. See the [database setup guide](../crates/art_db/README.md)
for CLI installation, local query preparation and DBeaver.

## Writing migrations

- Add a new timestamped file for each change. SQLx records versions and checksums.
  Never edit an applied migration. Coordinate versions across open PRs and check their
  order again before merging.
- Put `-- no-transaction` on the first line of each DDL migration. DSQL allows
  **one DDL statement per transaction** and forbids mixing DDL and DML in a
  transaction. Give each `CREATE`, `ALTER`, `DROP`, `GRANT` and `REVOKE` its own
  file. Separate backfills and data copies. The marker removes SQLx's outer
  transaction. DSQL transaction limits still apply to individual statements.
- Use `NOT NULL` for required fields such as a painting's revision. Check
  [DSQL's ALTER TABLE support](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html)
  before writing a change. Adding a column, setting a default and backfilling
  may need separate steps. A default affects only future writes. DSQL lacks
  `ALTER COLUMN SET NOT NULL`. A `CHECK (column IS NOT NULL) NOT VALID` can
  constrain future writes while the column remains nullable in
  `information_schema.columns`. Rebuild the table if the final definition
  requires `NOT NULL`.
- Preserve every column, default, primary key, unique and check constraint,
  grant and secondary index during rebuilds. DSQL builds secondary indexes
  with `CREATE INDEX ASYNC`. Allow time for each build before relying on it.
- Use bounded `DELETE` statements. See [AWS's guidance on TRUNCATE](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-postgresql-compatibility-migration-guide.html).

For a rebuild, create and grant the replacement, copy data, stop writes to the
old name, rename the old table and reconcile the final changes. Rename the
replacement into place. Verify row counts, keys, revisions, photo references
and permissions before retiring the old table. Revoke its grants, drop it after
verification and restore secondary indexes. Plan for the interruption during
renames. The old Lambda can still serve requests while migrations run. Prefer
backward-compatible changes across releases and arrange a maintenance window
for an incompatible cutover.

## Transaction and concurrency limits

Check [current DSQL quotas](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/CHAP_quotas.html)
and measure the target environment before copying data.

| Limit                                 | Migration consequence                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 3,000 mutated rows per transaction    | Count inserts, updates and deletes together. Deleting and reinserting 1,500 rows can consume the entire budget. |
| 10 MiB modified per write transaction | Large records can reach the byte limit first.                                                                   |
| Five minutes per transaction          | Bound each batch even if the client timeout is longer.                                                          |

Use a resumable, batched backfill for large tables. A single `INSERT ... SELECT`
can exceed these limits even with `-- no-transaction`. Local PostgreSQL and
offline compilation cannot validate the DSQL copy.

DSQL uses optimistic concurrency control. A conflicting data write returns
`40001`/`OC000`. A schema or grant change can leave another session with a
stale catalog and return `40001`/`OC001`. Make migration steps restartable and
retry only idempotent transactions. Keep email delivery outside the retry loop.
See [AWS concurrency guidance](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-concurrency-control.html)
and [DDL behavior](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-ddl.html).

## Down migrations and recovery

Pair `VERSION_name.up.sql` with `VERSION_name.down.sql` when reversal is safe.
Apply the same one-statement and `-- no-transaction` rules to down files.
If reversal could lose new writes or restore an invalid schema, explain the
omission in the PR and recover with a forward migration. The initial gallery
migrations adopt existing tables and grants. Reversing them could destroy
pre-existing art or remove the running API's access.

Each DDL step commits separately. After failure, inspect the live schema and
`_sqlx_migrations` before retrying. Reconcile any partially applied step,
correct the cause and add a new migration as needed. Never blindly replay DDL
or change an applied checksum. Rehearse recovery on the test cluster.

## Preparing and deploying

### Test database development workflow

The independent [test stack](../terraform/test-infra/) has its own DSQL cluster,
migration role and state key. Only run the [manual workflow](../.github/workflows/deploy-test-infra.yml)
from a trusted branch. Coordinate with other contributors using the shared test cluster.

```sh
gh workflow run deploy-test-infra.yml --ref "$(git branch --show-current)" -f migrate=true
```

The job applies Terraform, runs migrations on DSQL and replays them in a
disposable PostgreSQL container, substituting `CREATE INDEX` for
`CREATE INDEX ASYNC` in temporary copies. SQLx 0.9's PostgreSQL inspection
queries are unsupported on DSQL. PostgreSQL supplies the query metadata.
The workflow summary lists the endpoint and role. The `sqlx-metadata` artifact
expires after three days. With both inputs false the job provisions the stack
and uploads existing metadata without regenerating it.

Only use `reset_database=true` when everyone using the test database agrees to
discard **all test data**. This option replaces the test cluster and its dependent
IAM policy, changes the endpoint and runs migration and preparation. The test
role and state bucket remain in place.

Set `RUN_ID` to the successful migration run. Save local changes first, then
review the full metadata diff, including new and removed queries.

```sh
metadata=$(mktemp -d)
gh run download "$RUN_ID" --name sqlx-metadata --dir "$metadata"
test -n "$(find "$metadata" -name 'query-*.json' -print -quit)" && rsync -a --delete "$metadata/" .sqlx/
git status --short .sqlx
git diff -- .sqlx
```

Commit the SQL, Rust, migrations and generated metadata together.

### Application environments

[Deployment](../.github/workflows/deploy.yml) assumes the environment's
migration role with `dsql:DbConnectAdmin` and creates a 15-minute IAM token.
[Role setup](../scripts/ensure-app-role.sql) creates `gallery_app` only when
missing so existing installations keep their role. [The migration script](../scripts/migrate-dsql.sh)
runs `sqlx migrate run` and [maps the API IAM role](../scripts/grant-app-roles.sql)
to `gallery_app`. The Lambda uses `dsql:DbConnect` with limited table grants.
Never log or commit a signed database URL.

CI builds offline and independently checks metadata on PostgreSQL. The test
workflow rehearses migrations on DSQL. Application deployment runs migrations
before activating the candidate Lambda version. Promotions repeat the sequence
with the target environment's database.
