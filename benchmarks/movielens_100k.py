"""Convert a separately downloaded GroupLens MovieLens 100K ZIP for local research."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import zipfile


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("archive", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()

with zipfile.ZipFile(args.archive) as source:
    genres = [line.split("|")[0] for line in source.read("ml-100k/u.genre").decode().splitlines() if line]
    catalog = []
    for line in source.read("ml-100k/u.item").decode("latin-1").splitlines():
        identifier, title, release, _, _, *flags = line.split("|")
        if not release:
            continue
        release = datetime.strptime(release, "%d-%b-%Y").replace(tzinfo=timezone.utc)
        tags = [genre for genre, flag in zip(genres, flags, strict=True) if flag == "1"]
        catalog.append({"id": identifier, "text": " ".join([title, *tags]), "availableAt": release.isoformat()})

    events = []
    for line in source.read("ml-100k/u.data").decode().splitlines():
        user, item, rating, seconds = line.split()
        events.append({"user": user, "item": item, "positive": int(rating) >= 4,
                       "at": datetime.fromtimestamp(int(seconds), timezone.utc).isoformat()})

with args.output.open("x", encoding="utf-8") as destination:
    json.dump({"catalog": catalog, "events": events}, destination)
