"use client";

import { useMemo } from "react";
import { bigLog, geometricGap, scoreSpread } from "../lib/compare";
import { formatInt, sameAssignment } from "../lib/format";

// Mean round-robin loss against exact MNW per spread band, from
// benchmark_results/summary.txt (4x8, seed 2027).
const SPREAD_BANDS = [
  { below: 0.4, label: "fairly even", loss: "3.5%" },
  { below: 0.8, label: "somewhat uneven", loss: "7%" },
  { below: 1.2, label: "concentrated on a few items", loss: "13.5%" },
  { below: Infinity, label: "very concentrated on a few items", loss: "17%" },
];

export function TurnsCompare({ names, values, rule, exact, range, activeAssignment, onShow }) {
  const spread = useMemo(() => scoreSpread(values), [values]);
  if (range.skipped) {
    return (
      <section className="turns-section">
        <h2>If you took turns instead</h2>
        <p className="log-note">
          With {range.users} people there are too many picking orders to compare all of them here. One order at a time is on the round-robin page.
        </p>
      </section>
    );
  }

  const users = names.length;
  const ruleName = exact ? "the rule's answer" : "the approximate answer";
  const band = SPREAD_BANDS.find((entry) => spread < entry.below);

  const ruleLog = rule.count === users ? bigLog(rule.product) : null;
  const gaps = range.logs.map((log) => (log == null || ruleLog == null ? null : 1 - Math.exp((log - ruleLog) / users)));
  const comparable = gaps.every((gap) => gap != null);
  const meanGap = comparable ? gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length : null;
  const bestGap = geometricGap(range.best.product, rule.product, users);
  const worstGap = geometricGap(range.worst.product, rule.product, users);
  const beats = comparable ? gaps.filter((gap) => gap < -1e-12).length : 0;

  const allSame = range.best.count === range.worst.count && range.best.product === range.worst.product;
  const rows = [
    { label: exact ? "Rule's answer" : "Approximate answer", order: null, key: rule, gap: 0, show: null },
    ...(allSame
      ? [{ label: "Every order", order: null, key: range.best, gap: bestGap, show: range.best.assignment }]
      : [
          { label: "Best order", order: range.best.order, key: range.best, gap: bestGap, show: range.best.assignment },
          { label: "Worst order", order: range.worst.order, key: range.worst, gap: worstGap, show: range.worst.assignment },
        ]),
  ];

  return (
    <section className="turns-section">
      <h2>If you took turns instead</h2>
      <p className="log-note">
        Round-robin on these same scores: in a fixed order that repeats, each person takes the item they score highest among those left. There {range.orders === 1 ? "is 1 order" : `are ${formatInt(range.orders)} orders`} ({formatInt(range.distinct)} different allocations). In every one of them, hiding one item removes the envy. What changes with the order is how well off people are.
      </p>
      <table className="score turns">
        <thead>
          <tr>
            <th />
            <th>Who picks first</th>
            <th>People with something they value</th>
            <th>Product of utilities</th>
            <th>Typical utility against {ruleName}</th>
            <th>On screen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const showing = row.show != null && sameAssignment(activeAssignment, row.show);
            return (
              <tr key={row.label}>
                <th>{row.label}</th>
                <td>{row.order ? row.order.map((user) => names[user]).join(" → ") : "—"}</td>
                <td className="num">{row.key.count}</td>
                <td className="num">{formatInt(row.key.product)}</td>
                <td className="num">{gapText(row.gap)}</td>
                <td>
                  {row.show ? (
                    <button
                      type="button"
                      onClick={() => onShow(row.show)}
                      disabled={!onShow || showing}
                      aria-label={showing ? `Showing the ${row.label.toLowerCase()}` : `Show the ${row.label.toLowerCase()}`}
                    >
                      {showing ? "Showing this allocation" : "Show this allocation instead"}
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="log-note">Each button puts that order on the chart and the envy graph. The scores stay as they are.</p>
      <p className="score-note">Typical utility is the geometric mean: the product of utilities, shared out per person. It is the quantity MNW makes as large as possible.</p>
      <p className="status">{summary({ meanGap, bestGap, worstGap, beats, orders: range.orders, exact, ruleName })}</p>
      <p className="log-note">
        Each person&apos;s scores here are {band.label} (spread {spread.toFixed(2)}: the standard deviation of a person&apos;s scores divided by their mean, averaged over people). In our benchmark of random 4-person, 8-item tables with spread like this, round-robin lost about {band.loss} of typical utility against exact MNW, averaged over picking orders. The more a person&apos;s value sits on a few items, the more taking turns loses, because it hands out items one at a time regardless of how much each one matters.
      </p>
    </section>
  );
}

function gapText(gap) {
  if (gap == null) return "not comparable";
  if (Math.abs(gap) < 0.0005) return "same";
  return gap > 0 ? `${(gap * 100).toFixed(1)}% lower` : `${(-gap * 100).toFixed(1)}% higher`;
}

function summary({ meanGap, bestGap, worstGap, beats, orders, exact, ruleName }) {
  if (meanGap == null) {
    return `In some orders somebody ends up with nothing they value, so the products are not compared with ${ruleName}.`;
  }
  if (Math.abs(bestGap) < 0.0005 && Math.abs(worstGap) < 0.0005) {
    return `Every order gives the same count and product as ${ruleName}. For these scores, taking turns would do just as well.`;
  }
  const say = (gap) => (gapText(gap) === "same" ? "the same" : gapText(gap));
  const spreadText = `Compared with ${ruleName}, typical utility is ${say(bestGap)} in the best order, ${say(worstGap)} in the worst, and ${say(meanGap)} on average.`;
  if (exact || beats === 0) return spreadText;
  return `${spreadText} ${beats} of the ${formatInt(orders)} orders beat the approximate answer here.`;
}
