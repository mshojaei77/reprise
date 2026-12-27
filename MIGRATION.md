# Migration Record

## Pre-migration source state

- TorrentFlix `main` SHA: `9b4054c0d859c386c5de5b2ef3dc2d8a7f44c096`
- PiratePlay `main` SHA: `3dccde384325e3a4494d6af303c4c6e267e65068`
- pirate-play-web `master` SHA: `31afa77d13c08ded72ea4cc78c05872293b3a64f`

## Intentional legacy abandonment

TorrentFlix's Python/PyQt desktop application is intentionally abandoned as part of the Reprise product pivot. Its PyQt UI, torrent/download functionality, and desktop-specific implementation are not to be ported into the resulting web application. The target application is based on the existing Next.js/TypeScript codebase from `mshojaei77/pirate-play-web`.

PiratePlay is a source for selected domain schema and service behavior only. Its PyQt UI and desktop presentation code are not to be ported.

## Consolidation intent

The intended destination is `mshojaei77/reprise`, using `reprise` as a working name pending trademark clearance. The source repositories are not to be deleted unless the destination migration passes the full Step 8 build, lint, recommender import, commit, and main-branch replacement gate.

## Preservation marker

The requested `pre-merge-python-legacy` tag could not be created through the currently available GitHub integration actions. The original TorrentFlix main commit SHA is recorded above. Do not represent the tag as created unless it is independently verified on GitHub.
