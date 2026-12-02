"use client";

import { formatInt } from "../lib/format";

export function ScoreTable({ current, optimal, greedy, preview, ruleLabel = "Rule's answer" }) {
  const countLags = current.count < optimal.count;
  return (
    <div>
      {preview ? (
        <p className="preview-strip">
          Preview: count {preview.count}, product {formatInt(preview.product)}
        </p>
      ) : null}
      <table className="score">
        <thead>
          <tr>
            <th />
            <th>Now</th>
            <th className="mnw-col">{ruleLabel}</th>
            <th>Maximum total</th>
          </tr>
        </thead>
        <tbody>
          <ScoreRow label="People with something they value" values={[current.count, optimal.count, greedy.count]} kind="count" countLags={countLags} />
          <ScoreRow
            label="Product of utilities"
            values={[current.product, optimal.product, greedy.product]}
            kind="product"
            countLags={countLags}
          />
        </tbody>
      </table>
      <p className="score-note">First compare how many people got something they value. Only when those counts match do we multiply their utilities.</p>
    </div>
  );
}

function ScoreRow({ label, values, kind, countLags }) {
  return (
    <tr>
      <th>{label}</th>
      {values.map((value, index) => {
        const classes = ["num"];
        if (index === 1) classes.push("mnw-col");
        if (index === 0) {
          if (kind === "product" && countLags) classes.push("dim");
          else if (value === values[1]) classes.push("match");
          else if (value < values[1]) classes.push("lag");
        }
        return (
          <td key={index} className={classes.join(" ")}>
            {formatInt(value)}
          </td>
        );
      })}
    </tr>
  );
}
