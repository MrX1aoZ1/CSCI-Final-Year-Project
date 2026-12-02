// Round-robin over every picking order, for comparison with the MNW answer,
// and the spread of a score table. benchmark.py uses the same definitions.

import { nashKey } from "./bundles.js";

function better(left, right) {
  return left.count > right.count || (left.count === right.count && left.product > right.product);
}

// 8! orders is the largest comparison this page runs on the main thread.
// A larger group is still a valid instance; only the all-orders table is skipped.
const ORDER_COMPARE_MAX_PEOPLE = 8;

// Sincere picks, ties to the lowest item index, as in roundRobin.js.
// Each entry of `logs` is the log of one order's product when every
// utility is positive, or null.
export function orderRange(values) {
  const users = values.length;
  if (users > ORDER_COMPARE_MAX_PEOPLE) {
    return { skipped: true, users };
  }
  const items = values[0].length;
  const prefs = values.map((row) => row.map((_, item) => item).sort((a, b) => row[b] - row[a] || a - b));
  const order = [];
  const used = Array(users).fill(false);
  const distinct = new Set();
  const logs = [];
  let best = null;
  let worst = null;

  function finish() {
    const taken = Array(items).fill(false);
    const pointer = Array(users).fill(0);
    const assignment = Array(items).fill(0);
    const utilities = Array.from({ length: users }, () => 0n);
    for (let turn = 0; turn < items; turn += 1) {
      const user = order[turn % users];
      const pref = prefs[user];
      let index = pointer[user];
      while (taken[pref[index]]) index += 1;
      const item = pref[index];
      taken[item] = true;
      pointer[user] = index + 1;
      assignment[item] = user;
      utilities[user] += BigInt(values[user][item]);
    }
    const key = nashKey(utilities);
    const entry = { order: order.slice(), assignment, utilities, ...key };
    distinct.add(assignment.join(","));
    logs.push(key.count === users ? bigLog(key.product) : null);
    if (!best || better(entry, best)) best = entry;
    if (!worst || better(worst, entry)) worst = entry;
  }

  function visit() {
    if (order.length === users) {
      finish();
      return;
    }
    for (let user = 0; user < users; user += 1) {
      if (used[user]) continue;
      used[user] = true;
      order.push(user);
      visit();
      order.pop();
      used[user] = false;
    }
  }

  visit();
  return { orders: logs.length, distinct: distinct.size, best, worst, logs };
}

export function bigLog(value) {
  const text = value.toString();
  if (text.length <= 15) return Math.log(Number(text));
  return Math.log(Number(text.slice(0, 15))) + (text.length - 15) * Math.LN10;
}

// How far `product` falls below `reference` per person: 1 - (p / r)^(1/n).
export function geometricGap(product, reference, users) {
  if (product <= 0n || reference <= 0n) return null;
  return 1 - Math.exp((bigLog(product) - bigLog(reference)) / users);
}

// Mean over people of each row's standard deviation divided by its mean.
// Rows that are all zero are skipped. Scaling one person's row does not
// change it.
export function scoreSpread(values) {
  const rows = values.filter((row) => row.some((value) => value > 0));
  if (!rows.length) return 0;
  let total = 0;
  for (const row of rows) {
    const mean = row.reduce((sum, value) => sum + value, 0) / row.length;
    const variance = row.reduce((sum, value) => sum + (value - mean) ** 2, 0) / row.length;
    total += Math.sqrt(variance) / mean;
  }
  return total / rows.length;
}
