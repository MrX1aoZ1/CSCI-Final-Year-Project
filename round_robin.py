"""Round-robin fair division on the command line.

Users and items are entered first. A single random picking order is drawn
and reused every round. On each turn the current user types the ID of the
item they want most among those still available.
"""

import random
import sys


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


def print_item_list(items):
    print("\nItem list:")
    for item_id in sorted(items):
        print(f"  {item_id}: {items[item_id]}")


def print_remaining(remaining, items):
    print("Remaining items:")
    for item_id in sorted(remaining):
        print(f"  {item_id}: {items[item_id]}")


def read_pick(user, remaining, items):
    print_remaining(remaining, items)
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


def round_robin(users, items):
    order = users[:]
    random.shuffle(order)
    print("\nPicking order (used every round):")
    print("  " + " -> ".join(order))

    remaining = set(items)
    allocation = {user: [] for user in users}
    round_index = 1

    while remaining:
        print(f"\n===== Round {round_index} =====")
        for user in order:
            if not remaining:
                break
            item_id = read_pick(user, remaining, items)
            remaining.remove(item_id)
            allocation[user].append(item_id)
            print(f"{user} takes {item_id}: {items[item_id]}")
        round_index += 1

    return order, allocation


def print_result(order, allocation, items):
    print("\n===== Allocation =====")
    print("Picking order: " + " -> ".join(order))
    for user, item_ids in allocation.items():
        if not item_ids:
            print(f"{user}: none")
            continue
        received = ", ".join(f"{item_id}: {items[item_id]}" for item_id in item_ids)
        print(f"{user}: {received}")


def main():
    configure_stdio()
    users = read_users()
    items = read_items()
    print_item_list(items)
    order, allocation = round_robin(users, items)
    print_result(order, allocation, items)


if __name__ == "__main__":
    main()
