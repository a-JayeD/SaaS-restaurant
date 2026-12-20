# Backup and Recovery — technical reference

Beginner walkthrough: `docs/HOSTING_GUIDE_FULL_BN_EN.txt`, chapter 13. Drill log: `scripts/backup-restore.md`.

## 1. Facts that drive this design

- **Supabase Free has no automatic backups** ("Automatic backups: Not included"); Supabase recommends regular CLI
  exports kept off-site. Pro keeps daily backups for 7 days; PITR is a paid add-on.
  Sources: https://supabase.com/docs/guides/platform/billing-on-supabase · https://supabase.com/docs/guides/platform/backups
- Deleting a project permanently removes its data, including Supabase-held backups (same source).
- The schema is fully reproducible from `supabase/migrations/` (git). Backups therefore carry **data**; the schema dump is
  only a reference snapshot.
- The Supabase `postgres` role is **not a superuser**: `pg_restore --disable-triggers` (which disables system FK
  triggers) is not available. Loading uses `SET session_replication_role = replica` in one transaction instead.

Targets (SECURITY_MODEL §15): RPO 24 h / RTO 4 h on Free (nightly backup); with Pro + PITR, minutes / 1–2 h.

## 2. What is backed up

| Item | How | Contains personal data? |
|---|---|---|
| `data-public.sql` | `pg_dump --data-only --schema=public` | yes (names, phones, sales) |
| `data-auth.sql` | `pg_dump --data-only --table=auth.users --table=auth.identities` | yes (phones as identifiers, **bcrypt** password hashes) |
| `schema.sql` | `pg_dump --schema-only --schema=public --schema=app` (reference only) | no |
| Storage `menu-images` (public), `staff-avatars` (private) | dashboard download or `supabase storage cp -r … --experimental` | avatars: yes |
| Configuration | password manager: `AUTH_IDENTIFIER_DOMAIN` (**must never change**), `ALLOWED_ORIGINS`, all `VITE_*` values, project refs | — |

Not backed up on purpose: `auth.sessions` / refresh tokens (everyone signs in again after a restore), Supabase-internal
schemas, idempotency keys older than the dump (harmless).

All dumps are encrypted with [age](https://github.com/FiloSottile/age) to the operator's public key before they leave
the machine/runner. The private key is kept offline (USB + password manager).

## 3. Producing a backup

### 3.1 Nightly, automatic — `.github/workflows/backup.yml`

- Runs 02:30 Asia/Dhaka (and on demand). PostgreSQL 17 client, three files above, `tar` + `age`, sanity check that
  `data-public.sql` is not empty.
- Secrets: `BACKUP_DATABASE_URL` (Supabase **Session pooler** connection string — GitHub runners have no IPv6, the
  direct host may be IPv6-only), `BACKUP_AGE_RECIPIENT` (age public key).
- Destination: workflow artifact (30 days), plus S3-compatible storage when `BACKUP_S3_*` secrets are set
  (`daily/`, and `monthly/` on the 1st; set retention with bucket lifecycle rules). Check the storage provider's own
  free allowance before relying on it.
- Fails loudly (red run) when secrets are missing — a missing backup must never look like success.

### 3.2 Manual (operator PC)

```bash
export DB_URL='<session pooler connection string>'          # PowerShell: $env:DB_URL = '...'
d=$(date +%F); mkdir "backup-$d"
pg_dump "$DB_URL" --data-only --schema=public --no-owner --no-privileges --file="backup-$d/data-public.sql"
pg_dump "$DB_URL" --data-only --table=auth.users --table=auth.identities --no-owner --no-privileges --file="backup-$d/data-auth.sql"
pg_dump "$DB_URL" --schema-only --schema=public --schema=app --no-owner --no-privileges --file="backup-$d/schema.sql"
tar -czf "backup-$d.tar.gz" "backup-$d" && age -r age1YOURPUBLICKEY -o "backup-$d.tar.gz.age" "backup-$d.tar.gz"
rm -rf "backup-$d" "backup-$d.tar.gz"; unset DB_URL
```

`pg_dump` must be version ≥ the server (PostgreSQL 17). `pg_dump --data-only` may warn about circular foreign keys
(`order_item_adjustments` ↔ `bills`); that is expected — the restore below loads with FK triggers off.

### 3.3 Storage files

```bash
npx supabase storage cp -r ss:///menu-images ./storage-backup/menu-images --experimental
npx supabase storage cp -r ss:///staff-avatars ./storage-backup/staff-avatars --experimental
```

(requires `npx supabase login` + `link`; or download from the dashboard). Object paths start with the restaurant id, and
the database stores only paths, so files restore 1:1 into buckets of the same name.

## 4. Restoring

Into a **new** project (disaster) or the **staging** project (drill):

1. Create the project; apply migrations (`npx supabase link --project-ref <ref>` → `npx supabase db push --remote`); deploy Edge
   Functions; set secrets with the **original** `AUTH_IDENTIFIER_DOMAIN`. **Do not** run the admin bootstrap — admins
   come from the backup.
2. Decrypt and unpack: `age -d -i key.txt -o b.tar.gz backup-….tar.gz.age && tar -xzf b.tar.gz`.
3. Load data in one transaction:

```bash
psql "$NEW_DB_URL" --single-transaction --variable ON_ERROR_STOP=1 \
  --command "SET session_replication_role = replica" \
  --command "DELETE FROM public.menu_templates" \
  --command "DELETE FROM public.system_settings" \
  --file backup-YYYY-MM-DD/data-auth.sql \
  --file backup-YYYY-MM-DD/data-public.sql
```

   - `replica` disables user triggers (no-delete, immutability, audit) and FK enforcement triggers for this session only.
   - The two `DELETE`s remove rows seeded by migrations 0003/0007 so the backed-up rows can be inserted unchanged.
   - Any error rolls everything back (`ON_ERROR_STOP` + single transaction): no half-restored state.
   - `pg_dump` data files include `setval()` for identity sequences (`order_status_events`, `audit_logs`).
4. Upload storage files to the same bucket paths.
5. Point the frontend at the project (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) and redeploy.
6. Verify: `supabase/verify_deployment.sql` (all `ok`), row counts vs. the source, an owner signs in and sees history,
   a new bill gets `bill_no = previous max + 1`, a public menu opens.

### What is verified

`tests/db/90_backup_restore.test.ts` (runs in `npm run test:db`): builds a restaurant with orders, bills, payments and a
due; exports every public table and `auth.users`; builds a brand-new database from the migrations; loads with exactly
the sequence above (replica mode, seeded-row deletes, identity `setval`); then requires **byte-identical content for
every table**, a working owner context on the restored data, gap-free continuation of bill numbers, and intact tenant
isolation. The export in the test uses PostgreSQL's row text format (equivalent to `COPY`) because `pg_dump`/`psql`
are not installed on the development machine — **the exact `pg_dump`/`psql` commands must be confirmed in your first
restore drill** and recorded in `scripts/backup-restore.md`.

## 5. Schedule (pilot)

| When | What |
|---|---|
| Daily | Nightly workflow; check it is green |
| Weekly | Manual backup to two places (USB + cloud drive); download one artifact |
| Monthly | Storage files |
| Quarterly | Full restore drill into staging; record date/duration/result |
| Before every production migration | Manual backup |

## 6. Production (Supabase Pro)

Daily backups (7 days) are included; optionally enable PITR. Keep the nightly off-site workflow anyway: it protects
against project deletion and account loss, and it is provider-independent.
