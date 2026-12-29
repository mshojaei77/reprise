import pytest

from recommender.evaluation.ranking import metrics
from recommender.hybrid import rank


def test_fusion_retains_sources_and_hard_excludes_before_ranking():
    ranking = rank({"same", "other", "blocked"}, {
        "content": {"same": .9, "other": .7, "blocked": 1.0},
        "semantic": {"same": .8, "other": .3, "blocked": 1.0},
    }, {"content": 1, "semantic": 1}, limit=3, excluded={"blocked"})
    assert [item.item for item in ranking] == ["same", "other"]
    assert ranking[0].contributions == pytest.approx({"content": .45, "semantic": .4})
    assert ranking[0].sources == {"content": .9, "semantic": .8}


def test_diversity_penalty_matches_the_selection_and_score():
    result = rank({"a", "b", "c"}, {"content": {"a": 1, "b": .95, "c": .8}},
                  {"content": 1}, limit=2, similarity=lambda _left, _right: .1, diversity=.2)
    assert result[1].item == "b"
    assert result[1].score == pytest.approx(.93)
    assert result[1].contributions["diversity"] == pytest.approx(-.02)


def test_metrics_at_cutoff():
    assert metrics(["a", "b", "c"], {"a", "c"}, 2) == pytest.approx({
        "precision": .5, "recall": .5, "ndcg": 1 / 1.6309297535714575, "map": .5,
    })
