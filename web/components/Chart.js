"use client";

import { useRef, useState } from "react";
import { nashKey, utilitiesOf } from "../lib/bundles";
import { COLORS, formatInt, shortName } from "../lib/format";

export function UtilityView({
  title,
  names,
  values,
  assignment,
  preview,
  optimal,
  greedyAssignment,
  cloud,
  showCloud,
  showEf,
  onPick,
  ruleName = "the rule's answer",
}) {
  if (names.length === 2) {
    return (
      <Scatter
        title={title}
        names={names}
        values={values}
        assignment={assignment}
        preview={preview}
        optimal={optimal}
        greedyAssignment={greedyAssignment}
        cloud={showCloud ? cloud : null}
        cloudReady={Boolean(cloud)}
        showEf={showEf}
        onPick={onPick}
      />
    );
  }
  return (
    <Bars
      title={title}
      names={names}
      values={values}
      assignment={assignment}
      preview={preview}
      optimal={optimal}
      greedyAssignment={greedyAssignment}
      ruleName={ruleName}
    />
  );
}

function capitalized(ruleName) {
  const label = ruleName.replace(/^the /, "");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function Scatter({
  title,
  names,
  values,
  assignment,
  preview,
  optimal,
  greedyAssignment,
  cloud,
  cloudReady,
  showEf,
  onPick,
}) {
  const chartRef = useRef(null);
  const [tip, setTip] = useState(null);
  const totals = values.map((row) => row.reduce((sum, value) => sum + value, 0));
  const currentUtils = utilitiesOf(values, assignment);
  const previewUtils = preview ? utilitiesOf(values, preview) : null;
  const greedyUtils = utilitiesOf(values, greedyAssignment);
  const xs = [totals[0], Number(currentUtils[0]), Number(optimal.utilities[0]), Number(greedyUtils[0])];
  const ys = [totals[1], Number(currentUtils[1]), Number(optimal.utilities[1]), Number(greedyUtils[1])];
  if (previewUtils) {
    xs.push(Number(previewUtils[0]));
    ys.push(Number(previewUtils[1]));
  }
  if (cloud) {
    for (const point of cloud.points) {
      xs.push(Number(point.utilities[0]));
      ys.push(Number(point.utilities[1]));
    }
  }
  const max0 = Math.max(1, ...xs) * 1.08;
  const max1 = Math.max(1, ...ys) * 1.08;
  const x0 = 64;
  const y0 = 18;
  const x1 = 700;
  const y1 = 348;
  const sx = (value) => x0 + (value / max0) * (x1 - x0);
  const sy = (value) => y1 - (value / max1) * (y1 - y0);
  const mnwProduct = productNumber(optimal.utilities);
  const currentProduct = productNumber(currentUtils);
  const previewProduct = previewUtils ? productNumber(previewUtils) : 0;
  const contours = rankedContours({ mnwProduct, currentProduct, previewProduct, max0, max1, sx, sy });
  const front = cloud && cloud.points.length > 1 ? paretoFront(cloud.points) : [];
  const paretoPath =
    front.length > 1
      ? front
          .slice()
          .sort((left, right) => (left.utilities[0] < right.utilities[0] ? -1 : 1))
          .map((point, index) => {
            const command = index === 0 ? "M" : "L";
            return `${command}${sx(Number(point.utilities[0])).toFixed(1)} ${sy(Number(point.utilities[1])).toFixed(1)}`;
          })
          .join(" ")
      : "";
  const half0 = totals[0] / 2;
  const half1 = totals[1] / 2;
  const cx = sx(Number(currentUtils[0]));
  const cy = sy(Number(currentUtils[1]));
  const px = previewUtils ? sx(Number(previewUtils[0])) : 0;
  const py = previewUtils ? sy(Number(previewUtils[1])) : 0;
  const showPreview = previewUtils && Math.hypot(px - cx, py - cy) > 1;

  let caption = "The axes are scaled separately. A curve is the set of utility pairs with the same product. The polyline connects points with no improving move, while real allocations are still the individual dots.";
  if (optimal.utilities[0] > 0n && optimal.utilities[1] > 0n) caption += ` The rule's answer lies on the curve for product ${formatInt(optimal.product)}.`;
  else caption += " Someone's utility is 0 in the rule's answer, so it does not lie on these curves.";
  if (!cloudReady) caption += " There are too many allocations to draw every point.";

  function showTip(event, text) {
    const rect = chartRef.current.getBoundingClientRect();
    setTip({
      text,
      x: event.clientX - rect.left + 12,
      y: event.clientY - rect.top + 12,
    });
  }

  return (
    <div className="figure-main">
      <h2>{title}</h2>
      <div className="chart" ref={chartRef}>
        <svg viewBox="0 0 760 420" role="img" aria-label={caption}>
          <defs>
            <clipPath id="utility-plot">
              <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
            </clipPath>
          </defs>
          {showEf && totals[0] > 0 && totals[1] > 0 ? (
            <rect
              x={sx(half0)}
              y={sy(max1)}
              width={Math.max(0, sx(max0) - sx(half0))}
              height={Math.max(0, sy(half1) - sy(max1))}
              fill="#7d9a78"
              opacity="0.18"
            />
          ) : null}
          {showEf && totals[0] > 0 && totals[1] > 0 ? (
            <text x={sx(half0) + 8} y={sy(max1) + 16} fill="#3f6b46" fontSize="12">
              Envy-free
            </text>
          ) : null}
          {tickValues(max0).map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={sx(tick)} x2={sx(tick)} y1={y0} y2={y1} stroke="#efeae1" />
              <text x={sx(tick)} y={y1 + 18} textAnchor="middle" fill="#6d675e" fontSize="12">
                {formatInt(tick)}
              </text>
            </g>
          ))}
          {tickValues(max1).map((tick) => (
            <g key={`y-${tick}`}>
              <line x1={x0} x2={x1} y1={sy(tick)} y2={sy(tick)} stroke="#efeae1" />
              <text x={x0 - 8} y={sy(tick)} textAnchor="end" dominantBaseline="middle" fill="#6d675e" fontSize="12">
                {formatInt(tick)}
              </text>
            </g>
          ))}
          <line x1={x0} x2={x1} y1={y1} y2={y1} stroke="#1d1a16" />
          <line x1={x0} x2={x0} y1={y0} y2={y1} stroke="#1d1a16" />
          <text x={(x0 + x1) / 2} y="408" textAnchor="middle" fill="#1d1a16" fontSize="13">
            {shortName(names[0])}&apos;s utility
          </text>
          <text
            x="16"
            y={(y0 + y1) / 2}
            textAnchor="middle"
            fill="#1d1a16"
            fontSize="13"
            transform={`rotate(-90 16 ${(y0 + y1) / 2})`}
          >
            {shortName(names[1])}&apos;s utility
          </text>
          {showEf && half0 > 0 ? (
            <line x1={sx(half0)} x2={sx(half0)} y1={y0} y2={y1} stroke="#6f8f6a" strokeDasharray="4 4" />
          ) : null}
          {showEf && half1 > 0 ? (
            <line x1={x0} x2={x1} y1={sy(half1)} y2={sy(half1)} stroke="#6f8f6a" strokeDasharray="4 4" />
          ) : null}
          {paretoPath ? <path d={paretoPath} fill="none" stroke="#1d1a16" strokeWidth="1.4" /> : null}
          <g clipPath="url(#utility-plot)">
            {contours.map((contour) => (
              <path
                key={`${contour.product}-${contour.rank}`}
                d={contour.d}
                fill="none"
                stroke={contour.stroke}
                strokeWidth={contour.width}
                strokeDasharray={contour.dash}
              />
            ))}
          </g>
          {cloud
            ? cloud.points.map((point) => {
                const pointX = sx(Number(point.utilities[0]));
                const pointY = sy(Number(point.utilities[1]));
                const text = pointTip(point);
                return (
                  <g key={point.utilities.join(",")}>
                    <circle cx={pointX} cy={pointY} r="3.5" fill="#b7b1a6" />
                    <circle
                      className="hit"
                      cx={pointX}
                      cy={pointY}
                      r="11"
                      fill="transparent"
                      onPointerEnter={(event) => showTip(event, text)}
                      onPointerMove={(event) => showTip(event, text)}
                      onPointerLeave={() => setTip(null)}
                      onClick={() => onPick(point.assignment)}
                    />
                  </g>
                );
              })
            : null}
          <polygon
            points={diamondPoints(sx(Number(greedyUtils[0])), sy(Number(greedyUtils[1])), 8)}
            fill="#d4652f"
          />
          <circle
            cx={sx(Number(optimal.utilities[0]))}
            cy={sy(Number(optimal.utilities[1]))}
            r="8"
            fill="none"
            stroke="#0b6e6a"
            strokeWidth="2.5"
          />
          {showPreview ? (
            <>
              <line x1={cx} y1={cy} x2={px} y2={py} stroke="#1d1a16" strokeDasharray="4 4" />
              <circle cx={px} cy={py} r="5" fill="white" stroke="#1d1a16" strokeWidth="2" />
            </>
          ) : null}
          <circle cx={cx} cy={cy} r="4.5" fill="#1d1a16" stroke="white" strokeWidth="1.5" />
        </svg>
        {tip ? (
          <div className="tip" style={{ left: tip.x, top: tip.y }}>
            {tip.text}
          </div>
        ) : null}
        <ul className="legend">
          <li>
            <i className="ink" />
            Now
          </li>
          <li>
            <i className="ring" />
            Rule&apos;s answer
          </li>
          <li>
            <i className="diamond" />
            Maximum total
          </li>
          {cloud ? (
            <li>
              <i className="gray" />
              Every allocation; the line connects points with no improving move
            </li>
          ) : null}
        </ul>
      </div>
      <p className="caption">{caption}</p>
    </div>
  );
}

function Bars({ title, names, values, assignment, preview, optimal, greedyAssignment, ruleName }) {
  const shown = utilitiesOf(values, preview || assignment);
  const greedyUtils = utilitiesOf(values, greedyAssignment);
  const totals = values.map((row) => row.reduce((sum, value) => sum + value, 0));
  const scale = Math.max(1, ...totals, ...shown.map(Number), ...optimal.utilities.map(Number), ...greedyUtils.map(Number));
  return (
    <div className="figure-main">
      <h2>{title}</h2>
      <Lines names={names} shown={shown} optimal={optimal} greedyUtils={greedyUtils} ruleName={ruleName} />
      <div className="bars">
        {names.map((name, index) => (
          <div className="bar-row" key={name}>
            <span className="bar-name" style={{ color: COLORS[index % COLORS.length] }}>
              {shortName(name)}
            </span>
            <div className="bar-track">
              <div
                className={preview ? "bar-fill preview" : "bar-fill"}
                style={{
                  width: `${(Number(shown[index]) / scale) * 100}%`,
                  background: COLORS[index % COLORS.length],
                }}
              />
              <span
                className="tick mnw"
                title={capitalized(ruleName)}
                style={{ left: `${clampPercent(Number(optimal.utilities[index]) / scale)}%` }}
              />
              <span
                className="tick sum"
                title="Maximum total"
                style={{ left: `${clampPercent(Number(greedyUtils[index]) / scale)}%` }}
              />
            </div>
            <span className="num">{formatInt(shown[index])}</span>
          </div>
        ))}
      </div>
      <p className="caption">
        The bars share one scale. The ring tick is {ruleName}, and the diamond tick is the maximum total.
      </p>
    </div>
  );
}

function Lines({ names, shown, optimal, greedyUtils, ruleName }) {
  const now = shown.map(Number);
  const rule = optimal.utilities.map(Number);
  const sumLine = greedyUtils.map(Number);
  const max = Math.max(1, ...now, ...rule, ...sumLine) * 1.08;
  const x0 = 72;
  const x1 = 730;
  const y0 = 18;
  const y1 = 286;
  const sx = (index) => (names.length === 1 ? (x0 + x1) / 2 : x0 + (index / (names.length - 1)) * (x1 - x0));
  const sy = (value) => y1 - (value / max) * (y1 - y0);
  const path = (series) =>
    series.map((value, index) => `${index === 0 ? "M" : "L"}${sx(index).toFixed(1)} ${sy(value).toFixed(1)}`).join(" ");
  const caption = `Each line is one allocation, read across the people. A higher point is a larger utility. Black is now, teal is ${ruleName}, and orange is the maximum total. Where black sits above teal, that person has more than in ${ruleName}.`;

  return (
    <div className="chart">
      <svg viewBox="0 0 760 340" role="img" aria-label={caption}>
        {tickValues(max).map((tick) => (
          <g key={`y-${tick}`}>
            <line x1={x0} x2={x1} y1={sy(tick)} y2={sy(tick)} stroke="#efeae1" />
            <text x={x0 - 8} y={sy(tick)} textAnchor="end" dominantBaseline="middle" fill="#6d675e" fontSize="12">
              {formatInt(tick)}
            </text>
          </g>
        ))}
        {names.map((name, index) => (
          <line key={`guide-${name}`} x1={sx(index)} x2={sx(index)} y1={y0} y2={y1} stroke="#efeae1" />
        ))}
        <line x1={x0} x2={x1} y1={y1} y2={y1} stroke="#1d1a16" />
        <path d={path(rule)} fill="none" stroke="#0b6e6a" strokeWidth="2" />
        <path d={path(now)} fill="none" stroke="#1d1a16" strokeWidth="2.4" />
        <path d={path(sumLine)} fill="none" stroke="#d4652f" strokeWidth="2.2" strokeDasharray="7 5" />
        {names.map((name, index) => {
          const x = sx(index);
          return (
            <g key={name}>
              <polygon points={diamondPoints(x, sy(sumLine[index]), 6)} fill="#d4652f" />
              <circle cx={x} cy={sy(rule[index])} r="7" fill="none" stroke="#0b6e6a" strokeWidth="2.5" />
              <circle cx={x} cy={sy(now[index])} r="4.5" fill="#1d1a16" stroke="white" strokeWidth="1.5" />
              <text x={x} y="318" textAnchor="middle" fill={COLORS[index % COLORS.length]} fontSize="13" fontWeight="650">
                {shortName(name)}
              </text>
              <title>{`${name}. Now ${formatInt(now[index])}. ${capitalized(ruleName)} ${formatInt(rule[index])}. Maximum total ${formatInt(sumLine[index])}.`}</title>
            </g>
          );
        })}
      </svg>
      <ul className="legend">
        <li>
          <i className="ink" />
          Now
        </li>
        <li>
          <i className="ring" />
          {capitalized(ruleName)}
        </li>
        <li>
          <i className="diamond" />
          Maximum total
        </li>
      </ul>
      <p className="caption">{caption}</p>
    </div>
  );
}

function productNumber(utilities) {
  if (!utilities || utilities.length < 2 || utilities[0] <= 0n || utilities[1] <= 0n) return 0;
  const product = utilities[0] * utilities[1];
  if (product > BigInt(Number.MAX_SAFE_INTEGER)) return 0;
  return Number(product);
}

function rankedContours({ mnwProduct, currentProduct, previewProduct, max0, max1, sx, sy }) {
  const ranked = [];
  function add(product, stroke, width, dash, rank) {
    if (!(product > 0)) return;
    const d = contourPath(product, max0, max1, sx, sy);
    if (!d) return;
    ranked.push({ product, stroke, width, dash, rank, d });
  }
  add(previewProduct, "#8a8175", "1.4", "2 4", 2);
  add(currentProduct, "#1d1a16", "1.5", "6 4", 3);
  add(mnwProduct, "#0b6e6a", "2.2", "none", 4);
  const byProduct = new Map();
  for (const entry of ranked) {
    const existing = byProduct.get(entry.product);
    if (!existing || entry.rank > existing.rank) byProduct.set(entry.product, entry);
  }
  return [...byProduct.values()];
}

function pointTip(point) {
  const utils = point.utilities.map((utility) => formatInt(utility)).join(", ");
  const key = nashKey(point.utilities);
  const counted = key.count === 1 ? "1 person has something they value" : `${key.count} people have something they value`;
  return `Utilities ${utils}. ${point.copies} allocations. ${counted}, product ${formatInt(key.product)}. Click to load the one found first.`;
}

function diamondPoints(x, y, radius) {
  return `${x},${y - radius} ${x + radius},${y} ${x},${y + radius} ${x - radius},${y}`;
}

function tickValues(max) {
  const rough = Math.max(max / 4, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  let step = magnitude;
  if (residual >= 5) step = 5 * magnitude;
  else if (residual >= 2) step = 2 * magnitude;
  if (step < 1) step = 1;
  const ticks = [];
  for (let value = 0; value <= max + step * 0.01 && ticks.length < 8; value += step) ticks.push(Math.round(value));
  return ticks;
}

function contourPath(product, max0, max1, sx, sy) {
  const commands = [];
  let drawing = false;
  const steps = 96;
  for (let step = 1; step <= steps; step += 1) {
    const u0 = (max0 * step) / steps;
    const u1 = product / u0;
    if (u1 < 0 || u1 > max1) {
      drawing = false;
      continue;
    }
    const command = drawing ? "L" : "M";
    commands.push(`${command}${sx(u0).toFixed(1)} ${sy(u1).toFixed(1)}`);
    drawing = true;
  }
  return commands.join(" ");
}

function paretoFront(points) {
  const sorted = points.slice().sort((left, right) => {
    if (left.utilities[0] !== right.utilities[0]) return left.utilities[0] > right.utilities[0] ? -1 : 1;
    return left.utilities[1] > right.utilities[1] ? -1 : 1;
  });
  const front = [];
  let best = -1n;
  for (const point of sorted) {
    if (point.utilities[1] > best) {
      front.push(point);
      best = point.utilities[1];
    }
  }
  return front;
}

function clampPercent(fraction) {
  return Math.min(100, Math.max(0, fraction * 100));
}
