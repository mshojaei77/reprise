"""Provision and validate a single pinned, local encoder revision."""

import argparse
from dataclasses import dataclass
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import tempfile


@dataclass(frozen=True)
class Model:
    identifier: str = "sentence-transformers/all-MiniLM-L6-v2"
    revision: str = "c9745ed1d9f207416be6d2e6f8de32d1f16199bf"
    license: str = "Apache-2.0"
    dimensions: int = 384

    @property
    def path(self) -> Path:
        return Path(os.getenv("REPRISE_MODEL_DIR", "data/models")) / self.revision

    @property
    def device(self) -> str:
        return os.getenv("REPRISE_MODEL_DEVICE", "cpu")


MODEL = Model()
FILES = (
    "README.md", "config.json", "config_sentence_transformers.json",
    "sentence_bert_config.json", "modules.json", "1_Pooling/config.json",
    "model.safetensors", "special_tokens_map.json", "tokenizer.json",
    "tokenizer_config.json", "vocab.txt",
)


def _fingerprints(path: Path) -> dict[str, str]:
    fingerprints = {}
    for filename in FILES:
        with (path / filename).open("rb") as artifact:
            fingerprints[filename] = hashlib.file_digest(artifact, "sha256").hexdigest()
    return fingerprints


def validate() -> Path:
    path = MODEL.path
    try:
        manifest = json.loads((path / "reprise-manifest.json").read_text(encoding="utf-8"))
        if manifest == {
            "identifier": MODEL.identifier,
            "revision": MODEL.revision,
            "license": MODEL.license,
            "dimensions": MODEL.dimensions,
            "files": _fingerprints(path),
        }:
            return path.resolve()
    except (OSError, ValueError):
        pass
    raise RuntimeError(f"Missing or invalid model cache: {path}")


def provision() -> Path:
    from huggingface_hub import snapshot_download

    target = MODEL.path
    if target.exists():
        return validate()
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        staging = Path(temp) / "snapshot"
        snapshot_download(
            MODEL.identifier, revision=MODEL.revision, allow_patterns=list(FILES),
            local_dir=staging, token=False, max_workers=3,
        )
        (staging / "reprise-manifest.json").write_text(json.dumps({
            "identifier": MODEL.identifier,
            "revision": MODEL.revision,
            "license": MODEL.license,
            "dimensions": MODEL.dimensions,
            "files": _fingerprints(staging),
        }, indent=2), encoding="utf-8")
        try:
            staging.rename(target)
        except OSError:
            if not target.is_dir():
                raise
    return validate()


@lru_cache(maxsize=1)
def load_encoder():
    path = validate()
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(
        str(path), device=MODEL.device, local_files_only=True, trust_remote_code=False,
        model_kwargs={"use_safetensors": True},
    )
    if model.get_embedding_dimension() != MODEL.dimensions:
        raise RuntimeError("Encoder dimensions do not match the model registry")
    return model


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["provision", "verify"])
    args = parser.parse_args()
    if args.command == "provision":
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    print(provision() if args.command == "provision" else validate())
