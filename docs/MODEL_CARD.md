# Model card: local MiniLM encoder

- **Artifact:** `sentence-transformers/all-MiniLM-L6-v2`
- **Revision:** `c9745ed1d9f207416be6d2e6f8de32d1f16199bf`
- **License:** Apache-2.0, verified against the [pinned upstream card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/blob/c9745ed1d9f207416be6d2e6f8de32d1f16199bf/README.md).
- **Input/output:** an English title and overview, mapped to a normalized 384-dimensional vector. It supports semantic retrieval, not ratings, watch outcomes, or suitability judgments.
- **Limitations:** upstream reports a 256 word-piece default limit. English coverage is stronger than other languages. Similarity is sensitive to missing, copied, or misleading metadata. This project has not measured subgroup or language performance.
- **Distribution:** only required configuration, tokenizer files and safetensors weights are provisioned. The weights alone are approximately 91 MB. Use the host model registry to provision an exact revision and validate the local manifest. Runtime disables Hugging Face connectivity and telemetry, requires a local path, disables remote code, and checks the vector dimension. CPU is the tested device; GPU is not part of the default image.

On the Windows 11 / Docker Desktop test host (Intel Core i7-13650HX), the provisioned cache occupied 92.3 MB. A single cold-start run with `--network none` took 16.56 seconds to load and encode one plot. The Python process peaked at 539 MiB RSS, including the training-library imports. This is one smoke measurement, not a latency or sizing guarantee. Leave at least 1 GiB of RAM available for the recommender when provisioning a small installation, in addition to memory for Docker, PostgreSQL and Next.js.

```sh
uv run --offline --project recommender --locked --group ml python -m recommender.models.registry verify
```

The experimental ALS and logistic models are trained locally on supplied data. Neither has a bundled checkpoint or a published quality claim.
