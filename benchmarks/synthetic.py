"""Small fictional fixture for pipeline checks; never use as a quality benchmark."""

import json


titles = [
    ("station", "An astronaut explores an abandoned space station."),
    ("planet", "A stranded astronaut navigates a remote planet."),
    ("robot", "An engineer repairs a robot on a space station."),
    ("chef", "A chef rebuilds a neighborhood restaurant."),
    ("bakery", "Two pastry chefs start a bakery together."),
    ("supper", "A restaurant owner hosts a family supper."),
]
seeds = {
    "one": ("station", "planet", "robot"),
    "two": ("station", "robot", "planet"),
    "three": ("chef", "bakery", "supper"),
    "four": ("chef", "supper", "bakery"),
}
print(json.dumps({
    "catalog": [{"id": item, "text": text, "availableAt": "2024-01-01T00:00:00Z"} for item, text in titles],
    "events": [
        {"user": user, "item": item, "positive": True,
         "at": "2024-03-01T00:00:00Z" if index == 2 else "2024-01-15T00:00:00Z"}
        for user, items in seeds.items() for index, item in enumerate(items)
    ],
}, indent=2))
