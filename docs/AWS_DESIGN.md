# How this would run on AWS

This repo runs locally: Python and pandas clean three CSV files, and SQLite holds the star
schema. This note is a design, not a deployment. It shows how each piece maps to AWS
services if the same pipeline had to run every day on real data, including student data
under FERPA and New York Education Law §2-d.

## The pipeline, piece by piece

| Here | On AWS | Why |
|---|---|---|
| `data/raw/*.csv` | S3 **raw** zone, partitioned by `load_date=` | Raw files are kept exactly as received, so any run can be replayed |
| Profiling and cleaning (`solution/src/profiling`, `cleaning`) | AWS Glue job (PySpark), or Lambda while files stay small | Same steps, same defect codes; output written as Parquet |
| `output/quarantine/*.csv` with reason codes | S3 **quarantine** prefix, one folder per defect code | Rejected rows are kept with the reason, not deleted |
| `transactions__lineage.csv` | Parquet lineage table in the Glue Data Catalog | Every source row still has a recorded outcome |
| `schema.sql` star schema in SQLite | Iceberg tables in the Glue Data Catalog, queried with Athena (or Redshift at larger scale) | Iceberg supports `MERGE`, so reruns don't double-count |
| `UNIQUE(transaction_id)`, CHECKs and foreign keys | Glue Data Quality rules run before data is published | Athena and Iceberg don't enforce constraints, so the checks move into the pipeline |
| `AS_OF_DATE` | A run parameter, passed by the orchestrator | Each run is a point-in-time snapshot that can be reproduced |
| `scripts/verify_submission.py` | A final Step Functions state that blocks publishing if a check fails | Same idea: nothing reaches a dashboard until the numbers reconcile |
| Dashboard on Vercel | QuickSight, or the same app reading from Athena | |

## Orchestration and reruns

One Step Functions state machine per load, started by an EventBridge schedule or an S3
upload event:

1. Validate file arrival and schema (row counts, expected columns).
2. Clean and write Parquet to the staging zone.
3. Run the data-quality ruleset. On failure, stop and alert; nothing is published.
4. `MERGE` into the Iceberg fact and dimension tables, keyed on `transaction_id` and the
   natural keys, so running the same load twice leaves the same result.
5. Re-run the reconciliation (net revenue to the cent) and publish metrics.

Terraform or CloudFormation defines the buckets, roles, Glue jobs and state machine, and a
CodePipeline or GitHub Actions workflow runs the tests before deploying changes.

## The 17 checks as Glue Data Quality rules

Most of the defect checks translate directly. For example:

```
Rules = [
    IsUnique "transaction_id",
    IsComplete "store_key",
    ColumnValues "is_return" in [0, 1],
    CustomSql "select count(*) from primary where abs(discount_amount - (extended_amount - net_amount)) > 0.01" = 0,
    CustomSql "select count(*) from primary where quantity = 0" = 0,
    RowCount > 0
]
```

Referential integrity (every `store_key` exists in `dim_store`) uses Glue's
`ReferentialIntegrity` rule against the dimension table. The seeded counts this repo checks
against (for example, exactly 15 duplicate transactions) only make sense for the challenge
data; on live data they become thresholds and anomaly rules (for example, a row count
within the range of recent loads).

## Protecting student data (Ed Law §2-d)

- **Encryption** in motion and at rest: TLS everywhere, S3 and Glue encrypted with KMS keys.
- **Access limited to legitimate educational interest:** Lake Formation grants by role,
  with row and column filters, so a district user sees only their district and analysts
  don't see direct identifiers they don't need.
- **Audit:** CloudTrail and Lake Formation access logs.
- **Retention and destruction:** S3 lifecycle rules and Iceberg snapshot expiry, so data is
  deleted when the contract says it must be.

## Where the challenge's decisions carry over

These are analogies, not claims about how SchoolTool works:

- **A `GUEST` customer** is like a student record with no ID. It is kept and flagged, not
  dropped or guessed.
- **Quarantine files with reason codes** are like state-reporting edit checks: each rejected
  record says why, so someone can fix the source.
- **`AS_OF_DATE`** is like a reporting snapshot date (for example, BEDS Day): the same
  question asked of the same snapshot gives the same answer.
- **The P005 price conflict** (two prices, no effective date) is the case for type 2 slowly
  changing dimensions: with effective dates, history like enrollment changes can be kept
  instead of choosing one value.
