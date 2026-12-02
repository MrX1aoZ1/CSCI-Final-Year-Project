"""Independent brute-force check of the MNW search in mnw.py.

Every item is given to one user. Valuations are additive and non-negative.
The MNW rule maximizes the number of users with positive utility and, subject
to that, the product of those positive utilities. When every allocation leaves
somebody at zero, the product over all users is zero; the rule then keeps as
many users as possible and maximizes the product of the rest. For a fixed set
of users this is the Maximum Nash Welfare order.

mnw.py also breaks ties. It keeps the maximum-sum greedy allocation when that
allocation is optimal. Otherwise it keeps the first optimal allocation in
depth-first order: items from left to right, and for each item the users from
first to last. An equal Nash key does not replace the allocation already
stored. Pruning uses an optimistic bound and must not change that result.

This program does not use mnw.nash_key, the depth-first search, or the pruning
bound. It lists every allocation with its own loop. Run:

    python mnw_verify.py
    python mnw_verify.py --benchmark
    python mnw_verify.py --values "5,5,5;1,1,1"
"""

import argparse
import os
import random
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from fairness import assess
from mnw import Solver


DEFAULT_LIMIT = 2_000_000
BENCHMARK_LIMIT = 5_000_000
PARETO_LIMIT = 100_000

# (users, items, high, zero_probability, trials, kind)
RANDOM_PLAN = (
    (1, 8, 9, 0.0, 5, "uniform"),
    (2, 1, 9, 0.0, 5, "uniform"),
    (2, 8, 6, 0.0, 12, "uniform"),
    (2, 10, 4, 0.35, 6, "uniform"),
    (2, 12, 3, 0.5, 3, "uniform"),
    (2, 10, 1, 0.0, 4, "binary"),
    (3, 6, 7, 0.0, 10, "uniform"),
    (3, 7, 5, 0.45, 6, "uniform"),
    (3, 8, 4, 0.65, 3, "uniform"),
    (4, 5, 6, 0.0, 6, "uniform"),
    (4, 6, 5, 0.5, 4, "uniform"),
    (4, 7, 3, 0.25, 2, "uniform"),
    (5, 4, 8, 0.2, 6, "uniform"),
    (5, 5, 4, 0.55, 3, "uniform"),
    (2, 6, 5, 0.0, 6, "scaled"),
    (3, 5, 4, 0.0, 6, "scaled"),
    (4, 4, 3, 0.0, 4, "scaled"),
)


class VerificationError(Exception):
    pass


def nash_key(utilities):
    """Return (positive users, product of those utilities)."""
    count = 0
    product = 1
    for utility in utilities:
        if utility > 0:
            count += 1
            product *= utility
    if count == 0:
        product = 0
    return count, product


def utilities_of(valuations, assignment):
    utilities = [0] * len(valuations)
    for item, user in enumerate(assignment):
        utilities[user] += valuations[user][item]
    return utilities


def greedy_assignment(valuations):
    """Give each item to a user who values it most. Ties keep the smaller index."""
    user_count = len(valuations)
    assignment = [0] * len(valuations[0])
    for item in range(len(assignment)):
        best_user = 0
        best_value = valuations[0][item]
        for user in range(1, user_count):
            if valuations[user][item] > best_value:
                best_value = valuations[user][item]
                best_user = user
        assignment[item] = best_user
    return assignment


def iter_assignments(user_count, item_count):
    """Yield every assignment in the same order as mnw.py's depth-first search.

    The last item changes first. User 0 is tried before user 1.
    """
    assignment = [0] * item_count
    while True:
        yield tuple(assignment)
        for item in range(item_count - 1, -1, -1):
            if assignment[item] + 1 < user_count:
                assignment[item] += 1
                break
            assignment[item] = 0
        else:
            return


def full_search_nodes(user_count, item_count):
    """Nodes in the unpruned recursion, including the root and the leaves."""
    if user_count == 1:
        return item_count + 1
    nodes = 0
    level = 1
    for _ in range(item_count + 1):
        nodes += level
        level *= user_count
    return nodes


def validate(valuations):
    if not valuations or not valuations[0]:
        raise VerificationError("Need at least one user and one item.")
    if len(valuations) > 12 or len(valuations[0]) > 16:
        raise VerificationError(
            "This verifier lists every allocation. Keep to at most 12 users and 16 items."
        )
    width = len(valuations[0])
    for row in valuations:
        if len(row) != width:
            raise VerificationError("Every user must value every item.")
        for value in row:
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise VerificationError("Valuations must be non-negative integers.")


def allocation_total(valuations):
    return len(valuations) ** len(valuations[0])


def brute_force(valuations):
    """Best MNW allocation under the same tie-break as mnw.py."""
    validate(valuations)
    user_count = len(valuations)
    item_count = len(valuations[0])
    best_key = (-1, 0)
    lex_assignment = None
    optima = 0
    seen = 0
    for assignment in iter_assignments(user_count, item_count):
        seen += 1
        key = nash_key(utilities_of(valuations, assignment))
        if key > best_key:
            best_key = key
            lex_assignment = assignment
            optima = 1
        elif key == best_key:
            optima += 1
    if seen != user_count**item_count:
        raise VerificationError("Enumeration did not visit every allocation.")

    greedy = tuple(greedy_assignment(valuations))
    if nash_key(utilities_of(valuations, greedy)) == best_key:
        chosen = greedy
        origin = "greedy"
    else:
        chosen = lex_assignment
        origin = "lexicographic"
    return {
        "assignment": list(chosen),
        "utilities": utilities_of(valuations, chosen),
        "key": best_key,
        "optima": optima,
        "origin": origin,
        "allocations": seen,
    }


def run_solver(valuations, prune):
    try:
        solver = Solver(valuations, prune)
        solver.search(0)
        return solver.outcome()
    except SystemExit as exc:
        raise VerificationError(
            "mnw.py stopped before finishing the search. "
            "It rejects a sum or product that does not fit in 128 bits."
        ) from exc


def encode_values(valuations):
    return ";".join(",".join(str(value) for value in row) for row in valuations)


def format_assignment(assignment):
    return " ".join(str(user) for user in assignment)


def format_key(key):
    return f"({key[0]}, {key[1]})"


def rerun_line(valuations):
    return f'Re-run: python mnw_verify.py --values "{encode_values(valuations)}"'


def describe(valuations, assignment, key):
    utilities = utilities_of(valuations, assignment)
    return (
        f"assignment {format_assignment(assignment)}\n"
        f"utilities {' '.join(str(value) for value in utilities)}\n"
        f"key {format_key(key)}"
    )


def check_outcome(valuations, outcome, found, label, prune):
    mode = "pruned" if prune else "full"
    assignment = list(outcome["assignment"])
    utilities = utilities_of(valuations, assignment)
    key = nash_key(utilities)
    reported = (outcome["positive"], outcome["product"])
    if list(outcome["utilities"]) != utilities or reported != key:
        raise VerificationError(
            f"{label}: the {mode} search reported a Nash key that does not match its allocation.\n"
            f"{describe(valuations, assignment, key)}\n"
            f"reported key {format_key(reported)}\n"
            f"{rerun_line(valuations)}"
        )
    if key != found["key"]:
        raise VerificationError(
            f"{label}: the {mode} search is not an MNW allocation.\n"
            f"values {encode_values(valuations)}\n"
            f"brute force ({found['origin']}):\n{describe(valuations, found['assignment'], found['key'])}\n"
            f"solver:\n{describe(valuations, assignment, key)}\n"
            f"{rerun_line(valuations)}"
        )
    if assignment != found["assignment"]:
        raise VerificationError(
            f"{label}: the {mode} search is MNW-optimal, but the tie-break differs.\n"
            f"Both keys are {format_key(key)}.\n"
            f"expected ({found['origin']}): {format_assignment(found['assignment'])}\n"
            f"solver: {format_assignment(assignment)}\n"
            f"{rerun_line(valuations)}"
        )
    full_nodes = full_search_nodes(len(valuations), len(valuations[0]))
    if not prune and outcome["nodes"] != full_nodes:
        raise VerificationError(
            f"{label}: the full search visited {outcome['nodes']} nodes, expected {full_nodes}."
        )
    if prune and (outcome["nodes"] < 1 or outcome["nodes"] > full_nodes):
        raise VerificationError(
            f"{label}: the pruned search visited {outcome['nodes']} nodes; "
            f"the full tree has {full_nodes}."
        )
    return outcome["nodes"]


def check_fairness(valuations, found, label, pareto_limit):
    check_pareto = found["allocations"] <= pareto_limit
    report = assess(valuations, found["assignment"], check_pareto=check_pareto)
    if not report["ef1"]:
        raise VerificationError(
            f"{label}: this MNW allocation is not EF1.\n"
            f"{describe(valuations, found['assignment'], found['key'])}\n"
            f"{rerun_line(valuations)}"
        )
    pareto = report["pareto"]
    if pareto["checked"] and not pareto["optimal"]:
        raise VerificationError(
            f"{label}: this MNW allocation is not Pareto optimal.\n"
            f"A dominating assignment is {format_assignment(pareto['assignment'])}.\n"
            f"{rerun_line(valuations)}"
        )
    return pareto["checked"]


def check_anchor_arithmetic(anchor):
    utilities = utilities_of(anchor["values"], anchor["assignment"])
    if utilities != list(anchor["utilities"]):
        raise VerificationError(
            f"{anchor['name']}: the hand-checked utilities do not match that assignment.\n"
            f"computed {' '.join(str(value) for value in utilities)}"
        )
    if nash_key(utilities) != tuple(anchor["key"]):
        raise VerificationError(
            f"{anchor['name']}: the hand-checked Nash key does not match those utilities.\n"
            f"computed {format_key(nash_key(utilities))}"
        )


def check_instance(valuations, label, expect=None, allocation_limit=DEFAULT_LIMIT, pareto_limit=PARETO_LIMIT):
    validate(valuations)
    total = allocation_total(valuations)
    if total > allocation_limit:
        raise VerificationError(
            f"{label} has {total} allocations, above the limit of {allocation_limit}."
        )
    if expect is not None:
        check_anchor_arithmetic(expect)
    found = brute_force(valuations)
    if expect is not None:
        if (
            found["assignment"] != list(expect["assignment"])
            or found["key"] != tuple(expect["key"])
            or found["optima"] != expect["optima"]
            or found["origin"] != expect["origin"]
        ):
            raise VerificationError(
                f"{anchor_name(expect)}: the enumerator disagrees with the hand-checked answer.\n"
                f"hand assignment {format_assignment(expect['assignment'])}, "
                f"key {format_key(expect['key'])}, optima {expect['optima']}, {expect['origin']}\n"
                f"enumerator assignment {format_assignment(found['assignment'])}, "
                f"key {format_key(found['key'])}, optima {found['optima']}, {found['origin']}"
            )
    full_nodes = check_outcome(valuations, run_solver(valuations, False), found, label, False)
    pruned_nodes = check_outcome(valuations, run_solver(valuations, True), found, label, True)
    pareto_checked = check_fairness(valuations, found, label, pareto_limit)
    return {
        "found": found,
        "full_nodes": full_nodes,
        "pruned_nodes": pruned_nodes,
        "pareto_checked": pareto_checked,
    }


def anchor_name(anchor):
    return anchor["name"]


def check_definitions():
    order = list(iter_assignments(2, 3))
    expected_order = [
        (0, 0, 0),
        (0, 0, 1),
        (0, 1, 0),
        (0, 1, 1),
        (1, 0, 0),
        (1, 0, 1),
        (1, 1, 0),
        (1, 1, 1),
    ]
    if order != expected_order:
        raise VerificationError("Assignment order is not the depth-first order used by mnw.py.")
    if list(iter_assignments(1, 3)) != [(0, 0, 0)]:
        raise VerificationError("One user should have one allocation.")
    if list(iter_assignments(3, 1)) != [(0,), (1,), (2,)]:
        raise VerificationError("One item should try users from first to last.")
    if full_search_nodes(2, 1) != 3 or full_search_nodes(2, 2) != 7:
        raise VerificationError("Full-search node count does not match the recursion tree.")
    if full_search_nodes(1, 4) != 5 or full_search_nodes(3, 2) != 13:
        raise VerificationError("Full-search node count does not match the recursion tree.")
    if nash_key([15, 0]) != (1, 15) or nash_key([10, 1]) != (2, 10):
        raise VerificationError("Nash key did not drop zero utilities.")
    if not nash_key([15, 0]) < nash_key([10, 1]):
        raise VerificationError("More positive agents must beat a larger product of fewer agents.")
    if nash_key([0, 0]) != (0, 0):
        raise VerificationError("When nobody is positive, the product is zero.")
    if nash_key([2, 0, 4]) != (2, 8):
        raise VerificationError("A zero in the middle must be left out of the product.")
    if nash_key([6, 6]) != nash_key([4, 9]) or nash_key([6, 6]) != (2, 36):
        raise VerificationError("Equal products of the same support must tie.")
    if not nash_key([5, 2]) > nash_key([9, 1]):
        raise VerificationError("Within the same support, the larger product must win.")
    if greedy_assignment([[1, 4], [3, 4]]) != [1, 0]:
        raise VerificationError("A greedy tie must keep the smaller user index.")


def anchors():
    balanced = [[1] * 10, [1] * 10]
    return [
        {
            "name": "zero",
            "values": [[0]],
            "assignment": [0],
            "utilities": [0],
            "key": (0, 0),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "one-item",
            "values": [[7]],
            "assignment": [0],
            "utilities": [7],
            "key": (1, 7),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "only-second-user",
            "values": [[0], [5]],
            "assignment": [1],
            "utilities": [0, 5],
            "key": (1, 5),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "all-zero",
            "values": [[0, 0], [0, 0]],
            "assignment": [0, 0],
            "utilities": [0, 0],
            "key": (0, 0),
            "optima": 4,
            "origin": "greedy",
        },
        {
            "name": "diagonal",
            "values": [[1, 0], [0, 1]],
            "assignment": [0, 1],
            "utilities": [1, 1],
            "key": (2, 1),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "dead-item",
            "values": [[4, 0], [1, 0]],
            "assignment": [0, 0],
            "utilities": [4, 0],
            "key": (1, 4),
            "optima": 2,
            "origin": "greedy",
        },
        {
            "name": "worthless-extras",
            "values": [[5, 0, 0], [1, 0, 0]],
            "assignment": [0, 0, 0],
            "utilities": [5, 0],
            "key": (1, 5),
            "optima": 4,
            "origin": "greedy",
        },
        {
            "name": "only-last-user",
            "values": [[0, 0, 0], [0, 0, 0], [4, 5, 6]],
            "assignment": [2, 2, 2],
            "utilities": [0, 0, 15],
            "key": (1, 15),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "identical",
            "values": [[1, 1, 1], [1, 1, 1]],
            "assignment": [0, 0, 1],
            "utilities": [2, 1],
            "key": (2, 2),
            "optima": 6,
            "origin": "lexicographic",
        },
        {
            "name": "even-split",
            "values": [[2, 3], [2, 3]],
            "assignment": [0, 1],
            "utilities": [2, 3],
            "key": (2, 6),
            "optima": 2,
            "origin": "lexicographic",
        },
        {
            "name": "scaled",
            "values": [[1, 1], [2, 2]],
            "assignment": [0, 1],
            "utilities": [1, 2],
            "key": (2, 2),
            "optima": 2,
            "origin": "lexicographic",
        },
        {
            "name": "balanced",
            "values": balanced,
            "assignment": [0, 0, 0, 0, 0, 1, 1, 1, 1, 1],
            "utilities": [5, 5],
            "key": (2, 25),
            "optima": 252,
            "origin": "lexicographic",
        },
        # Product 15 with one positive agent loses to product 10 with two.
        {
            "name": "preset-lex",
            "values": [[5, 5, 5], [1, 1, 1]],
            "assignment": [0, 0, 1],
            "utilities": [10, 1],
            "key": (2, 10),
            "optima": 6,
            "origin": "lexicographic",
        },
        {
            "name": "preset-rescue",
            "values": [[6, 5, 5], [5, 1, 1]],
            "assignment": [1, 0, 0],
            "utilities": [10, 5],
            "key": (2, 50),
            "optima": 1,
            "origin": "lexicographic",
        },
        {
            "name": "preset-ef1",
            "values": [[3, 2, 2], [0, 5, 5]],
            "assignment": [0, 1, 1],
            "utilities": [3, 10],
            "key": (2, 30),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "preset-three",
            "values": [[9, 1, 2], [1, 9, 2], [8, 8, 1]],
            "assignment": [0, 2, 1],
            "utilities": [9, 2, 8],
            "key": (3, 144),
            "optima": 2,
            "origin": "lexicographic",
        },
        {
            "name": "preset-swap",
            "values": [[5, 9, 1], [0, 4, 4], [0, 4, 4]],
            "assignment": [0, 1, 2],
            "utilities": [5, 4, 4],
            "key": (3, 80),
            "optima": 2,
            "origin": "lexicographic",
        },
        # Greedy reaches product 36 with two positive agents. The optimum has
        # product 24 with three. On the winning branch the optimistic product
        # ties 36, so a prune that ignores the agent count cuts off the answer.
        {
            "name": "support-first",
            "values": [[3, 3, 3, 3], [4, 0, 0, 0], [0, 0, 0, 1]],
            "assignment": [1, 0, 0, 2],
            "utilities": [6, 4, 1],
            "key": (3, 24),
            "optima": 1,
            "origin": "lexicographic",
        },
        # Three allocations share the optimal key. Greedy is not the first.
        {
            "name": "greedy-tie",
            "values": [[2, 8, 4], [4, 8, 0]],
            "assignment": [1, 0, 0],
            "utilities": [12, 4],
            "key": (2, 48),
            "optima": 3,
            "origin": "greedy",
        },
        {
            "name": "crowded",
            "values": [[5, 1], [4, 5], [3, 4]],
            "assignment": [0, 1],
            "utilities": [5, 5, 0],
            "key": (2, 25),
            "optima": 1,
            "origin": "greedy",
        },
        {
            "name": "spread-three",
            "values": [[100, 100, 100], [1, 1, 1], [1, 1, 1]],
            "assignment": [0, 1, 2],
            "utilities": [100, 1, 1],
            "key": (3, 100),
            "optima": 6,
            "origin": "lexicographic",
        },
        {
            "name": "leave-one-out",
            "values": [[10, 10], [1, 1], [1, 1]],
            "assignment": [0, 1],
            "utilities": [10, 1, 0],
            "key": (2, 10),
            "optima": 4,
            "origin": "lexicographic",
        },
    ]


def random_values(rng, users, items, high, zero_probability):
    table = []
    for _ in range(users):
        row = []
        for _ in range(items):
            if rng.random() < zero_probability:
                row.append(0)
            else:
                row.append(rng.randint(0, high))
        table.append(row)
    return table


def scaled_values(rng, users, items, high):
    base = [rng.randint(1, high) for _ in range(items)]
    return [[(user + 1) * value for value in base] for user in range(users)]


def formula_values(users, items):
    """Same family as mnw.py --benchmark: v[i][j] = (3 * i + 5 * j + 7) mod 10."""
    return [
        [(user * 3 + item * 5 + 7) % 10 for item in range(items)]
        for user in range(users)
    ]


def iter_random(rng):
    for users, items, high, zero_probability, trials, kind in RANDOM_PLAN:
        for index in range(1, trials + 1):
            if kind == "scaled":
                values = scaled_values(rng, users, items, high)
            else:
                values = random_values(rng, users, items, high, zero_probability)
            yield f"random {users}x{items} {kind} #{index}", values


def line_for(name, record):
    found = record["found"]
    return (
        f"{name}: {found['origin']}, "
        f"assignment {format_assignment(found['assignment'])}, "
        f"key {format_key(found['key'])}, "
        f"optima {found['optima']}, "
        f"nodes {record['pruned_nodes']}/{record['full_nodes']}"
    )


def run_suite(seed, include_benchmark, allocation_limit):
    print("Hand-checked instances", flush=True)
    stats = {
        "instances": 0,
        "allocations": 0,
        "full_nodes": 0,
        "pruned_nodes": 0,
        "pareto": 0,
    }
    for anchor in anchors():
        record = check_instance(
            anchor["values"],
            anchor["name"],
            expect=anchor,
            allocation_limit=allocation_limit,
        )
        print(line_for(anchor["name"], record), flush=True)
        remember(stats, anchor["name"], record)

    print("Random instances", flush=True)
    rng = random.Random(seed)
    random_count = 0
    for label, values in iter_random(rng):
        record = check_instance(values, label, allocation_limit=allocation_limit)
        remember(stats, label, record)
        random_count += 1
    print(
        f"Random: {random_count} instances, {stats['random_allocations']} allocations, seed {seed}.",
        flush=True,
    )

    for users, items in ((3, 8), (4, 8)):
        label = f"formula-{users}x{items}"
        values = formula_values(users, items)
        print(f"Checking {label}", flush=True)
        record = check_instance(values, label, allocation_limit=allocation_limit)
        print(line_for(label, record), flush=True)
        remember(stats, label, record)

    if include_benchmark:
        label = "benchmark-4x11"
        values = formula_values(4, 11)
        print(f"Checking {label}", flush=True)
        record = check_instance(values, label, allocation_limit=allocation_limit)
        print(line_for(label, record), flush=True)
        remember(stats, label, record)

    print(
        f"Checked {stats['instances']} instances, {stats['allocations']} allocations.",
        flush=True,
    )
    print(
        f"Search nodes: full {stats['full_nodes']}, pruned {stats['pruned_nodes']}.",
        flush=True,
    )
    print(
        f"Fairness: EF1 on every instance; Pareto optimality on {stats['pareto']} instances.",
        flush=True,
    )


def remember(stats, name, record):
    stats["instances"] += 1
    stats["allocations"] += record["found"]["allocations"]
    stats["full_nodes"] += record["full_nodes"]
    stats["pruned_nodes"] += record["pruned_nodes"]
    if record["pareto_checked"]:
        stats["pareto"] += 1
    if name.startswith("random"):
        stats["random_allocations"] = stats.get("random_allocations", 0) + record["found"]["allocations"]



def parse_values(text):
    rows = []
    for raw_row in text.split(";"):
        row = []
        if not raw_row.strip():
            raise VerificationError('Use rows separated by ";", for example 5,5,5;1,1,1.')
        for raw_value in raw_row.split(","):
            piece = raw_value.strip()
            if not piece.isdigit():
                raise VerificationError(
                    "Use non-negative integers, for example 5,5,5;1,1,1."
                )
            row.append(int(piece))
        rows.append(row)
    return rows


def print_single(record):
    found = record["found"]
    print(f"assignment: {format_assignment(found['assignment'])}")
    print(f"utilities: {' '.join(str(value) for value in found['utilities'])}")
    print(f"positive agents: {found['key'][0]}")
    print(f"Nash product: {found['key'][1]}")
    print(f"optimal allocations: {found['optima']}")
    print(f"tie-break: {found['origin']}")
    print(f"full search nodes: {record['full_nodes']}")
    print(f"pruned search nodes: {record['pruned_nodes']}")
    print("EF1: yes")
    if record["pareto_checked"]:
        print("Pareto optimal: yes")
    else:
        print("Pareto optimal: not checked; this instance is above the Pareto limit.")
    print("mnw.py matches this allocation with and without pruning.")


def parse_args(argv):
    parser = argparse.ArgumentParser(
        description="Check mnw.py against an independent enumeration of every allocation."
    )
    parser.add_argument(
        "--values",
        help='One table. Rows are separated by ";". Example: 5,5,5;1,1,1',
    )
    parser.add_argument(
        "--benchmark",
        action="store_true",
        help="Also check the 4-user, 11-item benchmark instance from mnw.py.",
    )
    parser.add_argument("--seed", type=int, default=1)
    return parser.parse_args(argv)


def main(argv):
    args = parse_args(argv)
    started = time.perf_counter()
    try:
        check_definitions()
        print("Brute-force MNW verifier")
        print("Rule: maximize (positive agents, product of those utilities).")
        print("Tie-break: keep the greedy allocation when it is optimal;")
        print("otherwise keep the first optimal allocation in depth-first order.")
        print()
        if args.values:
            valuations = parse_values(args.values)
            limit = BENCHMARK_LIMIT if args.benchmark else DEFAULT_LIMIT
            record = check_instance(valuations, "input", allocation_limit=limit)
            print_single(record)
        else:
            limit = BENCHMARK_LIMIT if args.benchmark else DEFAULT_LIMIT
            run_suite(args.seed, args.benchmark, limit)
    except VerificationError as error:
        print(error)
        return 1
    elapsed = time.perf_counter() - started
    print(f"Time: {elapsed:.2f} s")
    if args.values:
        print("Result: mnw.py matches the brute-force MNW optimum on this instance.")
    else:
        print("Result: mnw.py matches the brute-force MNW optimum on every checked instance.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
