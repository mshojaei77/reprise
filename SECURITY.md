# Security policy

Watchify is self-hosted software. Operators are responsible for protecting `.env`, database backups, local accounts, session data, and the host where the Compose stack runs.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository's Security page. Do not include an exploit, secret, personal data, or sensitive account information in a public issue. If private reporting is unavailable, contact the maintainer through GitHub before sharing technical details.

## Supported status

Watchify is currently published as a beta. Security fixes are made on the default branch; no service-level or response-time guarantee is implied. Keep the application behind owner-operated HTTPS before allowing access beyond loopback.

The project has not undergone an independent security audit. Provider keys are server-side configuration and must never be pasted into issues or committed.

## Additional review priorities

Verify profile authorization and session isolation, safe URL fetching and redirect handling, provider quotas and retention, artwork-cache bounds, private export/restore, and non-destructive migrations. Treat external metadata and any future narrative text as untrusted. Keep the recommender service token private and the database/internal services off public listeners. Read [privacy](docs/PRIVACY.md) and [deployment](deploy/README.md).
