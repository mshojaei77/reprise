# Privacy and data flow

Watchify is self-hosted. Profiles, ratings, viewing history, preferences, watchlists, collections, and recommendation snapshots are stored in the operator's PostgreSQL database. The application does not include third-party product analytics.

## Provider requests

External requests are blocked by default with `REPRISE_OFFLINE_MODE=true`. When an operator enables an integration, Watchify sends the title identifiers or queries needed for that request to the configured provider. It does not send the profile's ratings or viewing history. Provider-specific caching and attribution are documented in [METADATA_PROVIDERS.md](METADATA_PROVIDERS.md).

## Local secrets and backups

The operator stores provider keys, database passwords, and the recommender service token in `.env`, outside Git. Keep `.env`, database dumps, account verifiers, session hashes, and private exports out of issue reports and backups shared with other people. Protect `data/assets/`, `data/models/`, and the PostgreSQL volume according to the host's access controls.

## Exports and deletion

Settings can export the signed-in profile. The export can include personal ratings and viewing history, so treat it as private. Restoring a dump also restores local account data; see the [backup and restore runbook](../deploy/README.md#backup-and-restore).
