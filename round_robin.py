"""Round-robin fair division on the command line.

Users, items, and non-negative additive valuations are entered first.
A single random picking order is drawn and reused every round. On each
turn the current user types the ID of an item. The program then checks
whether that item was one of the most valuable remaining ones, and checks
the final allocation for envy-freeness, EF1, and Pareto optimality.

--json reads one object from stdin and prints one object. It keeps the
given order and picks, and can fill later turns with favorite items.
The interactive prompts are unchanged.
"""

import json
import random
import sys

from fairness import assess, describe_picks, print_fairness, print_picking_check


U64_MAX = (1 << 64) - 1


def configure_stdio():
    for stream in (sys.stdin, sys.stdout):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(encoding="utf-8")
            except (OSError, ValueError):
                pass


def read_positive_int(prompt):
    while True:
        raw = input(prompt).strip()
        if raw.isdigit() and int(raw) > 0:
            return int(raw)
        print("Enter a positive integer.")


def read_non_negative(prompt):
    while True:
        raw = input(prompt).strip()
        if raw.isdigit() and int(raw) <= U64_MAX:
            return int(raw)
        print("Enter a non-negative integer up to 2^64 - 1.")


def read_users():
    count = read_positive_int("Enter the number of users: ")
    users = []
    for index in range(1, count + 1):
        while True:
            name = input(f"Enter the name of user {index}: ").strip()
            if not name:
                print("Name cannot be empty.")
                continue
            if name in users:
                print("This name is already used. Enter a different one.")
                continue
            users.append(name)
            break
    return users


def read_items():
    count = read_positive_int("Enter the number of items: ")
    items = {}
    for item_id in range(1, count + 1):
        while True:
            name = input(f"Enter the name of item {item_id}: ").strip()
            if not name:
                print("Name cannot be empty.")
                continue
            items[item_id] = name
            break
    return items


def read_valuations(users, items):
    valuations = []
    for user in users:
        row = []
        for item_id in range(1, len(items) + 1):
            row.append(
                read_non_negative(
                    f"Enter {user}'s value for item {item_id} ({items[item_id]}): "
                )
            )
        valuations.append(row)
    return valuations


def print_item_list(items):
    print("\nItem list:")
    for item_id in sorted(items):
        print(f"  {item_id}: {items[item_id]}")


def print_remaining(remaining, items, row):
    print("Remaining items:")
    for item_id in sorted(remaining):
        print(f"  {item_id}: {items[item_id]} (your value {row[item_id - 1]})")


def read_pick(user, remaining, items, row):
    print_remaining(remaining, items, row)
    while True:
        raw = input(f"It is {user}'s turn. Enter the ID of the item you want most: ").strip()
        if not raw.isdigit():
            print("Enter the ID of a remaining item.")
            continue
        item_id = int(raw)
        if item_id not in remaining:
            print("That ID is not among the remaining items. Try again.")
            continue
        return item_id


def round_robin(users, items, valuations):
    order = users[:]
    random.shuffle(order)
    print("\nPicking order (used every round):")
    print("  " + " -> ".join(order))

    remaining = set(items)
    allocation = {user: [] for user in users}
    picks = []
    round_index = 1

    while remaining:
        print(f"\n===== Round {round_index} =====")
        for user in order:
            if not remaining:
                break
            user_index = users.index(user)
            row = valuations[user_index]
            item_id = read_pick(user, remaining, items, row)
            chosen = row[item_id - 1]
            better = [
                other
                for other in sorted(remaining)
                if row[other - 1] > chosen
            ]
            if better:
                listed = ", ".join(
                    f"{other}: {items[other]} (value {row[other - 1]})"
                    for other in better
                )
                print(
                    f"Still available and worth more to {user}: {listed}. "
                    "This pick is recorded anyway."
                )
            remaining.remove(item_id)
            allocation[user].append(item_id)
            picks.append((user_index, item_id - 1))
            print(f"{user} takes {item_id}: {items[item_id]}")
        round_index += 1

    return order, allocation, picks


def print_result(order, allocation, items):
    print("\n===== Allocation =====")
    print("Picking order: " + " -> ".join(order))
    for user, item_ids in allocation.items():
        if not item_ids:
            print(f"{user}: none")
            continue
        received = ", ".join(f"{item_id}: {items[item_id]}" for item_id in item_ids)
        print(f"{user}: {received}")


def favorite_item(row, remaining):
    """Highest value still available. Ties keep the lowest item index."""
    return max(remaining, key=lambda item: (row[item], -item))


def _as_index(value, limit, label):
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{label} must be an integer.")
    if value < 0 or value >= limit:
        raise ValueError(f"{label} is out of range.")
    return value


def _validate_matrix(values):
    if not isinstance(values, list) or not values or not values[0]:
        raise ValueError("Need at least one user and one item.")
    width = len(values[0])
    if len(values) > 8 or width > 12:
        raise ValueError("This instance is too large.")
    for row in values:
        if not isinstance(row, list) or len(row) != width:
            raise ValueError("Every user must value every item.")
        for value in row:
            if isinstance(value, bool) or not isinstance(value, int):
                raise ValueError("Values must be non-negative integers.")
            if value < 0 or value > U64_MAX:
                raise ValueError("Enter a non-negative integer up to 2^64 - 1.")


def _describe_prefix(valuations, picks):
    remaining = set(range(len(valuations[0])))
    described = []
    for user, item in picks:
        if item not in remaining:
            raise ValueError("The same item was picked twice.")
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


def _encode_fairness(report, large):
    pairs = []
    for record in report["envy"]:
        pairs.append(
            {
                "from": record["user"],
                "to": record["other"],
                "own": str(record["own"]),
                "other": str(record["their"]),
                "witness": -1 if record["item"] is None else record["item"],
                "witnessValue": "0" if record["removed_value"] is None else str(record["removed_value"]),
                "after": str(record["rest"]),
                "repaired": bool(record["cleared"]),
            }
        )
    pareto = report["pareto"]
    return {
        "ef": report["ef"],
        "ef1": report["ef1"],
        "pairs": pairs,
        "pareto": {
            "checked": bool(pareto["checked"]),
            "optimal": pareto["optimal"],
            "compared": pareto["compared"],
            "assignment": pareto["assignment"],
            "reason": "This instance has more than 5000000 allocations." if large else None,
        },
    }


def replay(payload):
    """Replay a given order and picks, or fill remaining turns with favorites.

    The favorite test matches the interactive loop: a pick is a favorite when
    no remaining item is strictly more valuable. Automatic picks break ties
    toward the lowest item index.
    """
    if not isinstance(payload, dict):
        raise ValueError("Expected a JSON object.")
    values = payload.get("values")
    _validate_matrix(values)
    user_count = len(values)
    item_count = len(values[0])
    order = payload.get("order")
    if not isinstance(order, list) or sorted(order) != list(range(user_count)):
        raise ValueError("Order must list each user once.")
    mode = payload.get("mode") or "check"
    if mode not in ("check", "step", "all"):
        raise ValueError("Mode must be check, step, or all.")
    raw_picks = payload.get("picks") or []
    if not isinstance(raw_picks, list):
        raise ValueError("Picks must be a list.")
    sequence = []
    seen = set()
    for raw in raw_picks:
        if not isinstance(raw, dict):
            raise ValueError("Each pick needs a user and an item.")
        user = _as_index(raw.get("user"), user_count, "User")
        item = _as_index(raw.get("item"), item_count, "Item")
        if user != order[len(sequence) % user_count]:
            raise ValueError("Pick is out of turn.")
        if item in seen:
            raise ValueError("The same item was picked twice.")
        seen.add(item)
        sequence.append(item)
    if mode == "step":
        if len(sequence) >= item_count:
            raise ValueError("Every item has already been picked.")
        user = order[len(sequence) % user_count]
        sequence.append(favorite_item(values[user], set(range(item_count)) - seen))
    elif mode == "all":
        while len(sequence) < item_count:
            user = order[len(sequence) % user_count]
            taken = set(sequence)
            sequence.append(favorite_item(values[user], set(range(item_count)) - taken))

    pairs = [(order[index % user_count], item) for index, item in enumerate(sequence)]
    complete = len(sequence) == item_count
    if complete:
        described = describe_picks(values, pairs)
    else:
        described = _describe_prefix(values, pairs)
    utilities = [0] * user_count
    for user, item in pairs:
        utilities[user] += values[user][item]
    fairness = None
    if complete:
        large = allocation_is_large(user_count, item_count)
        fairness = _encode_fairness(assess(values, _assignment(item_count, pairs)), large)
    return {
        "picks": [{"user": user, "item": item} for user, item in pairs],
        "described": described,
        "utilities": [str(value) for value in utilities],
        "complete": complete,
        "fairness": fairness,
    }


def _assignment(item_count, pairs):
    assignment = [0] * item_count
    for user, item in pairs:
        assignment[item] = user
    return assignment


def main_json():
    configure_stdio()
    try:
        result = replay(json.load(sys.stdin))
    except Exception as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)
    print(json.dumps(result, ensure_ascii=False))


def allocation_is_large(user_count, item_count):
    leaves = 1
    limit = 5_000_000
    for _ in range(item_count):
        if leaves > limit // user_count:
            return True
        leaves *= user_count
    return False


def main():
    configure_stdio()
    users = read_users()
    items = read_items()
    print_item_list(items)
    valuations = read_valuations(users, items)
    order, allocation, picks = round_robin(users, items, valuations)
    print_result(order, allocation, items)
    item_names = [items[item_id] for item_id in range(1, len(items) + 1)]
    print_picking_check(users, item_names, valuations, picks)
    assignment = [0] * len(item_names)
    for user_index, item_index in picks:
        assignment[item_index] = user_index
    large = allocation_is_large(len(users), len(item_names))
    print_fairness(
        users,
        item_names,
        valuations,
        assignment,
        check_pareto=not large,
        skip_reason=(
            "This instance has more than 5000000 allocations." if large else None
        ),
    )


if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "--json":
        main_json()
    elif len(sys.argv) == 1:
        main()
    else:
        print("Usage: round_robin.py [--json]")
        raise SystemExit(1)
