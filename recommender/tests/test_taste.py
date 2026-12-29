from recommender.taste import Evidence, Feature, Preference, build_taste, score_candidate


THRILLER = Feature("genre", "thriller")
GORE = Feature("content", "gore")


def test_one_dislike_excludes_only_the_title_and_does_not_erase_positive_evidence():
    taste = build_taste([
        Evidence("favorite", (THRILLER,), "favorite"),
        Evidence("disliked", (THRILLER, GORE), "dislike"),
    ])

    assert taste.features[THRILLER].positive_count == 1
    assert score_candidate(taste, "disliked", [THRILLER, GORE]).excluded_by == ("item",)
    candidate = score_candidate(taste, "new", [THRILLER, GORE])
    assert candidate.positive > 0
    assert candidate.negative == 0


def test_distinct_dislikes_penalize_distinguishing_features_and_hard_block_wins():
    taste = build_taste([
        Evidence("favorite", (THRILLER,), "favorite"),
        Evidence("disliked-one", (THRILLER, GORE), "dislike"),
        Evidence("disliked-two", (THRILLER, GORE), "dislike"),
    ])
    candidate = score_candidate(taste, "new", [THRILLER, GORE])
    assert candidate.negative_features == (GORE,)
    assert candidate.negative < 0

    blocked = build_taste([], {THRILLER: Preference(soft_weight=1, blocked=True)})
    assert score_candidate(blocked, "new", [THRILLER]).excluded_by == ("genre:thriller",)


def test_repeated_dislike_of_the_same_title_is_not_corroboration():
    dislike = Evidence("one-title", (GORE,), "dislike")
    taste = build_taste([dislike, dislike])
    assert taste.features[GORE].negative_count == 1
    assert score_candidate(taste, "new", [GORE]).negative == 0
