"use client";

import { useRouter } from "next/navigation";
import { compareBlockReason } from "../lib/roundRobin";
import { useInstance } from "./InstanceProvider";

export function CompareButton({ side }) {
  const router = useRouter();
  const { values, ranksFollowScores, rrPicks, items, compareWithMnw } = useInstance();
  const reason = compareBlockReason({ values, ranksFollowScores, picks: rrPicks, itemCount: items.length });

  function go() {
    if (reason) return;
    compareWithMnw();
    if (side === "rr") router.push("/mnw");
  }

  return (
    <div className="compare-action">
      <button type="button" onClick={go} disabled={Boolean(reason)}>
        {side === "rr" ? "Compare with MNW" : "Compare with RR"}
      </button>
      <p className="log-note">
        {reason ||
          (side === "rr"
            ? "MNW will score the items taken in this round. Changing who picks first keeps this available."
            : "Show the items taken on Round-robin and score them here. Changing who picks first keeps this available.")}
      </p>
    </div>
  );
}
