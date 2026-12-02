export function initialOrder(count) {
  return Array.from({ length: count }, (_, index) => index);
}

export function shuffledOrder(count) {
  const order = initialOrder(count);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}

export function moveOrder(order, index, direction) {
  const target = index + direction;
  if (target < 0 || target >= order.length) return order.slice();
  const next = order.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function remainingItems(picks, itemCount) {
  const taken = new Set(picks.map((pick) => pick.item));
  const remaining = [];
  for (let item = 0; item < itemCount; item += 1) {
    if (!taken.has(item)) remaining.push(item);
  }
  return remaining;
}

// Rank 1 is wanted most. Ties take the lowest item index.
export function favoriteRankItem(ranks, user, remaining) {
  let best = remaining[0];
  for (const item of remaining) {
    const rank = ranks[user][item];
    const bestRank = ranks[user][best];
    if (rank < bestRank || (rank === bestRank && item < best)) best = item;
  }
  return best;
}

export function describeRankPick(ranks, user, item, remaining) {
  const better = remaining.filter((index) => ranks[user][index] < ranks[user][item]);
  return { user, item, favorite: better.length === 0, better };
}

export function appendRankPick(ranks, order, picks, item) {
  const remaining = remainingItems(picks, ranks[0].length);
  const user = order[picks.length % order.length];
  return picks.concat(describeRankPick(ranks, user, item, remaining));
}

export function finishRankPicks(ranks, order, picks = []) {
  const next = picks.slice();
  const total = ranks[0].length;
  while (next.length < total) {
    const remaining = remainingItems(next, total);
    const user = order[next.length % order.length];
    next.push(describeRankPick(ranks, user, favoriteRankItem(ranks, user, remaining), remaining));
  }
  return next;
}

export function compareBlockReason({ values, ranksFollowScores, picks, itemCount }) {
  if (!values) return "MNW has no scores for this ranking.";
  if (!ranksFollowScores) return "The ranking on Round-robin is no longer the order of these scores.";
  if (!picks || picks.length !== itemCount) return "Every item needs an owner before this allocation can be compared.";
  return "";
}

export function favoriteItem(values, user, remaining) {
  let best = remaining[0];
  for (const item of remaining) {
    const value = values[user][item];
    const bestValue = values[user][best];
    if (value > bestValue || (value === bestValue && item < best)) best = item;
  }
  return best;
}

export function sincerePicks(values, order) {
  const remaining = values[0].map((_, index) => index);
  const picks = [];
  while (remaining.length) {
    const user = order[picks.length % order.length];
    const item = favoriteItem(values, user, remaining);
    picks.push({ user, item });
    remaining.splice(remaining.indexOf(item), 1);
  }
  return picks;
}

export function assignmentFromPicks(itemCount, picks) {
  const assignment = Array(itemCount).fill(null);
  for (const pick of picks) assignment[pick.item] = pick.user;
  return assignment;
}

export function partialUtilities(values, picks) {
  const utilities = values.map(() => 0);
  for (const pick of picks) utilities[pick.user] += values[pick.user][pick.item];
  return utilities;
}
