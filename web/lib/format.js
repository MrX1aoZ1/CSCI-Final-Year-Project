export const COLORS = ["#0b6e6a", "#d4652f", "#314e9b", "#8f3d62", "#4e6b32", "#6a4c93", "#8a5a2b", "#1d6f8a"];

export function formatInt(value) {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function shortName(name) {
  const chars = Array.from(name || "");
  if (chars.length <= 10) return name || "";
  return `${chars.slice(0, 10).join("")}…`;
}

export function sameAssignment(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
