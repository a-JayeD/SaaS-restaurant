# Backup & restore runbook

The complete, tested procedure now lives in **[docs/BACKUP_AND_RECOVERY.md](../docs/BACKUP_AND_RECOVERY.md)**
(beginner version: docs/HOSTING_GUIDE_FULL_BN_EN.txt, chapter 13).

Correction (Prompt 3): an earlier version of this file restored with `pg_restore --disable-triggers`. That needs a
superuser, which the Supabase `postgres` role is not, so it would fail on a hosted project. The documented procedure
uses `SET session_replication_role = replica` inside one transaction instead; its logic is covered by
`tests/db/90_backup_restore.test.ts`.

## Restore drill log

| Date | Backup file | Duration | Result |
|---|---|---|---|
| _not yet performed_ | | | |
