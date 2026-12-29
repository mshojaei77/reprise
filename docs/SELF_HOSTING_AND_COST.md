# Self-hosting and costs

No application feature requires a paid API, managed database, paid authentication, model host, cloud account, or analytics vendor. Owners supply hardware, storage, and electricity. Dependency and model provisioning can use the network once; the Compose runtime uses local storage and private service traffic. Docker Engine / Compose can be used without Docker Desktop, which has separate commercial license terms.

## Runtime dependencies

- **MIT:** Next.js (web and server actions), React and React DOM (UI), Framer Motion (legacy UI motion), node-postgres (driver), `csv-parse` (import), FastAPI (HTTP API) and Pydantic (validation via FastAPI). **Drizzle ORM:** Apache-2.0, local SQL access. These libraries require no hosted service at runtime.
- **React Icons:** MIT library; underlying icon sets have their own licenses. Current Feather imports use MIT Feather icons. No runtime network.
- **PostgreSQL and pgvector:** PostgreSQL License. Self-hosted persistence and vector search, no external network.
- **Python (PSF License), Node.js (MIT), Docker Engine and Compose (Apache-2.0):** local runtimes and orchestration. Container registries are used only for obtaining images.
- **Uvicorn:** BSD-3-Clause, local ASGI server. **Sentence Transformers and Transformers:** Apache-2.0, local model execution. **PyTorch:** BSD-style, local inference. **Implicit:** MIT, local ALS training. **scikit-learn and SciPy:** BSD-3-Clause, local evaluation and training. **NumPy:** BSD-3-Clause, local vector math. The full transitive runtime inventory is locked in `package-lock.json` and `recommender/uv.lock`.
- **Local MiniLM weights:** Apache-2.0, with revision and limits in [the model card](MODEL_CARD.md). **Hugging Face Hub:** Apache-2.0, used to provision the pinned artifacts. No HF credentials or HF connectivity are needed at runtime.

## Optional integrations and build tools

TMDB and OMDb adapters are legacy, opt-in development integrations. Default offline mode disables their routes and the image optimizer, uses a same-origin content policy, and does not cache or fetch provider data on behalf of the local tracker.

- [TMDB](https://developer.themoviedb.org/docs/faq): keys are free for non-commercial use with the approved logo and prescribed attribution. Commercial use requires a separate license. The [rate-limit documentation](https://developer.themoviedb.org/docs/rate-limiting) describes a changing ceiling around 40 requests per second and asks clients to respect `429`. The legacy screen is not approved for a deployed integration until attribution and cache permissions are resolved.
- [OMDb](https://www.omdbapi.com/apikey.aspx): free key tier lists 1,000 requests per day. Content is CC BY-NC 4.0, and the Poster API is patron-only. Reprise only retains the optional legacy award lookup; it does not call the Poster API.
- Kitsu is disconnected from the app. Current service terms, rate limits and data rights were not verified, so it remains out of the deployment. YouTube thumbnails and preview links are confined to the blocked legacy discovery routes.

User-provided metadata and poster files retain their own licenses. Reprise does not redistribute provider datasets.

Drizzle Kit runs migrations in the Compose setup job. TypeScript, ESLint, Tailwind/PostCSS, Vitest, pytest, HTTPX and uv are development, build, migration, or provisioning tools. The production web image disables Next.js telemetry at build and runtime; the inference image disables Hugging Face telemetry and offline access is explicit.

`npm audit` and `npm audit --omit=dev` reported zero known findings. `pip-audit` reported no known findings among the packages it could match on PyPI; it skipped the `torch==2.16.0+cpu` wheel because it is distributed on PyTorch’s CPU index. That wheel is therefore outside the coverage of this audit. GitHub does not report a project-level license for the inherited application; track that separately from dependency licenses.
