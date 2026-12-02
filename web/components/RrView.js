"use client";

import { useState } from "react";
import { COLORS } from "../lib/format";
import { remainingItems } from "../lib/roundRobin";
import { useInstance } from "./InstanceProvider";
import { PresetBar } from "./PresetBar";
import { RuleNote } from "./RuleNote";
import { NameField } from "./NameField";
import { CompareButton } from "./CompareButton";

export function RrView() {
  const instance = useInstance();
  const { names, items, values, ranks, ranksFollowScores, rrOrder, rrPicks, rrBlurb, takeRankItem, takeFavorite, finishFavorites, restartRound, shuffleRound, moveRound, useRanks } = instance;
  const done = rrPicks.length === items.length;
  const turn = done ? null : rrOrder[rrPicks.length % rrOrder.length];
  const round = Math.floor(rrPicks.length / rrOrder.length) + 1;
  const remaining = remainingItems(rrPicks, items.length);
  const favoriteRank = turn == null ? null : Math.min(...remaining.map((item) => ranks[turn][item]));
  const last = rrPicks.at(-1);
  const notice = last && !last.favorite ? worsePickNotice(last, names, items, ranks) : "";
  const allFavorite = done && rrPicks.every((pick) => pick.favorite);

  function changeRank(person, item, raw) {
    if (!/^\d+$/.test(raw.trim())) return;
    const number = Number(raw.trim());
    const width = items.length;
    if (!Number.isSafeInteger(number) || number < 1 || number > width) return;
    if (ranks[person][item] === number) return;
    const next = ranks.map((row) => row.slice());
    next[person][item] = number;
    useRanks(next);
  }

  return (
    <>
      <header className="top">
        <p className="kicker">Round-robin · indivisible goods</p>
        <h1>Take turns picking a favorite</h1>
        <p className="lead">
          The order of people is fixed first, and each round follows that same order, one item at a time. The person whose turn it is may take any remaining item. Rank 1 is wanted most. This page does not use scores, and it does not draw envy.
        </p>
        <RuleNote />
        <details className="howto">
          <summary>How to read this page</summary>
          <ol className="steps">
            <li>The order above repeats every round. Shuffle, or moving someone up or down, clears what has already been taken, because that is a different round.</li>
            <li>The person whose turn it is may take any remaining item. The page marks their best rank. Ties all count as favorites.</li>
            <li>Taking a worse rank still counts. Once any pick is not the favorite at the time, the guarantee that hiding one item removes the envy no longer applies.</li>
            <li>Compare with MNW scores the items from this round on the MNW page. It stays available when only the turn order changes. It turns off after a rank is edited, or before every item has an owner.</li>
          </ol>
        </details>
      </header>
      <PresetBar page="rr">
        <button type="button" onClick={shuffleRound}>
          Shuffle
        </button>
        <button type="button" onClick={takeFavorite} disabled={done}>
          Take the favorite
        </button>
        <button type="button" className="primary" onClick={finishFavorites} disabled={done}>
          Finish with favorites
        </button>
        <button type="button" onClick={restartRound} disabled={rrPicks.length === 0}>
          Start over
        </button>
      </PresetBar>
      {rrBlurb ? <p className="blurb">{rrBlurb}</p> : null}
      <p className="blurb">
        1 means wanted most. The same number may be repeated when two items are wanted equally.{" "}
        {ranksFollowScores
          ? "These ranks are the order of the scores on the MNW page. Changing a rank keeps those scores and starts a separate ranking."
          : values
            ? "This ranking is separate from the scores on the MNW page."
            : "This page only has a ranking. MNW needs a score for each person and each good."}{" "}
        Changing a rank, the turn order, loading an example, or changing the number of people or items clears this round.
      </p>
      <ol className="order-list">
        {rrOrder.map((person, index) => (
          <li key={person}>
            <span className="swatch" style={{ background: COLORS[person % COLORS.length] }} />
            <strong>{names[person]}</strong>
            <button type="button" onClick={() => moveRound(index, -1)} disabled={index === 0} aria-label={`Move ${names[person]} up`}>
              Up
            </button>
            <button
              type="button"
              onClick={() => moveRound(index, 1)}
              disabled={index === rrOrder.length - 1}
              aria-label={`Move ${names[person]} down`}
            >
              Down
            </button>
          </li>
        ))}
      </ol>
      <p className={notice ? "turn-banner warn" : "turn-banner"}>
        {notice
          ? notice
          : done
            ? `Finished. The order is ${rrOrder.map((person) => names[person]).join(" → ")}, and it repeats every round after that.`
            : `Round ${round}, ${names[turn]}'s turn. Choose one of the remaining items.`}
      </p>
      <h2>Ranks</h2>
      <div className="score-names">
        {items.map((item, index) => (
          <div className="score-name" key={`${index}-${item}`}>
            <NameField className="item-name" label={`Name of item ${index + 1}`} value={item} onCommit={(raw) => instance.renameItem(index, raw)} />
          </div>
        ))}
      </div>
      <div className="score-folds">
        {names.map((name, person) => (
          <ScoreFold
            key={`${items.length}-${person}`}
            name={name}
            person={person}
            items={items}
            row={ranks[person]}
            turn={person === turn}
            onChange={changeRank}
            onRename={(raw) => instance.renamePerson(person, raw)}
          />
        ))}
      </div>
      <h2>Items left</h2>
      <div className="pool">
        {remaining.length === 0 ? <p className="log-note">Every item has been taken.</p> : null}
        {remaining.map((item) => {
          const favorite = turn != null && ranks[turn][item] === favoriteRank;
          return (
            <button
              key={item}
              type="button"
              className={favorite ? "card pickable favorite" : "card pickable"}
              onClick={() => takeRankItem(item)}
            >
              <strong>{items[item]}</strong>
              <span>
                {names[turn]} ranks this {ranks[turn][item]}
                {favorite ? " · favorite" : ""}
              </span>
            </button>
          );
        })}
      </div>
      <h2>Already taken</h2>
      <p className="log-note">Each row is one person, and these are the items they have already taken. To give one to someone else, choose again above.</p>
      <div className="alloc-rows">
        {names.map((name, person) => {
          const held = rrPicks.filter((pick) => pick.user === person);
          return (
            <div className={person === turn ? "alloc-row turn" : "alloc-row"} key={person} style={{ "--person": COLORS[person % COLORS.length] }}>
              <span className="swatch" style={{ background: COLORS[person % COLORS.length] }} />
              <strong>{name}</strong>
              <div className="held">
                {held.length === 0 ? <span className="empty-held">None yet</span> : null}
                {held.map((pick) => (
                  <span key={pick.item} className="held-item">
                    {items[pick.item]}, rank {ranks[person][pick.item]}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <CompareButton side="rr" />
      {rrPicks.length > 12 ? <RoundStatus done={done} allFavorite={allFavorite} /> : null}
      {rrPicks.length > 12 ? (
        <details className="howto">
          <summary>Pick log, {rrPicks.length} picks</summary>
          <PickLog picks={rrPicks} names={names} items={items} ranks={ranks} />
        </details>
      ) : (
        <>
          <h2>Pick log</h2>
          <PickLog picks={rrPicks} names={names} items={items} ranks={ranks} />
        </>
      )}
      {rrPicks.length > 12 ? null : <RoundStatus done={done} allFavorite={allFavorite} />}
    </>
  );
}

function ScoreFold({ name, person, items, row, turn, onChange, onRename }) {
  const wide = items.length > 12;
  const [open, setOpen] = useState(!wide);
  return (
    <details
      className={turn ? "score-fold turn" : "score-fold"}
      style={{ "--person": COLORS[person % COLORS.length] }}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) setOpen(event.currentTarget.open);
      }}
    >
      <summary>
        <span className="swatch" style={{ background: COLORS[person % COLORS.length] }} />
        <NameField className="person-name" label="Name" value={name} onCommit={onRename} />
      </summary>
      {open ? (
        <div className="score-items">
          {items.map((item, index) => (
            <label key={index}>
              {item}
              <input
                className="value-input"
                inputMode="numeric"
                aria-label={`${name}'s rank for ${item || "this item"}`}
                value={String(row[index] ?? "")}
                onChange={(event) => onChange(person, index, event.target.value)}
              />
            </label>
          ))}
        </div>
      ) : null}
    </details>
  );
}

function RoundStatus({ done, allFavorite }) {
  if (!done) return <p className="status">Not finished yet. The guarantee is stated only after every item has an owner.</p>;
  return (
    <p className={allFavorite ? "status" : "status preview"}>
      {allFavorite
        ? "Every pick was a favorite at the time (ties count). For any scores that follow this ranking, hiding the one item a person cares about most removes the envy. This says nothing about the product of utilities."
        : "Someone took an item that was not their favorite at the time. The guarantee that hiding one item removes the envy does not apply."}
    </p>
  );
}

function PickLog({ picks, names, items, ranks }) {
  if (picks.length === 0) return <p className="log-note">Nobody has taken an item yet.</p>;
  return (
    <ol className="rr-log">
      {picks.map((record, index) => (
        <li key={`${record.item}-${index}`} className={record.favorite ? "ok-line" : "warn"}>
          {pickLine(record, names, items, ranks)}
        </li>
      ))}
    </ol>
  );
}

function pickLine(record, names, items, rankGrid) {
  const head = `${names[record.user]} took ${items[record.item]}, rank ${rankGrid[record.user][record.item]}. `;
  if (record.favorite) return `${head}This was a favorite among what remained (ties count).`;
  const better = record.better.map((index) => `${items[index]} (rank ${rankGrid[record.user][index]})`).join(", ");
  return `${head}Something they wanted more was still available: ${better}. This pick still counts.`;
}

function worsePickNotice(record, names, items, rankGrid) {
  const better = record.better.map((index) => `${items[index]} (rank ${rankGrid[record.user][index]})`).join(", ");
  return `${names[record.user]} took ${items[record.item]} (rank ${rankGrid[record.user][record.item]}). Something they wanted more was still available: ${better}. This pick still counts. Once any pick is not a favorite, the guarantee that hiding one item removes the envy no longer applies.`;
}
