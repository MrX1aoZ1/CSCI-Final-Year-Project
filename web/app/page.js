"use client";

import Link from "next/link";
import { TABLE_PREVIEW } from "../lib/elicit";
import { findPreset } from "../lib/presets";
import { useInstance } from "../components/InstanceProvider";

export default function HomePage() {
  const { names, items, values, ranks, ranksFollowScores, presetId } = useInstance();
  const presetLabel = findPreset(presetId)?.label || "Custom matrix";
  const wide = names.length > TABLE_PREVIEW.people || items.length > TABLE_PREVIEW.items;
  const rankNote = values
    ? ranksFollowScores
      ? "Round-robin is using the order of these scores."
      : "Round-robin has its own ranking. It is no longer the order of these scores."
    : "MNW has no scores for this ranking.";
  return (
    <>
      <header className="top">
        <h1>Scores for MNW, ranks for round-robin</h1>
        <p className="lead">
          MNW uses scores. Round-robin uses a ranking: the order of those scores, or a ranking entered on its own.
        </p>
        <p>
          <Link className="button-link primary" href="/elicit">
            Start with one question
          </Link>
        </p>
      </header>
      <div className="split">
        <article className="panel">
          <h2>MNW</h2>
          <p>Give more people something they value, then maximize the product of their utilities. Items can move from one person to another.</p>
          <Link className="button-link primary" href="/mnw">
            Open MNW
          </Link>
        </article>
        <article className="panel">
          <h2>Round-robin</h2>
          <p>People take turns. Each pick is checked against what was still available at that moment.</p>
          <Link className="button-link primary" href="/rr">
            Open round-robin
          </Link>
        </article>
      </div>
      <h2>{values ? "Scores MNW is using" : "Ranking round-robin is using"}</h2>
      <p className="log-note">
        Current example: {presetLabel}. {rankNote}
      </p>
      {wide ? (
        <p className="log-note">
          {names.length} people and {items.length} items. {values ? "The scores are on the MNW page." : "The ranking is on the round-robin page."}
        </p>
      ) : (
      <table className="matrix">
        <thead>
          <tr>
            <th />
            {items.map((item, index) => (
              <th key={index}>{item}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {names.map((name, person) => (
            <tr key={person}>
              <th>{name}</th>
              {(values || ranks)[person].map((value, item) => (
                <td key={item}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </>
  );
}
