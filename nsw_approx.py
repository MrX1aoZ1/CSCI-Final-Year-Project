"""2-approximate Maximum Nash Welfare.

Garg and McGlaughlin, IJCAI 2019. For additive non-negative valuations the
allocation is a 2-approximation to maximum Nash welfare, and it is
proportional up to one good (Prop-1), 1/(2n)-MMS, and Pareto optimal.

Two phases, both from that paper and from Cole and Gkatzelis, STOC 2015:

1. Compute a spending-restricted equilibrium. Each agent has a budget of 1
   and buys only maximum bang-per-buck goods. Money spent on any one good
   is at most 1. Prices are raised from a low start, one power of two at a
   time, until every positive-value agent has spent that budget.
2. Turn the spending forest into an integral allocation: give away leaves
   and cheap goods, cut extra buyers off expensive goods, drop one agent
   per remaining tree who already meets Prop-1, and match the rest.

Run ``python nsw_approx.py --check`` to verify the guarantees on small
instances. ``--json`` reads {"values": ...} from stdin and prints one
object; the website uses it when exact MNW runs out of time. With no
arguments the prompts match mnw.py.

The market phase stops once the spending graph has stopped changing and
every good's money is within Delta of min(1, price), with Delta <= 2^{-24},
or after O(m log V) halvings, whichever comes first. Rounding then follows
the integral steps exactly. ``--check`` compares the result with the
guarantees instead of trusting the stopping rule alone.
"""

from collections import defaultdict, deque
from fractions import Fraction
import json
import math
import sys
import time

from fairness import assess, print_fairness
from mnw import (
    allocation_is_large,
    configure_stdio,
    fail,
    print_item_list,
    read_items,
    read_users,
    read_valuations,
)


def approximate(valuations):
    """Allocate each item to one user.

    ``valuations[user][item]`` is a non-negative integer. The result's
    ``assignment`` lists the owner of each item.
    """
    values = _validate(valuations)
    prices, spending, cleared = spending_restricted_equilibrium(values)
    assignment = round_equilibrium(values, prices, spending)
    utilities = _utilities(values, assignment)
    return {
        "assignment": assignment,
        "utilities": utilities,
        "prop1": is_prop1(values, assignment),
        "cleared": cleared,
        "prices": prices,
        "spending": spending,
    }


def spending_restricted_equilibrium(valuations):
    """Return prices, spending, and whether every positive agent spent 1."""
    values = _validate(valuations)
    user_count = len(values)
    item_count = len(values[0])
    prices = _initial_prices(values)
    delta = _initial_delta(item_count)
    rounds = _halving_budget(values)
    spending = [[Fraction(0) for _ in range(item_count)] for _ in range(user_count)]
    cleared = False
    stable = 0
    previous = None
    for _ in range(rounds + 1):
        prices, spending, cleared = _price_increase(values, prices, delta)
        if not cleared:
            break
        support = _support(spending)
        gap = _money_gap(prices, spending)
        near_cut = _near_rounding_cut(prices, delta)
        if support == previous and gap <= delta and not near_cut:
            stable += 1
        else:
            stable = 0
        previous = support
        if stable >= item_count and delta <= Fraction(1, 2**24):
            break
        delta /= 2
    return prices, spending, cleared


def round_equilibrium(valuations, prices, spending):
    """Round one spending-restricted equilibrium to an integral allocation."""
    values = _validate(valuations)
    user_count = len(values)
    item_count = len(values[0])
    prices = [Fraction(price) for price in prices]
    spend = [
        [Fraction(spending[user][item]) for item in range(item_count)]
        for user in range(user_count)
    ]
    _cancel_cycles(spend)
    scaled = _scale_to_prices(values, prices)
    parent_agent, child_agents = _orient_forest(spend)
    assignment = [None] * item_count

    for item in range(item_count):
        if parent_agent[item] is None or child_agents[item]:
            continue
        assignment[item] = parent_agent[item]

    for item in range(item_count):
        if assignment[item] is not None or parent_agent[item] is None:
            continue
        if prices[item] >= Fraction(1, 2):
            continue
        assignment[item] = parent_agent[item]
        child_agents[item] = []

    for item in range(item_count):
        if assignment[item] is not None or len(child_agents[item]) < 2:
            continue
        ranked = sorted(
            child_agents[item],
            key=lambda user: (-spend[user][item], user),
        )
        child_agents[item] = [ranked[0]]

    links = [[] for _ in range(user_count)]
    for item in range(item_count):
        if assignment[item] is not None or parent_agent[item] is None:
            continue
        if len(child_agents[item]) != 1:
            assignment[item] = parent_agent[item]
            continue
        owner = parent_agent[item]
        child = child_agents[item][0]
        links[owner].append((child, item))
        links[child].append((owner, item))

    seen = [False] * user_count
    for start in range(user_count):
        if seen[start] or not links[start]:
            continue
        component = []
        stack = [start]
        seen[start] = True
        while stack:
            user = stack.pop()
            component.append(user)
            for other, _item in links[user]:
                if not seen[other]:
                    seen[other] = True
                    stack.append(other)
        _match_tree(component, links, scaled, assignment)

    for item in range(item_count):
        if assignment[item] is not None:
            continue
        assignment[item] = max(
            range(user_count),
            key=lambda user: (values[user][item], -user),
        )
    return assignment


def is_prop1(valuations, assignment):
    """Each user reaches a 1/n share after adding one missing item."""
    values = _validate(valuations)
    user_count = len(values)
    for user, row in enumerate(values):
        owned = sum(row[item] for item, owner in enumerate(assignment) if owner == user)
        missing = [row[item] for item, owner in enumerate(assignment) if owner != user]
        extra = max(missing) if missing else 0
        if Fraction(owned + extra) < Fraction(sum(row), user_count):
            return False
    return True


def _price_increase(values, prices, delta, event_limit=20000):
    user_count = len(values)
    budgets = [Fraction(1 if any(value > 0 for value in row) else 0) for row in values]
    prices = prices[:]
    spending = [[Fraction(0) for _ in row] for row in values]
    for _ in range(event_limit):
        spending = _delta_allocation(values, prices, delta, budgets)
        origin = _surplus_user(spending, budgets)
        if origin is None:
            return prices, spending, True
        region = _reachable_items(origin, values, prices, spending)
        if not region:
            return prices, spending, False
        alpha = _next_alpha(values, prices, region, delta)
        if alpha is None:
            return prices, spending, False
        for item in region:
            prices[item] *= alpha
    raise RuntimeError("Price ascent did not finish.")


def _delta_allocation(values, prices, delta, budgets):
    user_count = len(values)
    item_count = len(values[0])
    scale = _exact_units(1, delta)
    mbb = _mbb_items(values, prices)
    source = 0
    sink = user_count + item_count + 1
    edges = []
    for user, budget in enumerate(budgets):
        units = _exact_units(budget, delta)
        if units:
            edges.append((source, 1 + user, units))
        for item in mbb[user]:
            edges.append((1 + user, 1 + user_count + item, scale))
    for item, price in enumerate(prices):
        units = _exact_units(_capacity(price, delta), delta)
        if units:
            edges.append((1 + user_count + item, sink, units))
    _total, initial, residual = _edmonds_karp(
        sink + 1, edges, source, sink
    )
    spending = [[Fraction(0) for _ in range(item_count)] for _ in range(user_count)]
    for user in range(user_count):
        for item in range(item_count):
            units = _edge_flow(
                initial,
                residual,
                1 + user,
                1 + user_count + item,
            )
            if units:
                spending[user][item] = Fraction(units, scale)
    return spending


def _capacity(price, delta):
    if price >= 1:
        return Fraction(1)
    quot = price / delta
    if quot.denominator == 1:
        return min(Fraction(1), price + delta)
    ceil_quot = quot.numerator // quot.denominator + 1
    return min(Fraction(1), delta * ceil_quot)


def _next_alpha(values, prices, region, delta):
    alpha = None
    region_set = set(region)

    def consider(candidate):
        nonlocal alpha
        if candidate is None or candidate <= 1:
            return
        if alpha is None or candidate < alpha:
            alpha = candidate

    for item in region:
        consider(_capacity_alpha(prices[item], delta))
    for row in values:
        best = None
        best_items = []
        outside = None
        for item, value in enumerate(row):
            if value <= 0 or prices[item] <= 0:
                continue
            bang = Fraction(value) / prices[item]
            if best is None or bang > best:
                best = bang
                best_items = [item]
            elif bang == best:
                best_items.append(item)
            if item not in region_set and (outside is None or bang > outside):
                outside = bang
        if best is None or any(item not in region_set for item in best_items):
            continue
        if outside is None or outside <= 0 or outside >= best:
            continue
        consider(best / outside)
    return alpha


def _capacity_alpha(price, delta):
    if price <= 0 or price >= 1 or _capacity(price, delta) >= 1:
        return None
    quot = price / delta
    if quot.denominator == 1:
        nxt = price + delta
    else:
        nxt = delta * (quot.numerator // quot.denominator + 1)
    if nxt > 1:
        nxt = Fraction(1)
    if nxt <= price or _capacity(nxt, delta) <= _capacity(price, delta):
        return None
    return nxt / price


def _reachable_items(origin, values, prices, spending):
    mbb = _mbb_items(values, prices)
    user_count = len(values)
    item_count = len(values[0])
    seen_user = [False] * user_count
    seen_item = [False] * item_count
    stack = [origin]
    seen_user[origin] = True
    while stack:
        user = stack.pop()
        items = set(mbb[user])
        items.update(item for item in range(item_count) if spending[user][item] > 0)
        for item in items:
            if seen_item[item]:
                continue
            seen_item[item] = True
            for other in range(user_count):
                if spending[other][item] > 0 and not seen_user[other]:
                    seen_user[other] = True
                    stack.append(other)
    return [item for item in range(item_count) if seen_item[item]]


def _mbb_items(values, prices):
    lists = []
    for row in values:
        best = None
        chosen = []
        for item, value in enumerate(row):
            if value <= 0 or prices[item] <= 0:
                continue
            bang = Fraction(value) / prices[item]
            if best is None or bang > best:
                best = bang
                chosen = [item]
            elif bang == best:
                chosen.append(item)
        lists.append(chosen)
    return lists


def _surplus_user(spending, budgets):
    for user, budget in enumerate(budgets):
        spent = sum(spending[user])
        if spent < budget:
            return user
    return None


def _orient_forest(spending):
    user_count = len(spending)
    item_count = len(spending[0])
    goods_of = [
        [item for item in range(item_count) if spending[user][item] > 0]
        for user in range(user_count)
    ]
    users_of = [
        [user for user in range(user_count) if spending[user][item] > 0]
        for item in range(item_count)
    ]
    parent_agent = [None] * item_count
    child_agents = [[] for _ in range(item_count)]
    seen_user = [False] * user_count
    seen_item = [False] * item_count
    for root in range(user_count):
        if seen_user[root] or not goods_of[root]:
            continue
        queue = deque([root])
        seen_user[root] = True
        while queue:
            user = queue.popleft()
            for item in goods_of[user]:
                if seen_item[item]:
                    continue
                seen_item[item] = True
                parent_agent[item] = user
                for other in users_of[item]:
                    if seen_user[other]:
                        continue
                    seen_user[other] = True
                    child_agents[item].append(other)
                    queue.append(other)
    return parent_agent, child_agents


def _match_tree(component, links, scaled, assignment):
    goods_of = [[] for _ in range(len(links))]
    for user in component:
        for _other, item in links[user]:
            goods_of[user].append(item)
    current = [Fraction(0) for _ in links]
    for item, owner in enumerate(assignment):
        if owner is not None:
            current[owner] += scaled[owner][item]
    order = sorted(component, key=lambda user: (-current[user], user))
    chosen = None
    for user in order:
        extra = max((scaled[user][item] for item in goods_of[user]), default=0)
        if current[user] + extra >= 1:
            chosen = user
            break
    if chosen is None:
        chosen = order[0]
    seen = {chosen}
    queue = deque([chosen])
    while queue:
        user = queue.popleft()
        for other, item in links[user]:
            if other in seen:
                continue
            seen.add(other)
            assignment[item] = other
            queue.append(other)


def _scale_to_prices(values, prices):
    scaled = []
    for row in values:
        bangs = [
            Fraction(value) / prices[item]
            for item, value in enumerate(row)
            if value > 0 and prices[item] > 0
        ]
        alpha = max(bangs) if bangs else Fraction(1)
        scaled.append([Fraction(value) / alpha for value in row])
    return scaled


def _cancel_cycles(spending):
    while True:
        cycle = _find_cycle(spending)
        if cycle is None:
            return
        epsilon = min(spending[user][item] for index, (user, item) in enumerate(cycle) if index % 2)
        for index, (user, item) in enumerate(cycle):
            if index % 2:
                spending[user][item] -= epsilon
            else:
                spending[user][item] += epsilon


def _find_cycle(spending):
    user_count = len(spending)
    item_count = len(spending[0])
    adjacent = defaultdict(list)
    for user in range(user_count):
        for item in range(item_count):
            if spending[user][item] <= 0:
                continue
            agent = ("a", user)
            good = ("g", item)
            adjacent[agent].append(good)
            adjacent[good].append(agent)
    color = {}
    parent = {}

    def walk(node, previous):
        color[node] = 1
        parent[node] = previous
        for nxt in adjacent[node]:
            if nxt == previous:
                continue
            if color.get(nxt) == 1:
                chain = [node]
                cursor = node
                while cursor != nxt:
                    cursor = parent[cursor]
                    chain.append(cursor)
                chain.reverse()
                return chain
            if nxt not in color:
                found = walk(nxt, node)
                if found:
                    return found
        color[node] = 2
        return None

    for node in list(adjacent):
        if node not in color:
            found = walk(node, None)
            if not found:
                continue
            edges = []
            for index, left in enumerate(found):
                right = found[(index + 1) % len(found)]
                if left[0] == "a":
                    edges.append((left[1], right[1]))
                else:
                    edges.append((right[1], left[1]))
            return edges
    return None


def _edmonds_karp(node_count, edges, source, sink):
    residual = [defaultdict(int) for _ in range(node_count)]
    initial = [defaultdict(int) for _ in range(node_count)]
    for start, end, cap in edges:
        if cap <= 0:
            continue
        residual[start][end] += cap
        initial[start][end] += cap
    total = 0
    while True:
        parent = [-1] * node_count
        parent[source] = source
        queue = deque([source])
        while queue and parent[sink] == -1:
            node = queue.popleft()
            for nxt, cap in residual[node].items():
                if cap > 0 and parent[nxt] == -1:
                    parent[nxt] = node
                    queue.append(nxt)
        if parent[sink] == -1:
            break
        node = sink
        bottleneck = None
        while node != source:
            previous = parent[node]
            cap = residual[previous][node]
            bottleneck = cap if bottleneck is None else min(bottleneck, cap)
            node = previous
        node = sink
        while node != source:
            previous = parent[node]
            residual[previous][node] -= bottleneck
            residual[node][previous] += bottleneck
            node = previous
        total += bottleneck
    return total, initial, residual


def _edge_flow(initial, residual, start, end):
    return initial[start][end] - residual[start][end]


def _initial_prices(values):
    prices = []
    for item in range(len(values[0])):
        best = Fraction(0)
        for row in values:
            total = sum(row)
            if total <= 0 or row[item] <= 0:
                continue
            best = max(best, Fraction(row[item], total))
        prices.append(best / 2)
    return prices


def _initial_delta(item_count):
    width = 1
    while width < 2 * max(item_count, 1):
        width *= 2
    return Fraction(1, width)


def _halving_budget(values):
    bits = 1
    for row in values:
        positive = [value for value in row if value > 0]
        if len(positive) < 2:
            continue
        ratio = max(positive) // min(positive)
        bits = max(bits, max(ratio, 1).bit_length())
    return 8 * len(values[0]) * bits + 4 * len(values[0])


def _exact_units(quantity, delta):
    if quantity <= 0:
        return 0
    quot = Fraction(quantity) / Fraction(delta)
    if quot.denominator != 1:
        raise RuntimeError("Spending capacity is not a multiple of Delta.")
    return quot.numerator


def _support(spending):
    return tuple(
        (user, item)
        for user, row in enumerate(spending)
        for item, amount in enumerate(row)
        if amount > 0
    )


def _money_gap(prices, spending):
    gap = Fraction(0)
    item_count = len(prices)
    for item in range(item_count):
        spent = sum(row[item] for row in spending)
        gap = max(gap, abs(spent - min(Fraction(1), prices[item])))
    return gap


def _near_rounding_cut(prices, delta):
    tolerance = 4 * delta
    for price in prices:
        if abs(price - Fraction(1, 2)) <= tolerance or abs(price - 1) <= tolerance:
            return True
    return False


def _utilities(values, assignment):
    utilities = [0] * len(values)
    for item, user in enumerate(assignment):
        utilities[user] += values[user][item]
    return utilities


def _validate(valuations):
    if not valuations or not valuations[0]:
        raise ValueError("Need at least one user and one item.")
    width = len(valuations[0])
    if any(len(row) != width for row in valuations):
        raise ValueError("Every user must value every item.")
    values = []
    for row in valuations:
        cleaned = []
        for value in row:
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise ValueError("Valuations must be non-negative integers.")
            cleaned.append(value)
        values.append(cleaned)
    return values


def _nash_product(utilities):
    if any(utility <= 0 for utility in utilities):
        return 0
    product = 1
    for utility in utilities:
        product *= utility
    return product


def _best_nash_product(values):
    user_count = len(values)
    item_count = len(values[0])
    best = 0
    assignment = [0] * item_count

    def search(item):
        nonlocal best
        if item == item_count:
            product = _nash_product(_utilities(values, assignment))
            if product > best:
                best = product
            return
        for user in range(user_count):
            assignment[item] = user
            search(item + 1)

    search(0)
    return best


def _mms(row, parties):
    item_count = len(row)
    best = 0

    def place(item, bundles):
        nonlocal best
        if item == item_count:
            best = max(best, min(bundles))
            return
        for party in range(parties):
            bundles[party] += row[item]
            place(item + 1, bundles)
            bundles[party] -= row[item]

    if parties <= 0:
        return 0
    place(0, [0] * parties)
    return best


def check_guarantees(valuations, outcome=None):
    """Return a dict of the checks this approximation is supposed to pass."""
    values = _validate(valuations)
    outcome = approximate(values) if outcome is None else outcome
    user_count = len(values)
    utilities = outcome["utilities"]
    optimal = _best_nash_product(values)
    produced = _nash_product(utilities)
    factor = 2**user_count
    report = assess(values, outcome["assignment"], check_pareto=True)
    mms_ok = True
    for user, row in enumerate(values):
        share = _mms(row, user_count)
        if share > 0 and Fraction(utilities[user]) < Fraction(share, 2 * user_count):
            mms_ok = False
    return {
        "cleared": outcome["cleared"],
        "prop1": outcome["prop1"],
        "pareto": report["pareto"]["optimal"],
        "mms": mms_ok,
        "nash": optimal == 0 or produced * factor >= optimal,
        "optimal_product": optimal,
        "product": produced,
        "utilities": utilities,
        "assignment": outcome["assignment"],
    }


def run_checks():
    instances = [
        [[5, 1, 1], [1, 1, 5]],
        [[6, 7, 3], [2, 7, 7]],
        [[8, 1, 3, 2], [1, 7, 2, 4], [2, 2, 9, 1]],
        [[4, 4, 4, 1], [1, 4, 4, 4], [3, 1, 3, 5]],
        [[9, 2, 1, 1, 3], [1, 8, 2, 1, 1], [1, 1, 1, 7, 4]],
        [[5, 5, 5, 1, 1], [1, 5, 1, 5, 1], [1, 1, 5, 1, 5]],
        [[9, 1, 7, 11, 4], [7, 12, 1, 9, 4], [8, 8, 9, 4, 6]],
        [[4, 1, 0], [0, 0, 0], [1, 3, 2]],
    ]
    failures = 0
    for values in instances:
        outcome = approximate(values)
        report = check_guarantees(values, outcome)
        ok = all(report[name] for name in ("cleared", "prop1", "pareto", "mms", "nash"))
        status = "ok" if ok else "FAIL"
        if not ok:
            failures += 1
        ratio = ""
        if report["product"] and report["optimal_product"]:
            gap = (report["optimal_product"] / report["product"]) ** (1 / len(values))
            ratio = f"  nsw_ratio={gap:.4f}"
        print(
            f"{status}  users={len(values)} items={len(values[0])}  "
            f"utilities={report['utilities']}  "
            f"product={report['product']}  optimal={report['optimal_product']}{ratio}"
        )
        if not ok:
            print(
                "  "
                + " ".join(
                    f"{name}={report[name]}"
                    for name in ("cleared", "prop1", "pareto", "mms", "nash")
                )
            )
    if failures:
        fail(f"{failures} instance(s) missed a stated guarantee.")
    print(f"All {len(instances)} instances met the stated guarantees.")


def _print_result(users, items, valuations, outcome, elapsed_ms):
    print("\n===== 2-approximate MNW =====")
    bundles = [[] for _ in users]
    for item, user in enumerate(outcome["assignment"]):
        bundles[user].append(item)
    for user, name in enumerate(users):
        received = bundles[user]
        if not received:
            print(f"{name}: none | utility 0")
            continue
        listed = ", ".join(f"{item + 1}: {items[item]}" for item in received)
        print(f"{name}: {listed} | utility {outcome['utilities'][user]}")
    print(f"Nash product: {_nash_product(outcome['utilities'])}")
    print(f"Prop-1: {'yes' if outcome['prop1'] else 'no'}")
    print(f"Market cleared: {'yes' if outcome['cleared'] else 'no'}")
    print(f"Time: {elapsed_ms:.3f} ms")
    if not outcome["cleared"]:
        print("The spending-restricted market did not clear, so the 2-approximation proof does not apply.")
    large = allocation_is_large(len(users), len(items))
    if not large:
        optimal = _best_nash_product(valuations)
        produced = _nash_product(outcome["utilities"])
        print(f"Optimal Nash product: {optimal}")
        if optimal and produced:
            # Geometric means, so the ratio of products is the factor to the power n.
            ratio = math.exp(
                (math.log(optimal) - math.log(produced)) / len(users)
            )
            print(f"NSW(optimal) / NSW(this allocation): {ratio:.6f}")
    print_fairness(
        users,
        items,
        valuations,
        outcome["assignment"],
        check_pareto=not large,
        skip_reason="This instance has more than 5000000 allocations." if large else None,
    )
    print("Guarantees of this algorithm: 2-approximate MNW, Prop-1, 1/(2n)-MMS, and PO.")
    print("EF1 is not one of those guarantees.")


def main_json():
    """Read {"values": [[...], ...]} from stdin and print one JSON object.

    Utilities and the product are strings, matching what mnw.cpp reports, so
    large numbers survive JavaScript's Number.
    """
    try:
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict):
            raise ValueError("Expected a JSON object.")
        values = _validate(payload.get("values"))
        start = time.perf_counter()
        outcome = approximate(values)
        elapsed_ms = (time.perf_counter() - start) * 1000.0
    except Exception as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)
    utilities = outcome["utilities"]
    positive = [utility for utility in utilities if utility > 0]
    product = 1
    for utility in positive:
        product *= utility
    print(json.dumps({
        "assignment": outcome["assignment"],
        "utilities": [str(utility) for utility in utilities],
        "count": len(positive),
        "product": str(product if positive else 0),
        "cleared": outcome["cleared"],
        "prop1": outcome["prop1"],
        "ms": round(elapsed_ms, 3),
    }))


def main():
    configure_stdio()
    if len(sys.argv) == 2 and sys.argv[1] == "--check":
        run_checks()
        return
    if len(sys.argv) == 2 and sys.argv[1] == "--json":
        main_json()
        return
    if len(sys.argv) != 1:
        fail("Usage: python nsw_approx.py [--check | --json]")
    users = read_users()
    items = read_items()
    print_item_list(items)
    valuations = read_valuations(users, items)
    start = time.perf_counter()
    outcome = approximate(valuations)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    _print_result(users, items, valuations, outcome, elapsed_ms)


if __name__ == "__main__":
    main()
