---
name: risky-migrations
description: Find database migrations and schemas that can lock busy tables or overflow, such as Postgres CREATE INDEX without CONCURRENTLY, foreign keys without NOT VALID, column type changes, missing lock_timeout and 32-bit auto-increment IDs. Use when reviewing SQL migrations, ORM migrations (Rails, Django, Prisma, knex, Alembic, Flyway, Liquibase) or table definitions.
---

# Risky database migrations

Many `ALTER TABLE` and `CREATE INDEX` statements take locks that block reads or
writes. If a long query already holds the table, the migration waits in the
lock queue, and every new query queues behind the migration. Separately,
32-bit IDs on busy tables run out, and then every insert fails.

## Real incidents

- **GoCardless.** A migration adding foreign keys queued behind a long-running
  read; every later query queued behind it and the API was down for about 15
  seconds, though the migration itself took a few hundred milliseconds.
  [Write-up](https://gocardless.com/blog/zero-downtime-postgres-migrations-the-hard-parts/)
- **Basecamp, Nov 9, 2018.** The busiest table hit 2,147,483,647, the 32-bit
  integer limit, and Basecamp 3 was read-only for almost five hours.
  [Postmortem](https://signalvnoise.com/svn3/postmortem-on-the-read-only-outage-of-basecamp-on-november-9th-2018/)

## What to look for (Postgres)

- `CREATE INDEX` without `CONCURRENTLY` on an existing table (blocks writes).
- `ADD FOREIGN KEY` / `REFERENCES` or `ADD CHECK` without `NOT VALID`.
- `ALTER COLUMN ... TYPE` (usually a full rewrite under an exclusive lock).
- `SET NOT NULL` on a large table without a validated CHECK constraint first.
- `ADD COLUMN ... DEFAULT <volatile expression>` (rewrites the table).
- Any of the above without `SET lock_timeout` at the top of the migration.
- Backfills in one giant `UPDATE` inside the migration transaction.
- ORM equivalents: Rails `add_index` without `algorithm: :concurrently`,
  `add_foreign_key` without `validate: false`; Django `AddIndex` without
  `AddIndexConcurrently`; Alembic `create_index` without
  `postgresql_concurrently=True`.

## What to look for (any database)

- `SERIAL`, `INT`, `INTEGER` or `INT AUTO_INCREMENT` primary keys on tables
  that grow with usage (events, logs, messages, notifications, audit).
- Prisma `Int @id @default(autoincrement())`, Django `AutoField`, knex
  `increments()`. (Rails has used bigint IDs by default since 5.1.)

## How to confirm

- An index or constraint on a table created in the same migration is fine.
- Check the database: MySQL and SQLite lock differently; adjust the advice.
- Small, static lookup tables do not need 64-bit IDs.

## How to fix

`SET lock_timeout = '5s'` and retry the migration; `CREATE INDEX CONCURRENTLY`
(outside a transaction); add constraints `NOT VALID`, then `VALIDATE
CONSTRAINT` in a separate step; batch backfills; use `BIGINT`/`BIGSERIAL`
IDs. Monitor `max(id)` on existing int tables and migrate before 50%.

## Report

Use rule ids `migration-lock-risk` (cite `gocardless-lock-queue`) and
`int-primary-key` (cite `basecamp-2018-11-09`).
