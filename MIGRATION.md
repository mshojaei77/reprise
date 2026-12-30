# Upgrading Watchify

Watchify updates use the existing PostgreSQL database and additive Drizzle migrations. The release does not replace the database or create a new account store.

## Before updating

1. Back up the database and `data/assets/` as described in the [deployment runbook](deploy/README.md#backup-and-restore).
2. Keep the existing `.env` outside version control. Do not copy `.env.example` over an existing `.env`.
3. Keep the same Docker Compose project identity. The internal project, database, and `REPRISE_*` names remain for compatibility; changing the Compose project identity can create a different named volume.
4. Review the release notes for migration or provider changes.

## Update

From the existing checkout and the same Compose project:

```sh
git pull --ff-only
docker compose up -d --build --wait
docker compose ps
```

Compose runs the migration service before the web container. Check that the database, recommender, and web services are healthy, then sign in and verify the existing Library, Watchlist, ratings, and account settings.

Migration `0035_finished-requires-rating` preserves the interaction ledger, dates, and watch counts. For legacy rows marked `Finished` without a personal rating, it clears only the current status label; those entries appear as needing a rating until one is saved.

## Rollback and restore

If the web service fails, inspect `docker compose logs web recommender migrate`. Do not run `docker compose down -v`, delete the database volume, or recreate the Compose project to work around a migration error. Restore a verified backup into a separate database and follow the [backup and restore runbook](deploy/README.md#backup-and-restore) before switching the application.

This document covers the Compose installation. It does not claim that every external provider cache or model artifact can be migrated between incompatible future versions; review release notes and provider terms before upgrading.
