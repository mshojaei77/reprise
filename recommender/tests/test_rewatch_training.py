from recommender.evaluation.rewatch_intent import train


def test_training_uses_only_mature_nonoverlapping_label_windows():
    def example(at, observed, event, intent):
        return {
            "asOf": at, "observedThrough": observed, "nextRewatchAt": event,
            "rating": 8, "watchCount": 1, "rewatchCount": 0,
            "daysSinceWatch": 60, "statedIntent": intent,
        }

    before = "2024-01-01T00:00:00Z"
    after = "2024-06-02T00:00:00Z"
    mature = "2024-12-01T00:00:00Z"
    artifact = train([
        example(before, mature, "2024-02-01T00:00:00Z", True),
        example(before, mature, None, False),
        example(after, mature, "2024-07-01T00:00:00Z", True),
        example(after, mature, None, False),
        example("2024-05-01T00:00:00Z", mature, None, True),
        example(after, "2024-06-03T00:00:00Z", None, True),
    ], "2024-06-01T00:00:00Z")
    assert artifact["horizonDays"] == 90
    assert artifact["trainCount"] == artifact["testCount"] == 2
    assert len(artifact["coefficients"]) == len(artifact["features"])
