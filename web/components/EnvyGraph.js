"use client";

import { COLORS, shortName } from "../lib/format";

const NODE_R = 12;

export function EnvyGraph({ names, items, pairs, selectedIndex, onSelect, preview, compact = false }) {
  const positions = layout(names.length);
  const mutual = pairs.map((pair) => pairs.some((other) => other.from === pair.to && other.to === pair.from));

  return (
    <div className={["envy-graph", preview ? "preview" : "", compact ? "compact" : ""].filter(Boolean).join(" ")}>
      <svg viewBox="0 0 360 280" role="img" aria-label={graphLabel(names, pairs, items)}>
        <defs>
          {pairs.map((pair) => (
            <marker
              key={`marker-${pair.from}-${pair.to}`}
              id={`envy-arrow-${pair.from}-${pair.to}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill={pair.repaired ? "#1f7a4d" : "#9c2f2f"} />
            </marker>
          ))}
        </defs>
        {pairs.map((pair, index) => {
          const geometry = edgeGeometry(positions[pair.from], positions[pair.to], mutual[index] ? 36 : 0);
          const selected = index === selectedIndex;
          const color = pair.repaired ? "#1f7a4d" : "#9c2f2f";
          const itemName = pair.witness >= 0 ? items[pair.witness] || "item" : "";
          const label = `+${pair.other - pair.own} · ${itemName} · ${pair.repaired ? "clears" : "stays"}`;
          return (
            <g
              key={`${pair.from}-${pair.to}`}
              className="envy-edge"
              onClick={() => onSelect?.(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect?.(index);
                }
              }}
              role="button"
              tabIndex={onSelect ? 0 : -1}
              aria-pressed={selected}
              aria-label={`${names[pair.from]} envies ${names[pair.to]}'s bundle, ${label}`}
            >
              <path
                d={geometry.d}
                fill="none"
                stroke={color}
                strokeWidth={selected ? 2.2 : 1.25}
                markerEnd={`url(#envy-arrow-${pair.from}-${pair.to})`}
              />
              <path d={geometry.d} fill="none" stroke="transparent" strokeWidth="16" />
              <text x={geometry.lx} y={geometry.ly} textAnchor="middle" dominantBaseline="middle" fontSize="12" fill="#1d1a16">
                {label}
              </text>
            </g>
          );
        })}
        {names.map((name, index) => (
          <g key={index}>
            <circle cx={positions[index].x} cy={positions[index].y} r={NODE_R} fill={COLORS[index % COLORS.length]} />
            <text
              x={positions[index].x}
              y={positions[index].y + NODE_R + 6}
              textAnchor="middle"
              dominantBaseline="hanging"
              fill="#1d1a16"
              fontSize="12"
            >
              {shortName(name)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function layout(count) {
  const centerX = 180;
  const centerY = 140;
  if (count === 2) return [
    { x: 78, y: centerY },
    { x: 282, y: centerY },
  ];
  const radius = 96;
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    return {
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle),
    };
  });
}

function edgeGeometry(from, to, bend) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const sx = from.x + ux * (NODE_R + 4);
  const sy = from.y + uy * (NODE_R + 4);
  const tx = to.x - ux * (NODE_R + 6);
  const ty = to.y - uy * (NODE_R + 6);
  const mx = (sx + tx) / 2 + nx * bend;
  const my = (sy + ty) / 2 + ny * bend;
  return {
    d: bend === 0 ? `M ${sx} ${sy} L ${tx} ${ty}` : `M ${sx} ${sy} Q ${mx} ${my} ${tx} ${ty}`,
    lx: bend === 0 ? (sx + tx) / 2 + nx * 16 : mx,
    ly: bend === 0 ? (sy + ty) / 2 + ny * 16 : my,
  };
}

function graphLabel(names, pairs, items) {
  if (!pairs.length) return `No envy arrows among ${names.join(", ")}.`;
  return pairs
    .map((pair) => {
      const itemName = pair.witness >= 0 ? items[pair.witness] || "an item" : "an item";
      return `${names[pair.from]} envies ${names[pair.to]}'s bundle because of ${itemName}`;
    })
    .join(". ");
}
