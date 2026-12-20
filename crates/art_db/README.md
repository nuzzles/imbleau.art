# Gallery database

Aurora DSQL persistence through SQLx. The [API](../../apps/api/README.md) connects
with IAM using `gallery_app`. The migration role administers the schema.
Run commands from the repository root.

## SQL queries and migrations

Keep queries in [sql/](sql/). Call them with `query_file!`, `query_file_as!` or
`query_file_scalar!`. Cargo defaults to offline builds using the committed
`.sqlx/` metadata. Install the deployment CLI and use a disposable local
PostgreSQL database whose user can create roles.

```sh
cargo install sqlx-cli --version 0.9.0 --locked --no-default-features --features postgres,rustls
export DATABASE_URL=postgresql://localhost/art_test
scripts/migrate-postgres.sh
SQLX_OFFLINE=false cargo sqlx prepare --workspace -- --all-targets --locked
SQLX_OFFLINE=false cargo sqlx prepare --check --workspace -- --all-targets --locked
```

Use [the migration guide](../../docs/database-migrations.md) to rehearse schema
changes on DSQL and download the generated artifact. Prepare metadata on
PostgreSQL. Commit queries, Rust, migrations and metadata together.

## Connecting with DBeaver

1. **Configure AWS credentials.** Reuse your `imbleau` AWS CLI profile. Verify the profile with
   `aws sts get-caller-identity --profile imbleau`. Use a trusted profile with
   short-lived credentials where available.

    For database administration, use the environment's `imbleau-art-migrations-<env>`
    role. Copy its ARN from **IAM → Roles**, or the `migration_role_arn` Terraform
    output, and add this to `~/.aws/config`.

    ```ini
    [profile imbleau-db-dev]
    role_arn = <migration_role_arn>
    source_profile = imbleau
    region = us-east-1
    ```

    Verify with `aws sts get-caller-identity --profile imbleau-db-dev`. The source
    identity needs `sts:AssumeRole` permission and must be trusted by that role.
    Ask an administrator to grant access if denied. This role already has
    `dsql:DbConnectAdmin` for its environment's cluster.

2. **Install the DBeaver Community plugin.** Open **Help → Install New Software →
   Add**, name it `Aurora DSQL Plugin`, and use
   `https://awslabs.github.io/aurora-dsql-dbeaver-plugin/update-site/`.
   Select **Aurora DSQL Connector for JDBC**, complete installation, and restart.

3. **Create the connection.** In AWS, open **Aurora DSQL → Clusters** in
   `us-east-1`, select the intended environment's cluster, and copy its endpoint
   (also available as Terraform's `dsql_endpoint` output). In DBeaver, choose
   **New Database Connection → Aurora DSQL → Connect by: Host**.

    | Field       | Value                                |
    | ----------- | ------------------------------------ |
    | Endpoint    | Cluster endpoint, without `https://` |
    | Username    | `admin`                              |
    | AWS Profile | `imbleau-db-dev`                     |
    | AWS Region  | `us-east-1`                          |

    The database is `postgres`. Click **Test Connection**, then **Finish**. The
    plugin creates and refreshes IAM database tokens. No database password is needed.
    Use the matching role/profile/endpoint when connecting to staging or production.

See [AWS's DBeaver guide](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/accessing-dbeaver.html)
for driver details.
