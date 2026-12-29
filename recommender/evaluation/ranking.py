from math import log2


def metrics(ranking: list[str], relevant: set[str], k: int) -> dict[str, float]:
    if k < 1 or not relevant:
        raise ValueError("positive cutoff and relevant items are required")
    head = ranking[:k]
    if len(head) != len(set(head)):
        raise ValueError("duplicate item in ranking")
    hits = 0
    dcg = average_precision = 0.0
    for index, item in enumerate(head, 1):
        if item in relevant:
            hits += 1
            average_precision += hits / index
            dcg += 1 / log2(index + 1)
    maximum = min(len(relevant), k)
    return {
        "precision": hits / k,
        "recall": hits / len(relevant),
        "ndcg": dcg / sum(1 / log2(index + 1) for index in range(1, maximum + 1)),
        "map": average_precision / maximum,
    }
