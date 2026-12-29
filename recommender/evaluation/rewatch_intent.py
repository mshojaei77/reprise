"""Fit an offline 90-day rewatch model from fully observed historical snapshots."""

import argparse
from datetime import datetime, timedelta
import json
from pathlib import Path

from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, precision_score, recall_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


VERSION = "logistic-rewatch-90d-v1"
HORIZON = timedelta(days=90)
FEATURES = ("rating", "hasRating", "watchCount", "rewatchCount", "daysSinceWatch", "statedIntent")


def timestamp(value: str) -> datetime:
    result = datetime.fromisoformat(value)
    if result.utcoffset() is None:
        raise ValueError("timestamps must include a timezone")
    return result


def train(rows, cutoff: str):
    split = timestamp(cutoff)
    x_train, x_test, y_train, y_test = [], [], [], []
    for row in rows:
        at = timestamp(row["asOf"])
        horizon_end = at + HORIZON
        if timestamp(row["observedThrough"]) < horizon_end:
            continue
        if at < split < horizon_end:
            continue
        event = timestamp(row["nextRewatchAt"]) if row.get("nextRewatchAt") else None
        if event is not None and event <= at:
            raise ValueError("next rewatch must follow the feature snapshot")
        x, y = (x_train, y_train) if at < split else (x_test, y_test)
        rating = row.get("rating")
        x.append([rating or 0, rating is not None, row["watchCount"], row["rewatchCount"],
                  row["daysSinceWatch"], row["statedIntent"]])
        y.append(int(event is not None and event <= horizon_end))
    if set(y_train) != {0, 1} or set(y_test) != {0, 1}:
        raise ValueError("train and holdout each require observed rewatches and non-rewatches")
    model = make_pipeline(StandardScaler(), LogisticRegression(random_state=0))
    model.fit(x_train, y_train)
    scores = model.predict_proba(x_test)[:, 1]
    predicted = scores >= .5
    scaler, estimator = model.steps[0][1], model.steps[1][1]
    return {
        "version": VERSION, "horizonDays": HORIZON.days, "features": FEATURES, "cutoff": cutoff,
        "scaler": {"center": scaler.mean_.tolist(), "scale": scaler.scale_.tolist()},
        "coefficients": estimator.coef_[0].tolist(), "intercept": float(estimator.intercept_[0]),
        "trainCount": len(y_train), "testCount": len(y_test),
        "holdout": {
            "averagePrecision": float(average_precision_score(y_test, scores)),
            "brier": float(brier_score_loss(y_test, scores)),
            "precisionAtHalf": float(precision_score(y_test, predicted, zero_division=0)),
            "recallAtHalf": float(recall_score(y_test, predicted, zero_division=0)),
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshots", type=Path)
    parser.add_argument("--cutoff", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    artifact = train(json.loads(args.snapshots.read_text(encoding="utf-8")), args.cutoff)
    with args.output.open("x", encoding="utf-8") as destination:
        json.dump(artifact, destination, indent=2)
    print(json.dumps(artifact["holdout"]))
