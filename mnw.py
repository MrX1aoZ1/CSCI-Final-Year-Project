"""Maximum Nash Welfare on the command line.

Each item is given to one user. Valuations are additive and non-negative.
The search maximizes the number of users with positive utility and, subject
to that, the product of those positive utilities. For a fixed user count that
ordering matches the geometric mean in the MNW rule, including the case where
every allocation gives somebody zero.

The C++ program in mnw.cpp implements the same search order, tie break, and
pruning bound. --benchmark runs a shared instance twice: once without pruning
and once with it.

After the search, fairness.py checks EF and EF1 on the allocation. Instances
with at most 5,000,000 allocations are also checked for Pareto optimality.
"""

import sys
import time

from fairness import print_fairness


U64_MAX = (1 << 64) - 1
U128_MAX = (1 << 128) - 1


def configure_stdio():
    for stream in (sys.stdin, sys.stdout):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(encoding="utf-8")
            except (OSError, ValueError):
                pass


def fail(message):
    print(message)
    sys.exit(1)


def checked_mul(left, right):
    if left > 0 and right > U128_MAX // left:
        raise OverflowError
    return left * right


def read_line(prompt):
    try:
        return input(prompt)
    except EOFError:
        fail("Unexpected end of input.")


def read_u64(prompt, minimum):
    while True:
        raw = read_line(prompt).strip()
        if raw.isdigit() and int(raw) <= U64_MAX and int(raw) >= minimum:
            return int(raw)
        if minimum == 1:
            print("Enter a positive integer.")
        else:
            print("Enter a non-negative integer up to 2^64 - 1.")


def read_users():
    count = read_u64("Enter the number of users: ", 1)
    users = []
    for index in range(1, count + 1):
        while True:
            name = read_line(f"Enter the name of user {index}: ").strip()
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
    count = read_u64("Enter the number of items: ", 1)
    items = []
    for item_id in range(1, count + 1):
        while True:
            name = read_line(f"Enter the name of item {item_id}: ").strip()
            if not name:
                print("Name cannot be empty.")
                continue
            items.append(name)
            break
    return items


def print_item_list(items):
    print("\nItem list:")
    for index, name in enumerate(items):
        print(f"  {index + 1}: {name}")


def read_valuations(users, items):
    valuations = []
    for user in users:
        row = []
        for index, item in enumerate(items):
            value = read_u64(
                f"Enter {user}'s value for item {index + 1} ({item}): ",
                0,
            )
            row.append(value)
        valuations.append(row)
    return valuations


def benchmark_valuations():
    user_count = 4
    item_count = 11
    return [
        [(user * 3 + item * 5 + 7) % 10 for item in range(item_count)]
        for user in range(user_count)
    ]


def nash_key(utilities):
    count = 0
    product = 1
    for utility in utilities:
        if utility > 0:
            count += 1
            product = checked_mul(product, utility)
    if count == 0:
        product = 0
    return count, product


class Solver:
    """Depth-first assignment of each item to one user.

    Items are tried from left to right. Users are tried from first to last.
    An equal Nash key does not replace the allocation already stored, so the
    greedy allocation remains when it is optimal.
    """

    def __init__(self, valuations, prune):
        if not valuations or not valuations[0]:
            fail("Need at least one user and one item.")
        width = len(valuations[0])
        if any(len(row) != width for row in valuations):
            fail("Every user must value every item.")
        self.v = valuations
        self.n = len(valuations)
        self.m = width
        self.prune = prune
        self.suffix = self._suffix()
        self.u = [0] * self.n
        self.assignment = [0] * self.m
        self.best_assignment = [0] * self.m
        self.best_count = -1
        self.best_product = 0
        self.nodes = 0
        self._install_greedy()

    def _suffix(self):
        suffix = [[0] * (self.m + 1) for _ in range(self.n)]
        for user in range(self.n):
            for item in range(self.m - 1, -1, -1):
                suffix[user][item] = suffix[user][item + 1] + self.v[user][item]
                if suffix[user][item] > U128_MAX:
                    fail("A user's total value exceeds 128 bits. Use smaller valuations.")
        return suffix

    def _utilities(self, assignment):
        utilities = [0] * self.n
        for item, user in enumerate(assignment):
            utilities[user] += self.v[user][item]
        return utilities

    def _adopt_if_better(self, assignment, utilities):
        try:
            count, product = nash_key(utilities)
        except OverflowError:
            fail("Nash product exceeds 128 bits. Use smaller valuations.")
        if count > self.best_count or (
            count == self.best_count and product > self.best_product
        ):
            self.best_count = count
            self.best_product = product
            self.best_assignment = list(assignment)

    def _install_greedy(self):
        assignment = [0] * self.m
        for item in range(self.m):
            best_user = 0
            best_value = self.v[0][item]
            for user in range(1, self.n):
                if self.v[user][item] > best_value:
                    best_value = self.v[user][item]
                    best_user = user
            assignment[item] = best_user
        self._adopt_if_better(assignment, self._utilities(assignment))

    def _should_prune(self, item):
        opt_count = 0
        opt_product = 1
        for user in range(self.n):
            optimistic = self.u[user] + self.suffix[user][item]
            if optimistic > U128_MAX:
                return False
            if optimistic == 0:
                continue
            opt_count += 1
            try:
                opt_product = checked_mul(opt_product, optimistic)
            except OverflowError:
                return False
        if opt_count == 0:
            opt_product = 0
        if opt_count < self.best_count:
            return True
        if opt_count == self.best_count and opt_product <= self.best_product:
            return True
        return False

    def search(self, item):
        self.nodes += 1
        if item == self.m:
            self._adopt_if_better(self.assignment, self.u)
            return
        if self.prune and self._should_prune(item):
            return
        values = self.v
        utilities = self.u
        assignment = self.assignment
        for user in range(self.n):
            assignment[item] = user
            utilities[user] += values[user][item]
            self.search(item + 1)
            utilities[user] -= values[user][item]

    def outcome(self):
        utilities = self._utilities(self.best_assignment)
        try:
            count, product = nash_key(utilities)
        except OverflowError:
            fail("Nash product exceeds 128 bits. Use smaller valuations.")
        if count != self.best_count or product != self.best_product:
            fail("Internal error: stored Nash key does not match the allocation.")
        return {
            "assignment": list(self.best_assignment),
            "utilities": utilities,
            "positive": self.best_count,
            "product": self.best_product,
            "nodes": self.nodes,
        }


def allocation_is_large(user_count, item_count):
    leaves = 1
    limit = 5_000_000
    for _ in range(item_count):
        if leaves > limit // user_count:
            return True
        leaves *= user_count
    return False


def timed_search(valuations, prune):
    solver = Solver(valuations, prune)
    start = time.perf_counter()
    solver.search(0)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return solver.outcome(), elapsed_ms


def print_result(
    users, items, valuations, outcome, elapsed_ms, title, check_pareto, skip_reason=None
):
    print(f"\n===== {title} =====")
    bundles = [[] for _ in users]
    for item, user in enumerate(outcome["assignment"]):
        bundles[user].append(item)
    for user, name in enumerate(users):
        received_items = bundles[user]
        utility = outcome["utilities"][user]
        if not received_items:
            print(f"{name}: none | utility 0")
            continue
        received = ", ".join(
            f"{item + 1}: {items[item]}" for item in received_items
        )
        print(f"{name}: {received} | utility {utility}")
    print(f"Positive agents: {outcome['positive']}")
    print(f"Nash product: {outcome['product']}")
    print(f"Nodes visited: {outcome['nodes']}")
    print(f"Time: {elapsed_ms:.3f} ms")
    print_fairness(
        users,
        items,
        valuations,
        outcome["assignment"],
        check_pareto=check_pareto,
        skip_reason=skip_reason,
    )
    print(
        "For non-negative additive valuations, every MNW allocation is EF1 and Pareto optimal."
    )


def print_benchmark_instance(users, valuations):
    print("Instance: 4 users, 11 items")
    print("Formula: v[i][j] = (3 * i + 5 * j + 7) mod 10")
    for user, row in enumerate(valuations):
        values = " ".join(str(value) for value in row)
        print(f"{users[user]}: {values}")


def run_benchmark():
    users = [f"User{index + 1}" for index in range(4)]
    items = [f"Item{index + 1}" for index in range(11)]
    valuations = benchmark_valuations()
    print_benchmark_instance(users, valuations)
    full, full_ms = timed_search(valuations, prune=False)
    print_result(
        users,
        items,
        valuations,
        full,
        full_ms,
        "Benchmark: full enumeration",
        check_pareto=True,
    )
    pruned, pruned_ms = timed_search(valuations, prune=True)
    same_allocation = full["assignment"] == pruned["assignment"]
    print_result(
        users,
        items,
        valuations,
        pruned,
        pruned_ms,
        "Benchmark: with pruning",
        check_pareto=not same_allocation,
        skip_reason=(
            "The full enumeration already checked Pareto optimality for this allocation."
            if same_allocation
            else None
        ),
    )


def main():
    configure_stdio()
    if len(sys.argv) == 2 and sys.argv[1] == "--benchmark":
        run_benchmark()
        return
    if len(sys.argv) != 1:
        fail("Usage: python mnw.py [--benchmark]")
    users = read_users()
    items = read_items()
    print_item_list(items)
    valuations = read_valuations(users, items)
    large = allocation_is_large(len(users), len(items))
    if large:
        print("This instance is large. The search may take a long time.")
        print("Pareto optimality will not be checked by enumerating allocations.")
    outcome, elapsed_ms = timed_search(valuations, prune=True)
    print_result(
        users,
        items,
        valuations,
        outcome,
        elapsed_ms,
        "MNW allocation",
        check_pareto=not large,
        skip_reason=(
            "This instance has more than 5000000 allocations." if large else None
        ),
    )


if __name__ == "__main__":
    main()
