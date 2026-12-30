# Watchify roadmap

This roadmap is directional, not a release schedule. It distinguishes user-visible capabilities from work that remains under development.

## Available now

- Self-hosted local profiles, ratings, viewing history, watchlists, favorites, collections, and export.
- Ten primary destinations: Home, Discover, Quick Add, Library, Watchlist, Rewatch, Cinema DNA, Diary, Statistics, and Settings.
- Contextual movie, TV, anime, and collection details.
- Semantic and structured discovery with an optional locally provisioned MiniLM model.
- Cinema Mixes, Weekly Discoveries, Premiere Radar, Cinema Radio, creator discovery, and Smart Watchlists.
- IMDb rating import and synchronization preview, with explicit, revision-checked apply.
- Local, same-origin artwork delivery with a bounded cache.
- Fictional catalog, rating, and generated-art fixtures for public screenshots and disposable test profiles.
- Optional provider integrations, subject to each provider's credentials and terms.

## In development

- Broader cross-browser verification beyond the clean-room Chromium smoke test.
- More reproducible, leakage-safe evaluation for recommendation quality and rewatch prediction.
- Additional provider-term verification before enabling persistent metadata or artwork from providers whose policies are not yet confirmed.

## Planned

- A clearer operator dashboard for cache policy and provider diagnostics.
- Reproducible browser tests for import, recommendation, and artwork-recovery journeys.
- Additional privacy-safe export and restore automation.

Dates and rankings are not promised. Please open a focused issue with the user need and a testable outcome.
