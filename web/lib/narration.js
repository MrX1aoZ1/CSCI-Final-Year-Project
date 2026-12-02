import { dominates, nashKey, utilitiesOf } from "./bundles.js";
import { bigLog } from "./compare.js";
import { formatInt, sameAssignment } from "./format.js";

export function describeCommitted({
  names,
  items = null,
  values,
  assignment,
  optimal,
  greedy,
  cloud,
  pairs,
  ef1,
  approximate = null,
  improvement = null,
}) {
  const currentUtils = utilitiesOf(values, assignment);
  const current = nashKey(currentUtils);
  const better = improvement?.witness && items ? describeImprovement({ names, items, values, assignment, witness: improvement.witness }) : null;
  if (approximate) return describeApproximate({ assignment, optimal, current, pairs, ef1, approximate, better });
  if (current.count > optimal.count || (current.count === optimal.count && current.product > optimal.product)) {
    return "The current count or product is higher than the search result. The page and the solver disagree.";
  }
  const sameKey = current.count === optimal.count && current.product === optimal.product;
  const sameAlloc = sameAssignment(assignment, optimal.assignment);
  const total = assignmentTotal(currentUtils);
  const sameTotal =
    Boolean(greedy) &&
    greedy.length === assignment.length &&
    !sameAssignment(assignment, greedy) &&
    assignmentTotal(utilitiesOf(values, greedy)) === total;
  const moved =
    Boolean(greedy) &&
    !sameAssignment(assignment, greedy) &&
    !sameAssignment(assignment, optimal.assignment);
  const sentences = [verdict({ current, optimal, currentUtils, sameKey, sameAlloc, moved, sameTotal, total })];
  sentences.push(paretoSentence({ names, currentUtils, cloud, sameKey, better }));
  sentences.push(envySentence(pairs, ef1));
  return sentences.join(" ");
}

// `witness` must leave everyone at least as well off as `assignment`.
export function describeImprovement({ names, items, values, assignment, witness }) {
  const moves = [];
  const involved = new Set();
  witness.forEach((owner, item) => {
    if (owner === assignment[item]) return;
    moves.push(`${items[item]} from ${names[assignment[item]]} to ${names[owner]}`);
    involved.add(assignment[item]);
    involved.add(owner);
  });
  const before = utilitiesOf(values, assignment);
  const after = utilitiesOf(values, witness);
  const changes = [...involved]
    .sort((left, right) => left - right)
    .map((person) =>
      after[person] > before[person]
        ? `${names[person]} goes from ${formatInt(before[person])} to ${formatInt(after[person])}`
        : `${names[person]} stays at ${formatInt(before[person])}`
    );
  const rest = involved.size < names.length ? ", and nobody else changes" : "";
  return `For example, move ${joinList(moves)}: ${joinList(changes)}${rest}.`;
}

export function describeMove({ names, items, person, effect }) {
  const { item, owner, personBefore, personAfter, ownerBefore, ownerAfter, key, next } = effect;
  const head = `${items[item]} is with ${names[owner]}. ${names[person]} would go from ${formatInt(personBefore)} to ${formatInt(personAfter)}, and ${names[owner]} from ${formatInt(ownerBefore)} to ${formatInt(ownerAfter)}.`;
  return `${head} ${moveVerdict(key, next)}`;
}

function moveVerdict(key, next) {
  if (next.count < key.count) {
    return `Only ${countNoun(next.count)} would have something they value, instead of ${key.count}, so the rule would not compare the products.`;
  }
  if (next.count > key.count) {
    return `${capitalized(countNoun(next.count))} would have something they value, instead of ${key.count}.`;
  }
  if (next.product === key.product) return "The product of utilities would stay the same.";
  const change = percentChange(next.product, key.product);
  return next.product < key.product
    ? `The product of utilities would be ${change} lower.`
    : `The product of utilities would be ${change} higher.`;
}

function percentChange(after, before) {
  const percent = Math.abs(Math.exp(bigLog(after) - bigLog(before)) - 1) * 100;
  if (percent >= 10) return `${Math.round(percent)}%`;
  if (percent >= 0.1) return `${percent.toFixed(1)}%`;
  return "less than 0.1%";
}

function joinList(parts) {
  if (parts.length <= 1) return parts.join("");
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function nodesText(pruned, full) {
  if (!sameAssignment(pruned.assignment, full.assignment)) {
    return "Pruning and the full search returned different allocations. That should not happen.";
  }
  if (pruned.nodes === full.nodes) {
    return `Pruning removed no nodes. It visited ${formatInt(pruned.nodes)}, and the full search visits the same number. The allocation is the same.`;
  }
  return `Pruning visited ${formatInt(pruned.nodes)} nodes. Without pruning it visits ${formatInt(full.nodes)}. The allocation is the same.`;
}

export function compareNash(current, optimal) {
  if (current.count === optimal.count && current.product === optimal.product) {
    return "This finished round has the same count and product as the rule's answer. Round-robin was not searching for that answer.";
  }
  if (current.count < optimal.count) {
    return `${peopleWithValue(current.count)}. The rule's answer has ${countNoun(optimal.count)}. Round-robin does not compare these counts. When the counts differ, the products are not compared.`;
  }
  if (current.count === optimal.count && current.product < optimal.product) {
    return `The counts match, and the product changed from ${formatInt(optimal.product)} to ${formatInt(current.product)}. When every pick is a favorite, the guarantee is that hiding one item removes the envy, not that the product is maximum.`;
  }
  return "The current count or product is higher than the search result. The page and the solver disagree.";
}

function describeApproximate({ assignment, optimal, current, pairs, ef1, approximate, better }) {
  const seconds = approximate.limitMs / 1000;
  if (!sameAssignment(assignment, optimal.assignment)) {
    const sameKey = current.count === optimal.count && current.product === optimal.product;
    const higher = current.count > optimal.count || (current.count === optimal.count && current.product > optimal.product);
    const head = sameKey
      ? "This has the same count and product as the approximate answer."
      : higher
        ? `This has a higher count or product than the approximate answer. The exact search stopped after ${seconds} seconds, so the exact answer may be higher still.`
        : current.count < optimal.count
          ? `Right now ${peoplePhrase(current.count)}, while the approximate answer gives something they value to ${countNoun(optimal.count)}.`
          : `The count is still ${current.count}, and the product changed from ${formatInt(optimal.product)} to ${formatInt(current.product)}, below the approximate answer.`;
    const pareto = better ? ` Another allocation leaves everyone at least as well off and someone better off. ${better}` : "";
    return `${head}${pareto} ${envySentence(pairs, ef1)}`;
  }
  const sentences = [`The exact search did not finish within ${seconds} seconds, so this is the approximate answer.`];
  sentences.push(
    approximate.cleared
      ? "Its proof guarantees that no other allocation leaves everyone at least as well off and someone better off, and that the geometric mean of utilities is at least half of the maximum."
      : "Its price search did not settle, so the guarantees of the approximation do not apply to this answer."
  );
  if (!pairs.length) sentences.push("Nobody thinks someone else's bundle is better than their own.");
  else if (ef1) sentences.push("Someone envies someone else, and hiding one item removes it. The approximation does not promise this; it happens to hold for these scores.");
  else sentences.push("Someone envies someone else, and hiding one item does not remove it. The approximation does not promise that it would. Every round-robin order does.");
  return sentences.join(" ");
}

function assignmentTotal(utilities) {
  return utilities.reduce((sum, utility) => sum + utility, 0n);
}

function verdict({ current, optimal, currentUtils, sameKey, sameAlloc, moved, sameTotal, total }) {
  if (!sameKey && current.count < optimal.count) {
    const head = opening(moved, sameTotal, total);
    return `${head} Right now ${peoplePhrase(current.count)}, while the rule's answer gives something they value to ${countNoun(optimal.count)}, so the products are not compared.`;
  }
  if (!sameKey) {
    const head = opening(moved, sameTotal, total);
    return `${head} The count is still ${current.count}, and the product changed from ${formatInt(optimal.product)} to ${formatInt(current.product)}. This is no longer the maximum product.`;
  }
  if (!sameAlloc) {
    const sameUtils = currentUtils.every((utility, index) => utility === optimal.utilities[index]);
    return sameUtils
      ? "The count, the product, and each person's utility match the rule's answer. Who envies whom can differ. The ring keeps the allocation found first."
      : "The count and the product match the rule's answer, so this is also an answer for this rule. The ring keeps the allocation found first.";
  }
  return "This is the allocation the rule chose. It first gives more people at least something they value, then maximizes the product of those utilities.";
}

function opening(moved, sameTotal, total) {
  if (sameTotal) {
    return `This is another allocation with the same total of ${formatInt(total)}. Ties on the diamond still go to the earliest person.`;
  }
  if (moved) return "You changed it.";
  return "This is not the allocation the rule chose.";
}

function countNoun(count) {
  return count === 1 ? "1 person" : `${count} people`;
}

function peopleWithValue(count) {
  if (count === 1) return "1 person has something they value";
  return `${count} people have something they value`;
}

function peoplePhrase(count) {
  if (count === 0) return "nobody has received something they value";
  if (count === 1) return "1 person has received something they value";
  return `${count} people have received something they value`;
}

function envySentence(pairs, ef1) {
  if (!pairs.length) return "Right now nobody thinks someone else's bundle is better than their own.";
  if (ef1) return "Someone thinks someone else's bundle is better. Hiding the one item they care about most removes that envy.";
  return "Someone thinks someone else's bundle is better. After hiding one of the other person's items, they still feel shortchanged.";
}

function paretoSentence({ names, currentUtils, cloud, sameKey, better }) {
  if (better) {
    const head = cloud
      ? `After comparing all ${cloud.allocations} allocations, another one leaves everyone at least as well off and at least one person better off.`
      : "Another allocation leaves everyone at least as well off and at least one person better off.";
    return `${head} ${better}`;
  }
  if (cloud) {
    const dominated = cloud.points.some((point) => dominates(point.utilities, currentUtils));
    if (dominated) {
      return `After comparing all ${cloud.allocations} allocations, another one leaves everyone at least as well off and at least one person better off.`;
    }
    const clear =
      names.length === 2
        ? "Nothing sits up and to the right of this point: no other allocation leaves both people at least as well off and one of them better off."
        : `After comparing all ${cloud.allocations} allocations, none leaves everyone at least as well off and someone better off.`;
    return sameKey ? clear : `${clear} Even so, this is still not the allocation the rule chose.`;
  }
  if (sameKey) return "There are too many allocations to plot one by one. Having no improving reallocation is a guarantee of this rule, not something the bar chart proves.";
  return "There are too many allocations to check here, one by one, whether an improving reallocation exists.";
}
