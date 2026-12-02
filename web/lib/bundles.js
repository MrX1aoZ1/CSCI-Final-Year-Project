// Arithmetic for the bundles on screen. The MNW search is mnw.cpp.
// This file adds up utilities, reports envy, looks for a reallocation that
// helps someone without hurting anyone, and — for a small instance — lists
// every utility point so the two-person chart can draw them.

const ENUM_LIMIT = 20000;

export function nashKey(utilities) {
  let count = 0;
  let product = 1n;
  for (const utility of utilities) {
    const value = typeof utility === "bigint" ? utility : BigInt(utility);
    if (value > 0n) {
      count += 1;
      product *= value;
    }
  }
  if (count === 0) product = 0n;
  return { count, product };
}

export function utilitiesOf(values, assignment) {
  const utilities = Array.from({ length: values.length }, () => 0n);
  for (let item = 0; item < assignment.length; item += 1) {
    const user = assignment[item];
    utilities[user] += BigInt(values[user][item]);
  }
  return utilities;
}

export function maxSumAssignment(values) {
  return tiedOwners(values).map((tied) => tied[0]);
}

// Another allocation with the same total. An item moves only among people who
// share its highest score. When such a tie exists, the result differs from
// `current`, so pressing the button again is visible.
export function anotherMaxSumAssignment(values, current, random = Math.random) {
  const choices = tiedOwners(values);
  if (choices.every((tied) => tied.length === 1)) return choices.map((tied) => tied[0]);

  const next = choices.map((tied) => tied[Math.floor(random() * tied.length)]);
  const comparable = Array.isArray(current) && current.length === next.length;
  if (!comparable || next.some((owner, item) => owner !== current[item])) return next;

  const flexible = choices.map((tied, item) => ({ tied, item })).filter((entry) => entry.tied.length > 1);
  const pick = flexible[Math.floor(random() * flexible.length)];
  const alternatives = pick.tied.filter((user) => user !== next[pick.item]);
  next[pick.item] = alternatives[Math.floor(random() * alternatives.length)];
  return next;
}

// Another allocation with the same count and product as `optimal`. Items are
// not redrawn one by one: a per-item draw can lower the count. When another
// allocation exists, the result differs from `current`.
export function anotherNashAssignment(values, optimal, current, random = Math.random) {
  const target = nashKey(utilitiesOf(values, optimal));
  const users = values.length;
  const items = values[0].length;
  const comparable = Array.isArray(current) && current.length === items;

  for (let trial = 0; trial < 4096; trial += 1) {
    const assignment = Array.from({ length: items }, () => Math.min(users - 1, Math.floor(random() * users)));
    if (comparable && sameOwners(assignment, current)) continue;
    if (sameNash(values, assignment, target)) return assignment;
  }

  if (allocationCount(users, items) <= 500000) {
    const found = scanForOtherNash(values, target, comparable ? current : null);
    if (found) return found;
  }
  return optimal.slice();
}

function sameNash(values, assignment, target) {
  const key = nashKey(utilitiesOf(values, assignment));
  return key.count === target.count && key.product === target.product;
}

function sameOwners(left, right) {
  return left.every((owner, item) => owner === right[item]);
}

function scanForOtherNash(values, target, current) {
  const users = values.length;
  const items = values[0].length;
  const assignment = Array(items).fill(0);
  while (true) {
    if ((!current || !sameOwners(assignment, current)) && sameNash(values, assignment, target)) {
      return assignment.slice();
    }
    let index = items - 1;
    while (index >= 0 && assignment[index] === users - 1) {
      assignment[index] = 0;
      index -= 1;
    }
    if (index < 0) return null;
    assignment[index] += 1;
  }
}

function tiedOwners(values) {
  const users = values.length;
  return values[0].map((first, item) => {
    let best = first;
    for (let user = 1; user < users; user += 1) {
      if (values[user][item] > best) best = values[user][item];
    }
    const tied = [];
    for (let user = 0; user < users; user += 1) {
      if (values[user][item] === best) tied.push(user);
    }
    return tied;
  });
}

function allocationCount(users, items) {
  let leaves = 1;
  for (let item = 0; item < items; item += 1) {
    if (leaves > Number.MAX_SAFE_INTEGER / users) return Number.POSITIVE_INFINITY;
    leaves *= users;
  }
  return leaves;
}

export function enumerate(values, limit) {
  const cap = limit == null ? ENUM_LIMIT : limit;
  const users = values.length;
  const items = values[0].length;
  const allocations = allocationCount(users, items);
  if (allocations > cap) return null;
  const assignment = Array(items).fill(0);
  const grouped = new Map();

  function visit(item) {
    if (item === items) {
      const utilities = utilitiesOf(values, assignment);
      const key = utilities.join(",");
      const existing = grouped.get(key);
      if (existing) existing.copies += 1;
      else {
        grouped.set(key, {
          assignment: assignment.slice(),
          utilities,
          copies: 1,
        });
      }
      return;
    }
    for (let user = 0; user < users; user += 1) {
      assignment[item] = user;
      visit(item + 1);
    }
  }

  visit(0);
  return { points: [...grouped.values()], allocations };
}

// Removing the envied item that `from` values most is a complete EF1 test
// for additive goods: that removal reduces the bundle by as much as possible.
export function envy(values, assignment) {
  const users = values.length;
  const items = assignment.length;

  function seen(person, owner, skip) {
    let sum = 0;
    for (let item = 0; item < items; item += 1) {
      if (item === skip || assignment[item] !== owner) continue;
      sum += values[person][item];
    }
    return sum;
  }

  const pairs = [];
  for (let from = 0; from < users; from += 1) {
    const own = seen(from, from, -1);
    for (let to = 0; to < users; to += 1) {
      if (from === to) continue;
      const other = seen(from, to, -1);
      if (other <= own) continue;
      let witness = -1;
      let witnessValue = -1;
      for (let item = 0; item < items; item += 1) {
        if (assignment[item] !== to) continue;
        if (values[from][item] > witnessValue) {
          witnessValue = values[from][item];
          witness = item;
        }
      }
      const after = other - (witness >= 0 ? witnessValue : 0);
      pairs.push({
        from,
        to,
        own,
        other,
        witness,
        witnessValue,
        after,
        repaired: after <= own,
      });
    }
  }
  return { pairs, ef1: pairs.every((pair) => pair.repaired) };
}

const IMPROVE_BUDGET = 200000;

// An allocation that leaves everyone at least as well off and someone better
// off, moving as few items as possible: every single move first, then every
// pair of moves, and so on. Among those with the fewest moves, the largest
// total gain wins. `complete` means every allocation was compared, so a null
// `witness` proves there is none.
export function paretoImprovement(values, assignment, budget = IMPROVE_BUDGET) {
  const users = values.length;
  const items = assignment.length;
  if (values.some((row) => row.reduce((sum, value) => sum + value, 0) > Number.MAX_SAFE_INTEGER)) {
    return { witness: null, moves: 0, complete: false };
  }
  const base = Array(users).fill(0);
  for (let item = 0; item < items; item += 1) base[assignment[item]] += values[assignment[item]][item];
  const current = base.slice();
  const next = assignment.slice();
  let compared = 0;
  let gain = 0;
  let best = null;
  let bestGain = 0;

  function choose(start, left) {
    if (left === 0) {
      compared += 1;
      if (gain > bestGain && current.every((utility, user) => utility >= base[user])) {
        best = next.slice();
        bestGain = gain;
      }
      return compared < budget;
    }
    for (let item = start; item <= items - left; item += 1) {
      const owner = assignment[item];
      for (let user = 0; user < users; user += 1) {
        if (user === owner) continue;
        const change = values[user][item] - values[owner][item];
        current[owner] -= values[owner][item];
        current[user] += values[user][item];
        gain += change;
        next[item] = user;
        const more = choose(item + 1, left - 1);
        current[owner] += values[owner][item];
        current[user] -= values[user][item];
        gain -= change;
        next[item] = owner;
        if (!more) return false;
      }
    }
    return true;
  }

  for (let moves = 1; moves <= items; moves += 1) {
    const finished = choose(0, moves);
    if (best) return { witness: best, moves, complete: false };
    if (!finished) return { witness: null, moves: 0, complete: false };
  }
  return { witness: null, moves: 0, complete: true };
}

// What changes when one item someone else holds goes to `person`, for every
// item `person` values above 0, most wanted first.
export function moveEffects(values, assignment, person) {
  const before = utilitiesOf(values, assignment);
  const key = nashKey(before);
  const effects = [];
  for (let item = 0; item < assignment.length; item += 1) {
    const owner = assignment[item];
    if (owner === person || values[person][item] <= 0) continue;
    const after = before.slice();
    after[person] += BigInt(values[person][item]);
    after[owner] -= BigInt(values[owner][item]);
    effects.push({
      item,
      owner,
      personBefore: before[person],
      personAfter: after[person],
      ownerBefore: before[owner],
      ownerAfter: after[owner],
      key,
      next: nashKey(after),
    });
  }
  return effects.sort((left, right) => values[person][right.item] - values[person][left.item] || left.item - right.item);
}

export function dominates(left, right) {
  if (left.length !== right.length) return false;
  let strict = false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] < right[index]) return false;
    if (left[index] > right[index]) strict = true;
  }
  return strict;
}
