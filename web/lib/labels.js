export function agentName(index) {
  return `Agent ${index + 1}`;
}

export function itemName(index) {
  return `Item ${index + 1}`;
}

export function agentNames(count) {
  return Array.from({ length: count }, (_, index) => agentName(index));
}

export function itemNames(count) {
  return Array.from({ length: count }, (_, index) => itemName(index));
}
