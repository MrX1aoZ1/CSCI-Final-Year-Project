"""Checks for an allocation of indivisible goods.

Valuations are additive: a user's utility is the sum of that user's values
for the items in a bundle. The checks use only the valuation table and the
assignment. They do not assume the assignment came from MNW or round-robin.

EF: every user values their own bundle at least as highly as any other.
EF1: for every pair, if one user envies the other, deleting the item in the
other bundle that this user values most removes the envy.
Pareto optimality: no other assignment makes one user better off without
making any user worse off. That check enumerates assignments, so callers
skip it when the instance is large.
"""


def assess(valuations, assignment, check_pareto=True):
    _validate(valuations, assignment)
    user_count = len(valuations)
    bundles = [[] for _ in range(user_count)]
    for item, user in enumerate(assignment):
        bundles[user].append(item)

    envy = []
    for user in range(user_count):
        own = _bundle_value(valuations[user], bundles[user])
        for other in range(user_count):
            if other == user:
                continue
            their = _bundle_value(valuations[user], bundles[other])
            if their <= own:
                continue
            envy.append(_envy_record(valuations, user, other, bundles[other], own, their))

    pareto = (
        _search_pareto(valuations, assignment)
        if check_pareto
        else {
            "checked": False,
            "optimal": None,
            "compared": None,
            "assignment": None,
            "utilities": None,
        }
    )
    return {
        "bundles": bundles,
        "envy": envy,
        "ef": not envy,
        "ef1": all(record["cleared"] for record in envy),
        "pareto": pareto,
    }


def describe_picks(valuations, picks):
    """Record whether each pick was a most valuable remaining item.

    ``picks`` lists ``(user_index, item_index)`` in the order the items
    were taken. Ties count as a favorite: any remaining item with the
    user's highest value is acceptable.
    """
    _validate_picks(valuations, picks)
    remaining = set(range(len(valuations[0])))
    described = []
    for user, item in picks:
        row = valuations[user]
        chosen = row[item]
        better = [other for other in sorted(remaining) if row[other] > chosen]
        described.append(
            {
                "user": user,
                "item": item,
                "value": chosen,
                "favorite": not better,
                "better": better,
            }
        )
        remaining.remove(item)
    return described


def print_fairness(users, items, valuations, assignment, check_pareto=True, skip_reason=None):
    report = assess(valuations, assignment, check_pareto=check_pareto)
    print("\n===== Fairness check =====")
    print("EF: each user values their own bundle at least as highly as every other bundle.")
    print("EF1: for every envious pair, removing the most valued item in the other bundle removes the envy.")
    if not report["envy"]:
        print("No user envies another user.")
    for record in report["envy"]:
        _print_envy(users, items, record)
    print(f"Envy-free (EF): {_yes_no(report['ef'])}")
    print(f"EF1: {_yes_no(report['ef1'])}")
    _print_pareto(users, items, report["pareto"], skip_reason)
    return report


def print_picking_check(users, items, valuations, picks):
    described = describe_picks(valuations, picks)
    print("\n===== Picking check =====")
    for record in described:
        user = users[record["user"]]
        item = record["item"]
        line = (
            f"{user} took {item + 1}: {items[item]}, value {record['value']}."
        )
        if record["favorite"]:
            print(f"{line} It was a most valuable remaining item.")
            continue
        better = ", ".join(
            f"{other + 1}: {items[other]} (value {valuations[record['user']][other]})"
            for other in record["better"]
        )
        print(f"{line} A remaining item was worth more: {better}.")
    if all(record["favorite"] for record in described):
        print("Every pick was a most valuable remaining item.")
        print("For additive valuations, round-robin with this picking rule is EF1.")
    else:
        print("Some picks were not a most valuable remaining item.")
        print("The EF1 guarantee for round-robin needs every pick to be a favorite.")
    print("EF and EF1 below are computed from the values and the final bundles.")
    return described


def _validate(valuations, assignment):
    if not valuations or not valuations[0]:
        raise ValueError("Need at least one user and one item.")
    width = len(valuations[0])
    if any(len(row) != width for row in valuations):
        raise ValueError("Every user must value every item.")
    if len(assignment) != width:
        raise ValueError("Every item needs an owner.")
    user_count = len(valuations)
    if any(user < 0 or user >= user_count for user in assignment):
        raise ValueError("Assignment refers to an unknown user.")


def _validate_picks(valuations, picks):
    if not valuations or not valuations[0]:
        raise ValueError("Need at least one user and one item.")
    width = len(valuations[0])
    if any(len(row) != width for row in valuations):
        raise ValueError("Every user must value every item.")
    seen = set()
    for user, item in picks:
        if user < 0 or user >= len(valuations) or item < 0 or item >= width:
            raise ValueError("Pick refers to an unknown user or item.")
        if item in seen:
            raise ValueError("The same item was picked twice.")
        seen.add(item)
    if seen != set(range(width)):
        raise ValueError("Every item must be picked once.")


def _bundle_value(row, bundle):
    return sum(row[item] for item in bundle)


def _envy_record(valuations, user, other, bundle, own, their):
    record = {
        "user": user,
        "other": other,
        "own": own,
        "their": their,
        "item": None,
        "removed_value": None,
        "rest": their,
        "cleared": False,
    }
    if not bundle:
        return record
    item = max(bundle, key=lambda candidate: (valuations[user][candidate], -candidate))
    removed = valuations[user][item]
    rest = their - removed
    record["item"] = item
    record["removed_value"] = removed
    record["rest"] = rest
    record["cleared"] = rest <= own
    return record


def _search_pareto(valuations, assignment):
    user_count = len(valuations)
    item_count = len(assignment)
    target = [0] * user_count
    for item, owner in enumerate(assignment):
        target[owner] += valuations[owner][item]

    current = [0] * item_count
    utility = [0] * user_count
    for item in range(item_count):
        utility[0] += valuations[0][item]

    compared = 0
    while True:
        compared += 1
        if _dominates(utility, target):
            return {
                "checked": True,
                "optimal": False,
                "compared": compared,
                "assignment": current.copy(),
                "utilities": utility.copy(),
            }
        index = 0
        while index < item_count:
            previous = current[index]
            utility[previous] -= valuations[previous][index]
            nxt = previous + 1
            if nxt < user_count:
                current[index] = nxt
                utility[nxt] += valuations[nxt][index]
                break
            current[index] = 0
            utility[0] += valuations[0][index]
            index += 1
        else:
            total = user_count**item_count
            if compared != total:
                raise RuntimeError("Pareto search did not cover every assignment.")
            return {
                "checked": True,
                "optimal": True,
                "compared": compared,
                "assignment": None,
                "utilities": None,
            }


def _dominates(utility, target):
    weak = True
    strict = False
    for got, required in zip(utility, target):
        if got < required:
            weak = False
        elif got > required:
            strict = True
    return weak and strict


def _print_envy(users, items, record):
    user = users[record["user"]]
    other = users[record["other"]]
    print(
        f"{user} envies {other}: own utility {record['own']}, "
        f"value of {other}'s bundle {record['their']}."
    )
    if record["item"] is None:
        print(f"  {other}'s bundle is empty, so no item can be removed.")
        return
    item = record["item"]
    print(
        f"  Remove {item + 1}: {items[item]}, worth {record['removed_value']} to {user}. "
        f"Value of the rest is {record['rest']}, which is "
        f"{'within' if record['cleared'] else 'still above'} {user}'s utility."
    )


def _print_pareto(users, items, pareto, skip_reason):
    if not pareto["checked"]:
        if skip_reason:
            print(f"Pareto optimal: not checked. {skip_reason}")
        else:
            print("Pareto optimal: not checked on this instance.")
        return
    if pareto["optimal"]:
        print("Pareto optimal: yes")
        print(f"Allocations compared: {pareto['compared']}")
        return
    print("Pareto optimal: no")
    print("A better assignment exists:")
    for line in _bundle_lines(users, items, pareto["assignment"], pareto["utilities"]):
        print(line)


def _bundle_lines(users, items, assignment, utilities):
    bundles = [[] for _ in users]
    for item, user in enumerate(assignment):
        bundles[user].append(item)
    lines = []
    for user, name in enumerate(users):
        if not bundles[user]:
            lines.append(f"{name}: none | utility {utilities[user]}")
            continue
        received = ", ".join(
            f"{item + 1}: {items[item]}" for item in bundles[user]
        )
        lines.append(f"{name}: {received} | utility {utilities[user]}")
    return lines


def _yes_no(value):
    if value:
        return "yes"
    return "no"


def _demo():
    examples = [
        {
            "title": "Envy-free and Pareto optimal",
            "users": ["Alice", "Bob"],
            "items": ["Cake", "Fruit"],
            "valuations": [[8, 2], [3, 5]],
            "assignment": [0, 1],
            "ef": True,
            "ef1": True,
            "po": True,
        },
        {
            "title": "EF1, not envy-free, still Pareto optimal",
            "users": ["Alice", "Bob"],
            "items": ["Pen", "Book", "Mug"],
            "valuations": [[1, 1, 1], [1, 1, 1]],
            "assignment": [0, 0, 1],
            "ef": False,
            "ef1": True,
            "po": True,
        },
        {
            "title": "EF1, but not Pareto optimal",
            "users": ["Alice", "Bob"],
            "items": ["Pen", "Book"],
            "valuations": [[3, 1], [1, 3]],
            "assignment": [1, 0],
            "ef": False,
            "ef1": True,
            "po": False,
        },
        {
            "title": "Not EF1, still Pareto optimal",
            "users": ["Alice", "Bob"],
            "items": ["Pen", "Book", "Mug"],
            "valuations": [[5, 4, 3], [5, 4, 3]],
            "assignment": [0, 0, 0],
            "ef": False,
            "ef1": False,
            "po": True,
        },
    ]
    failed = False
    for example in examples:
        print(f"\n########## {example['title']} ##########")
        report = print_fairness(
            example["users"],
            example["items"],
            example["valuations"],
            example["assignment"],
        )
        matches = (
            report["ef"] == example["ef"]
            and report["ef1"] == example["ef1"]
            and report["pareto"]["optimal"] == example["po"]
        )
        if not matches:
            failed = True
            print(
                "Example expectation failed: "
                f"EF {report['ef']}, EF1 {report['ef1']}, "
                f"Pareto {report['pareto']['optimal']}."
            )
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    _demo()
