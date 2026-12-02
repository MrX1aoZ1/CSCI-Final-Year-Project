"""Benchmarks for round-robin, exact MNW, and 2-approximate MNW.

Each experiment asks one question that the website has to answer:

small   With the exact MNW known (3x6 and 4x8), how much does round-robin
        lose, and how does that depend on how concentrated each person's
        scores are and on how much people agree?
large   At the sizes where exact MNW can exceed 7 seconds (6x12 and 8x12),
        what does the approximation gain over round-robin, and how often is
        it EF1?
timing  How often does mnw.exe exceed the 7-second limit, by size and by
        how concentrated the scores are?

Instances come from two knobs. ``share`` mixes a common base vector into
everyone's scores, so a larger share means people agree more. ``power``
raises every score in (0, 1) to that power before scaling to 1..100, so a
larger power concentrates a person's value on fewer items.

The figures use two numbers that the website can compute from any score
table, not the knobs: spread is the mean over people of the coefficient of
variation of their row, and agreement is the mean pairwise Spearman
correlation between rows.

Welfare is compared by the geometric mean of utilities, the n-th root of
the Nash product. "Loss" is how far below the best geometric mean an
allocation is.

Results go to benchmark_results/: one CSV row per instance, SVG figures,
and summary.txt. Only the standard library is used.

    python benchmark.py small|large|timing|all [--seed N] [--quick]
    python benchmark.py report      # redraw summary and figures from the CSVs

The formal results use --seed 2027. Trial runs used other seeds.
"""

import argparse
import csv
import math
import os
import random
import statistics
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations, permutations
from pathlib import Path

from fairness import assess
from mnw import Solver
from nsw_approx import approximate

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "benchmark_results"
SHARES = [0.0, 0.25, 0.5, 0.75, 1.0]
POWERS = [0.5, 1, 2, 4, 8]
SPREAD_BINS = [(0.0, 0.4, "flat"), (0.4, 0.8, "mild"), (0.8, 1.2, "concentrated"), (1.2, math.inf, "very concentrated")]
AGREEMENT_BINS = [(-1.01, 0.2, "little agreement"), (0.2, 0.6, "partial agreement"), (0.6, 0.95, "strong agreement"), (0.95, 1.01, "identical rankings")]
TIME_LIMIT = 7.0


def make_instance(rng, users, items, share, power):
    base = [rng.random() for _ in range(items)]
    values = []
    for _ in range(users):
        own = [rng.random() for _ in range(items)]
        mixed = [share * b + (1 - share) * o for b, o in zip(base, own)]
        values.append([round(1 + 99 * x**power) for x in mixed])
    return values


def spread(values):
    rows = [row for row in values if sum(row) > 0]
    return statistics.mean(statistics.pstdev(row) / statistics.mean(row) for row in rows)


def _ranks(row):
    order = sorted(range(len(row)), key=lambda item: row[item])
    ranks = [0.0] * len(row)
    start = 0
    while start < len(order):
        end = start
        while end + 1 < len(order) and row[order[end + 1]] == row[order[start]]:
            end += 1
        for position in range(start, end + 1):
            ranks[order[position]] = (start + end) / 2
        start = end + 1
    return ranks


def _spearman(left, right):
    a, b = _ranks(left), _ranks(right)
    ma, mb = statistics.mean(a), statistics.mean(b)
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    den = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    return num / den if den else 1.0


def agreement(values):
    return statistics.mean(_spearman(a, b) for a, b in combinations(values, 2))


def nash_product(utilities):
    product = 1
    for utility in utilities:
        if utility <= 0:
            return 0
        product *= utility
    return product


def geometric_ratio(product, reference, users):
    """(product / reference) ** (1 / users), or None when either is 0."""
    if product <= 0 or reference <= 0:
        return None
    return math.exp((math.log(product) - math.log(reference)) / users)


def round_robin_outcomes(values):
    """Every picking order, with sincere picks and ties to the lowest index.

    Returns a dict from assignment tuple to the number of orders producing it.
    """
    users, items = len(values), len(values[0])
    prefs = [sorted(range(items), key=lambda item: (-row[item], item)) for row in values]
    outcomes = {}
    for order in permutations(range(users)):
        taken = [False] * items
        pointer = [0] * users
        assignment = [0] * items
        for turn in range(items):
            user = order[turn % users]
            pref = prefs[user]
            index = pointer[user]
            while taken[pref[index]]:
                index += 1
            item = pref[index]
            taken[item] = True
            pointer[user] = index + 1
            assignment[item] = user
        key = tuple(assignment)
        outcomes[key] = outcomes.get(key, 0) + 1
    return outcomes


def utilities_of(values, assignment):
    utilities = [0] * len(values)
    for item, owner in enumerate(assignment):
        utilities[owner] += values[owner][item]
    return utilities


def round_robin_summary(values, check_pareto):
    outcomes = round_robin_outcomes(values)
    orders = sum(outcomes.values())
    products = []
    po_orders = 0
    for assignment, count in outcomes.items():
        report = assess(values, list(assignment), check_pareto=check_pareto)
        if not report["ef1"]:
            raise AssertionError(f"Round-robin was not EF1 on {values} with {assignment}.")
        if check_pareto and report["pareto"]["optimal"]:
            po_orders += count
        products.append((nash_product(utilities_of(values, assignment)), count))
    return {
        "orders": orders,
        "distinct": len(outcomes),
        "products": products,
        "po_share": po_orders / orders if check_pareto else None,
    }


def mean_ratio(products, reference, users):
    total = 0.0
    orders = 0
    for product, count in products:
        ratio = geometric_ratio(product, reference, users)
        if ratio is None:
            return None
        total += ratio * count
        orders += count
    return total / orders


def run_small(seed, per_cell):
    rows = []
    rng = random.Random(seed)
    for users, items in [(3, 6), (4, 8)]:
        check_pareto = users ** items <= 1000
        started = time.perf_counter()
        for share in SHARES:
            for power in POWERS:
                for index in range(per_cell):
                    values = make_instance(rng, users, items, share, power)
                    solver = Solver(values, True)
                    solver.search(0)
                    exact = solver.outcome()
                    exact_report = assess(values, exact["assignment"], check_pareto=check_pareto)
                    if not exact_report["ef1"] or (check_pareto and not exact_report["pareto"]["optimal"]):
                        raise AssertionError(f"Exact MNW missed EF1 or PO on {values}.")
                    best = exact["product"]
                    rr = round_robin_summary(values, check_pareto)
                    rr_ratios = [geometric_ratio(p, best, users) for p, _ in rr["products"]]
                    approx = approximate(values)
                    approx_product = nash_product(approx["utilities"])
                    approx_ratio = geometric_ratio(approx_product, best, users)
                    if approx["cleared"] and (approx_ratio is None or approx_ratio < 0.5 - 1e-12):
                        raise AssertionError(f"Approximation broke its factor of 2 on {values}.")
                    rows.append({
                        "size": f"{users}x{items}",
                        "share": share,
                        "power": power,
                        "index": index,
                        "spread": round(spread(values), 4),
                        "agreement": round(agreement(values), 4),
                        "rr_orders": rr["orders"],
                        "rr_distinct": rr["distinct"],
                        "rr_loss_mean": round(1 - mean_ratio(rr["products"], best, users), 5),
                        "rr_loss_worst": round(1 - min(rr_ratios), 5),
                        "rr_loss_best": round(1 - max(rr_ratios), 5),
                        "rr_po_share": "" if rr["po_share"] is None else round(rr["po_share"], 4),
                        "approx_loss": "" if approx_ratio is None else round(1 - approx_ratio, 5),
                        "approx_ef1": int(assess(values, approx["assignment"], check_pareto=False)["ef1"]),
                        "approx_cleared": int(approx["cleared"]),
                        "approx_prop1": int(approx["prop1"]),
                        "values": ";".join(",".join(map(str, row)) for row in values),
                    })
        print(f"small {users}x{items}: {len(SHARES) * len(POWERS) * per_cell} instances in {time.perf_counter() - started:.0f} s")
    return rows


def run_large(seed, per_cell):
    rows = []
    rng = random.Random(seed + 1)
    for users, items in [(6, 12), (8, 12)]:
        started = time.perf_counter()
        for share in SHARES:
            for power in POWERS:
                for index in range(per_cell):
                    values = make_instance(rng, users, items, share, power)
                    rr = round_robin_summary(values, check_pareto=False)
                    approx = approximate(values)
                    approx_product = nash_product(approx["utilities"])
                    gains = [geometric_ratio(approx_product, p, users) for p, _ in rr["products"]]
                    if any(g is None for g in gains):
                        raise AssertionError(f"A zero utility appeared on {values}.")
                    mean_gain = sum(g * c for g, (_, c) in zip(gains, rr["products"])) / rr["orders"]
                    beats = sum(c for g, (_, c) in zip(gains, rr["products"]) if g > 1 + 1e-12)
                    rows.append({
                        "size": f"{users}x{items}",
                        "share": share,
                        "power": power,
                        "index": index,
                        "spread": round(spread(values), 4),
                        "agreement": round(agreement(values), 4),
                        "rr_orders": rr["orders"],
                        "rr_distinct": rr["distinct"],
                        "approx_gain_mean": round(mean_gain - 1, 5),
                        "approx_gain_vs_best_rr": round(min(gains) - 1, 5),
                        "approx_gain_vs_worst_rr": round(max(gains) - 1, 5),
                        "approx_beats_rr_share": round(beats / rr["orders"], 4),
                        "approx_ef1": int(assess(values, approx["assignment"], check_pareto=False)["ef1"]),
                        "approx_cleared": int(approx["cleared"]),
                        "approx_prop1": int(approx["prop1"]),
                        "values": ";".join(",".join(map(str, row)) for row in values),
                    })
        print(f"large {users}x{items}: {len(SHARES) * len(POWERS) * per_cell} instances in {time.perf_counter() - started:.0f} s")
    return rows


def _mnw_exe():
    override = os.environ.get("MNW_EXE")
    if override:
        return override
    return str(ROOT / ("mnw.exe" if os.name == "nt" else "mnw"))


def _time_exact(values):
    text = f"{len(values)} {len(values[0])}\n" + "\n".join(" ".join(map(str, row)) for row in values) + "\n"
    started = time.perf_counter()
    try:
        result = subprocess.run([_mnw_exe(), "--batch"], input=text, capture_output=True, text=True, timeout=TIME_LIMIT)
    except subprocess.TimeoutExpired:
        return None
    if result.returncode != 0:
        raise RuntimeError(f"mnw.exe failed: {result.stdout or result.stderr}")
    return time.perf_counter() - started


def run_timing(seed, per_cell):
    if not Path(_mnw_exe()).exists():
        raise SystemExit("mnw.exe was not found. Open the MNW page once to compile it, or set MNW_EXE.")
    rng = random.Random(seed + 2)
    jobs = []
    for users, items in [(6, 12), (8, 10), (8, 12)]:
        for share in [0.0, 0.5, 1.0]:
            for power in POWERS:
                for index in range(per_cell):
                    jobs.append((users, items, share, power, index, make_instance(rng, users, items, share, power)))
    started = time.perf_counter()
    with ThreadPoolExecutor(max_workers=4) as pool:
        times = list(pool.map(lambda job: _time_exact(job[5]), jobs))
    print(f"timing: {len(jobs)} runs in {time.perf_counter() - started:.0f} s")
    rows = []
    for (users, items, share, power, index, values), seconds in zip(jobs, times):
        rows.append({
            "size": f"{users}x{items}",
            "share": share,
            "power": power,
            "index": index,
            "spread": round(spread(values), 4),
            "agreement": round(agreement(values), 4),
            "seconds": "" if seconds is None else round(seconds, 3),
            "timed_out": int(seconds is None),
            "values": ";".join(",".join(map(str, row)) for row in values),
        })
    return rows


def write_csv(name, rows):
    OUT.mkdir(exist_ok=True)
    with open(OUT / name, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def read_csv(name):
    path = OUT / name
    if not path.exists():
        return None
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def in_bin(value, low, high):
    return low <= value < high


def grouped(rows, size, key, bins, field):
    """Mean of ``field`` per bin of ``key``, with the count, for one size."""
    result = []
    for low, high, label in bins:
        group = [float(r[field]) for r in rows if r["size"] == size and in_bin(float(r[key]), low, high) and r[field] != ""]
        result.append((label, statistics.mean(group) if group else None, len(group)))
    return result


def pct(value, digits=1):
    return "-" if value is None else f"{100 * value:.{digits}f}%"


def summarize(small, large, timing):
    lines = []
    if small:
        for size in sorted({r["size"] for r in small}):
            lines.append(f"== Small instances, {size}: loss against exact MNW (geometric mean of utilities) ==")
            lines.append(f"{'spread':<20}{'n':>5}{'RR mean':>10}{'RR worst':>10}{'RR best':>10}{'RR PO':>9}{'approx':>9}{'approx EF1':>12}")
            for low, high, label in SPREAD_BINS:
                group = [r for r in small if r["size"] == size and in_bin(float(r["spread"]), low, high)]
                if not group:
                    continue
                po = [float(r["rr_po_share"]) for r in group if r["rr_po_share"] != ""]
                lines.append(
                    f"{label:<20}{len(group):>5}"
                    f"{pct(statistics.mean(float(r['rr_loss_mean']) for r in group)):>10}"
                    f"{pct(statistics.mean(float(r['rr_loss_worst']) for r in group)):>10}"
                    f"{pct(statistics.mean(float(r['rr_loss_best']) for r in group)):>10}"
                    f"{(pct(statistics.mean(po), 0) if po else '-'):>9}"
                    f"{pct(statistics.mean(float(r['approx_loss']) for r in group if r['approx_loss'] != '')):>9}"
                    f"{pct(statistics.mean(int(r['approx_ef1']) for r in group), 0):>12}"
                )
            lines.append("")
            lines.append(f"RR mean loss by spread (rows) and agreement (columns), {size}:")
            lines.append(f"{'':<20}" + "".join(f"{label:>22}" for _, _, label in AGREEMENT_BINS))
            for low, high, label in SPREAD_BINS:
                cells = []
                for alow, ahigh, _ in AGREEMENT_BINS:
                    group = [float(r["rr_loss_mean"]) for r in small
                             if r["size"] == size and in_bin(float(r["spread"]), low, high) and in_bin(float(r["agreement"]), alow, ahigh)]
                    cells.append(f"{pct(statistics.mean(group)) if group else '-'} (n={len(group)})")
                lines.append(f"{label:<20}" + "".join(f"{cell:>22}" for cell in cells))
            lines.append("")
    if large:
        for size in sorted({r["size"] for r in large}):
            lines.append(f"== Large instances, {size}: approximation against round-robin over every picking order ==")
            lines.append(f"{'spread':<20}{'n':>5}{'gain mean':>11}{'vs best RR':>12}{'vs worst RR':>13}{'beats RR':>10}{'approx EF1':>12}")
            for low, high, label in SPREAD_BINS:
                group = [r for r in large if r["size"] == size and in_bin(float(r["spread"]), low, high)]
                if not group:
                    continue
                lines.append(
                    f"{label:<20}{len(group):>5}"
                    f"{pct(statistics.mean(float(r['approx_gain_mean']) for r in group)):>11}"
                    f"{pct(statistics.mean(float(r['approx_gain_vs_best_rr']) for r in group)):>12}"
                    f"{pct(statistics.mean(float(r['approx_gain_vs_worst_rr']) for r in group)):>13}"
                    f"{pct(statistics.mean(float(r['approx_beats_rr_share']) for r in group), 0):>10}"
                    f"{pct(statistics.mean(int(r['approx_ef1']) for r in group), 0):>12}"
                )
            cleared = statistics.mean(int(r["approx_cleared"]) for r in large if r["size"] == size)
            lines.append(f"market cleared on {pct(cleared, 0)} of instances")
            lines.append("")
    if timing:
        lines.append(f"== Exact MNW (mnw.exe) against the {TIME_LIMIT:.0f}-second limit ==")
        lines.append(f"{'spread':<20}" + "".join(f"{size:>18}" for size in sorted({r['size'] for r in timing})))
        for low, high, label in SPREAD_BINS:
            cells = []
            for size in sorted({r["size"] for r in timing}):
                group = [r for r in timing if r["size"] == size and in_bin(float(r["spread"]), low, high)]
                late = sum(int(r["timed_out"]) for r in group)
                cells.append(f"{late}/{len(group)} timed out" if group else "-")
            lines.append(f"{label:<20}" + "".join(f"{cell:>18}" for cell in cells))
        lines.append("")
    text = "\n".join(lines)
    (OUT / "summary.txt").write_text(text, encoding="utf-8")
    print(text)


PALETTE = ["#1f77b4", "#d62728", "#2ca02c", "#9467bd", "#ff7f0e", "#8c564b"]


def svg_chart(name, title, xlabels, series, ylabel, ymax, ymin=0.0):
    """A line chart. ``series`` is a list of (label, [value or None per x], dashed)."""
    width, height = 640, 400
    left, right, top, bottom = 70, 200, 50, 60
    plot_w, plot_h = width - left - right, height - top - bottom

    def x_at(index):
        return left + (plot_w * (index + 0.5) / len(xlabels))

    def y_at(value):
        return top + plot_h * (1 - (value - ymin) / (ymax - ymin))

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" font-family="Helvetica, Arial, sans-serif" font-size="12">',
        f'<rect width="{width}" height="{height}" fill="white"/>',
        f'<text x="{left}" y="28" font-size="15" font-weight="bold">{title}</text>',
    ]
    for step in range(6):
        value = ymin + (ymax - ymin) * step / 5
        y = y_at(value)
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="#ddd"/>')
        parts.append(f'<text x="{left - 8}" y="{y + 4:.1f}" text-anchor="end">{100 * value:.0f}%</text>')
    parts.append(f'<line x1="{left}" y1="{top}" x2="{left}" y2="{top + plot_h}" stroke="#333"/>')
    parts.append(f'<line x1="{left}" y1="{top + plot_h}" x2="{left + plot_w}" y2="{top + plot_h}" stroke="#333"/>')
    for index, label in enumerate(xlabels):
        parts.append(f'<text x="{x_at(index):.1f}" y="{top + plot_h + 20}" text-anchor="middle">{label}</text>')
    parts.append(f'<text x="{left + plot_w / 2:.1f}" y="{height - 15}" text-anchor="middle">spread of each person\'s scores</text>')
    parts.append(f'<text transform="translate(18,{top + plot_h / 2:.1f}) rotate(-90)" text-anchor="middle">{ylabel}</text>')
    for number, (label, values, dashed) in enumerate(series):
        color = PALETTE[number % len(PALETTE)]
        dash = ' stroke-dasharray="6,4"' if dashed else ""
        points = [(x_at(i), y_at(v)) for i, v in enumerate(values) if v is not None]
        if len(points) > 1:
            path = " ".join(f"{x:.1f},{y:.1f}" for x, y in points)
            parts.append(f'<polyline points="{path}" fill="none" stroke="{color}" stroke-width="2.5"{dash}/>')
        for x, y in points:
            parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="{color}"/>')
        ly = top + 10 + 22 * number
        parts.append(f'<line x1="{left + plot_w + 15}" y1="{ly}" x2="{left + plot_w + 40}" y2="{ly}" stroke="{color}" stroke-width="2.5"{dash}/>')
        parts.append(f'<text x="{left + plot_w + 46}" y="{ly + 4}">{label}</text>')
    parts.append("</svg>")
    (OUT / name).write_text("\n".join(parts), encoding="utf-8")


def figures(small, large, timing):
    labels = [label for _, _, label in SPREAD_BINS]
    if small:
        size = "4x8"
        series = []
        for alow, ahigh, alabel in AGREEMENT_BINS:
            subset = [r for r in small if in_bin(float(r["agreement"]), alow, ahigh)]
            values = [v if n >= 10 else None for _, v, n in grouped(subset, size, "spread", SPREAD_BINS, "rr_loss_mean")]
            series.append((f"RR, {alabel}", values, False))
        series.append(("Approx. MNW, all", [v for _, v, _ in grouped(small, size, "spread", SPREAD_BINS, "approx_loss")], True))
        top = max(v for _, values, _ in series for v in values if v is not None)
        svg_chart("fig1_rr_loss_small.svg", f"Loss against exact MNW ({size}, mean over picking orders)", labels, series,
                  "below best geometric mean", math.ceil(top * 10) / 10)
    if large:
        series = []
        for size in sorted({r["size"] for r in large}):
            series.append((f"gain over RR, {size}", [v for _, v, _ in grouped(large, size, "spread", SPREAD_BINS, "approx_gain_mean")], False))
        for size in sorted({r["size"] for r in large}):
            series.append((f"not EF1, {size}", [None if v is None else 1 - v for _, v, _ in grouped(large, size, "spread", SPREAD_BINS, "approx_ef1")], True))
        top = max(v for _, values, _ in series for v in values if v is not None)
        svg_chart("fig2_approx_vs_rr_large.svg", "Approx. MNW against round-robin", labels, series,
                  "share of instances or welfare gain", math.ceil(top * 10) / 10)
    if timing:
        series = []
        for size in sorted({r["size"] for r in timing}):
            series.append((size, [v for _, v, _ in grouped(timing, size, "spread", SPREAD_BINS, "timed_out")], False))
        svg_chart("fig3_timeouts.svg", f"Exact MNW runs over {TIME_LIMIT:.0f} seconds", labels, series, "share of instances", 1.0)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("experiment", choices=["small", "large", "timing", "all", "report"])
    parser.add_argument("--seed", type=int, default=2027)
    parser.add_argument("--quick", action="store_true", help="Fewer instances per cell, for a trial run.")
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    if args.experiment in ("small", "all"):
        write_csv("small.csv", run_small(args.seed, 4 if args.quick else 40))
    if args.experiment in ("large", "all"):
        write_csv("large.csv", run_large(args.seed, 1 if args.quick else 8))
    if args.experiment in ("timing", "all"):
        write_csv("timing.csv", run_timing(args.seed, 1 if args.quick else 4))
    small, large, timing = read_csv("small.csv"), read_csv("large.csv"), read_csv("timing.csv")
    summarize(small, large, timing)
    figures(small, large, timing)


if __name__ == "__main__":
    sys.exit(main())
