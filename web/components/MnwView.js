"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  anotherMaxSumAssignment,
  anotherNashAssignment,
  envy,
  enumerate,
  maxSumAssignment,
  moveEffects,
  nashKey,
  paretoImprovement,
  utilitiesOf,
} from "../lib/bundles";
import { fetchMnw } from "../lib/calls";
import { orderRange } from "../lib/compare";
import { EXACT_LIMIT_MS, LIMITS, TABLE_PREVIEW } from "../lib/elicit";
import { agentName, itemName } from "../lib/labels";
import { COLORS, formatInt, sameAssignment } from "../lib/format";
import { describeCommitted, describeMove } from "../lib/narration";
import { assignmentFromPicks } from "../lib/roundRobin";
import { useInstance } from "./InstanceProvider";
import { CompareButton } from "./CompareButton";
import Link from "next/link";
import { PresetBar } from "./PresetBar";
import { ScoreTable } from "./ScoreTable";
import { UtilityView } from "./Chart";
import { EnvyGraph } from "./EnvyGraph";
import { RuleNote } from "./RuleNote";
import { NameField } from "./NameField";
import { TurnsCompare } from "./TurnsCompare";

export function MnwView() {
  const { values } = useInstance();
  if (!values) return <NoScores />;
  return <MnwBoard />;
}

function MnwBoard() {
  const { names, items, values, start, blurb, presetToken, structureToken, valueToken, commitDraft, compareToken, rrPicks, ranksFollowScores } = useInstance();
  const [assignment, setAssignment] = useState(() => maxSumAssignment(values));
  const [seenPreset, setSeenPreset] = useState(presetToken);
  const [seenStructure, setSeenStructure] = useState(structureToken);
  const [draft, setDraft] = useState(() => snapshot(names, items, values));
  const [seenExternal, setSeenExternal] = useState(`${presetToken}:${structureToken}:${valueToken}`);
  const [official, setOfficial] = useState(null);
  const [officialError, setOfficialError] = useState("");
  const [applyError, setApplyError] = useState("");
  const [applyKind, setApplyKind] = useState("");
  const [ef1On, setEf1On] = useState(false);
  const [ef1Index, setEf1Index] = useState(0);
  const [showCloud, setShowCloud] = useState(true);
  const [showEf, setShowEf] = useState(true);
  const [envyFocus, setEnvyFocus] = useState("all");
  const [seenCompare, setSeenCompare] = useState(0);
  const mnwRequest = useRef(0);
  const publishId = useRef(0);
  const officialValues = useRef(null);
  const applyOfficial = useRef(start === "mnw");

  useEffect(() => {
    if (officialValues.current && sameMatrix(officialValues.current, values)) return;
    const id = ++mnwRequest.current;
    const controller = new AbortController();
    setOfficial(null);
    setOfficialError("");
    fetchMnw(values, controller.signal)
      .then((data) => {
        if (id !== mnwRequest.current) return;
        officialValues.current = cloneMatrix(values);
        setOfficial({ ...data, forValues: officialValues.current });
        if (applyOfficial.current) {
          applyOfficial.current = false;
          setAssignment(data.pruned.assignment.slice());
        }
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (id !== mnwRequest.current) return;
        setOfficialError(error.message || "The call to mnw.cpp failed.");
      });
    return () => controller.abort();
  }, [values]);

  if (seenCompare !== compareToken) {
    setSeenCompare(compareToken);
    if (ranksFollowScores && rrPicks.length === items.length) {
      const owners = assignmentFromPicks(items.length, rrPicks);
      if (owners.every((owner) => Number.isInteger(owner))) {
        applyOfficial.current = false;
        setAssignment(owners);
        setEf1On(false);
      }
    }
  }

  const externalKey = `${presetToken}:${structureToken}:${valueToken}`;
  if (seenExternal !== externalKey) {
    setSeenExternal(externalKey);
    setDraft(snapshot(names, items, values));
  }

  let activeAssignment = assignment;
  if (seenPreset !== presetToken) {
    officialValues.current = null;
    publishId.current += 1;
    applyOfficial.current = start === "mnw";
    activeAssignment = maxSumAssignment(values);
    setSeenPreset(presetToken);
    setSeenStructure(structureToken);
    setAssignment(activeAssignment);
    setApplyKind("");
    setApplyError("");
    setEf1On(false);
    setEf1Index(0);
  } else if (seenStructure !== structureToken) {
    activeAssignment = fitAssignment(assignment, items.length, names.length);
    setSeenStructure(structureToken);
    if (!sameAssignment(activeAssignment, assignment)) setAssignment(activeAssignment);
  }

  const turns = useMemo(() => orderRange(values), [values]);

  const cloud = useMemo(() => {
    try {
      return enumerate(values);
    } catch {
      return null;
    }
  }, [values]);

  const solved = official && sameMatrix(official.forValues, values) ? official : null;

  const report = envy(values, activeAssignment);
  const pairIndex = report.pairs.length === 0 ? 0 : Math.min(ef1Index, report.pairs.length - 1);
  if (ef1Index !== pairIndex) setEf1Index(pairIndex);

  const focusPerson = /^\d+$/.test(envyFocus) ? Number(envyFocus) : -1;
  const focusActive = focusPerson >= 0 && focusPerson < names.length ? focusPerson : -1;
  const shownPairs = report.pairs
    .map((pair, index) => ({ pair, index }))
    .filter((entry) => focusActive < 0 || entry.pair.from === focusActive);
  const shownSelected = shownPairs.findIndex((entry) => entry.index === pairIndex);
  const currentKey = nashKey(utilitiesOf(values, activeAssignment));
  const greedyKey = solved ? nashKey(utilitiesOf(values, solved.greedy)) : null;
  const worse =
    solved &&
    (currentKey.count < solved.pruned.count ||
      (currentKey.count === solved.pruned.count && currentKey.product < solved.pruned.product));

  let ghostItem = -1;
  let ghostFrom = -1;
  if (ef1On && report.pairs.length) {
    const pair = report.pairs[pairIndex];
    if (activeAssignment[pair.witness] === pair.to) {
      ghostItem = pair.witness;
      ghostFrom = pair.from;
    }
  }

  const utilities = utilitiesOf(values, activeAssignment);
  const improvement = useMemo(() => paretoImprovement(values, activeAssignment), [values, activeAssignment]);
  const offers = focusActive >= 0 ? moveEffects(values, activeAssignment, focusActive) : [];
  const approximate = solved && !solved.exact ? { limitMs: solved.limitMs, cleared: solved.approximation?.cleared } : null;
  const status = officialError
      ? officialError
      : !solved
        ? `The page runs mnw.cpp. If that program cannot be started, it runs in this browser instead. If the exact search takes more than ${EXACT_LIMIT_MS / 1000} seconds, the page switches to an approximation. Dragging an item only changes the allocation on screen and does not rerun the search.`
        : describeCommitted({
            names,
            items,
            values,
            assignment: activeAssignment,
            optimal: solved.pruned,
            greedy: solved.greedy,
            cloud,
            pairs: report.pairs,
            ef1: report.ef1,
            approximate,
            improvement,
          });
  const approximateEf1 = approximate ? envy(values, solved.pruned.assignment).ef1 : null;

  function commit(next) {
    applyOfficial.current = false;
    setAssignment(next.slice());
  }

  function takeItem(person, item) {
    if (activeAssignment[item] === person) return;
    const next = activeAssignment.slice();
    next[item] = person;
    commit(next);
  }

  function selectEnvy(index) {
    if (ef1On && index === pairIndex) setEf1On(false);
    else {
      setEf1On(true);
      setEf1Index(index);
    }
  }

  const draftDirty = !sameList(draft.names, names) || !sameList(draft.items, items) || !sameMatrix(draft.values, values);

  function changeDraftValue(person, item, raw) {
    if (!/^\d+$/.test(raw.trim())) return;
    const number = Number(raw.trim());
    if (!Number.isSafeInteger(number)) return;
    setDraft((current) => {
      if (!current.values[person] || current.values[person][item] === number) return current;
      const nextValues = current.values.map((row) => row.slice());
      nextValues[person][item] = number;
      return { ...current, values: nextValues };
    });
  }

  function renameDraft(kind, index, raw) {
    const trimmed = String(raw ?? "").trim();
    const list = kind === "person" ? draft.names : draft.items;
    if (!trimmed || !Number.isInteger(index) || index < 0 || index >= list.length) return false;
    if (list.some((existing, existingIndex) => existingIndex !== index && existing === trimmed)) return false;
    if (list[index] === trimmed) return true;
    setDraft((current) => {
      const live = kind === "person" ? current.names : current.items;
      if (!Number.isInteger(index) || index < 0 || index >= live.length) return current;
      if (live.some((existing, existingIndex) => existingIndex !== index && existing === trimmed)) return current;
      const nextList = live.slice();
      nextList[index] = trimmed;
      return kind === "person" ? { ...current, names: nextList } : { ...current, items: nextList };
    });
    return true;
  }

  function resizeDraftPeople(count) {
    setDraft((current) => {
      if (!Number.isInteger(count) || count < LIMITS.minPeople || count === current.names.length) return current;
      const nextNames = current.names.slice(0, count);
      while (nextNames.length < count) {
        nextNames.push(unusedLabel(nextNames, agentName));
      }
      const nextValues = current.values.slice(0, count).map((row) => row.slice());
      while (nextValues.length < count) nextValues.push(Array(current.items.length).fill(0));
      return { ...current, names: nextNames, values: nextValues };
    });
  }

  function resizeDraftItems(count) {
    setDraft((current) => {
      if (!Number.isInteger(count) || count < LIMITS.minItems || count === current.items.length) return current;
      const nextItems = current.items.slice(0, count);
      while (nextItems.length < count) nextItems.push(unusedLabel(nextItems, itemName));
      return { ...current, items: nextItems, values: fitColumns(current.values, count) };
    });
  }

  function addDraftItem() {
    setDraft((current) => {
      const label = unusedLabel(current.items, itemName);
      return {
        ...current,
        items: current.items.concat(label),
        values: current.values.map((row) => row.concat(0)),
      };
    });
  }

  function removeDraftItem(index) {
    setDraft((current) => {
      if (current.items.length <= LIMITS.minItems || index < 0 || index >= current.items.length) return current;
      return {
        ...current,
        items: current.items.filter((_, item) => item !== index),
        values: current.values.map((row) => row.filter((_, item) => item !== index)),
      };
    });
  }

  async function publish(kind) {
    const id = ++publishId.current;
    mnwRequest.current += 1;
    applyOfficial.current = false;
    setApplyKind(kind);
    setApplyError("");
    const scoresDirty = !sameList(draft.items, items) || !sameMatrix(draft.values, values);
    try {
      let data = solved;
      if (scoresDirty || !data) {
        data = await fetchMnw(draft.values);
        if (id !== publishId.current) return;
      }
      officialValues.current = cloneMatrix(draft.values);
      if (draftDirty) commitDraft({ names: draft.names, items: draft.items, values: draft.values });
      setOfficial({ ...data, forValues: officialValues.current });
      setOfficialError("");
      setEf1On(false);
      const next = kind === "greedy"
        ? anotherMaxSumAssignment(draft.values, activeAssignment)
        : anotherNashAssignment(draft.values, data.pruned.assignment, activeAssignment);
      setAssignment(next.slice());
    } catch (error) {
      if (id !== publishId.current || error.name === "AbortError") return;
      setApplyError(error.message || "The call to mnw.cpp failed.");
    } finally {
      if (id === publishId.current) setApplyKind("");
    }
  }

  return (
    <>
      <header className="top">
        <p className="kicker">MNW · indivisible goods</p>
        <h1>Give more people something they value, then maximize the product</h1>
        <p className="lead">
          Each item can go to only one person. A person&apos;s utility is the sum of their own scores for the items they receive. This rule first makes as many utilities as possible greater than 0, then maximizes the product of those utilities. The rule&apos;s answer is computed by mnw.cpp.
        </p>
        <RuleNote />
        <details className="howto">
          <summary>How to read this page</summary>
          <ol className="steps">
            <li>The sentence under the scores describes the allocation on screen. Editing a score does not change that sentence or the chart. Press Apply the rule&apos;s answer to update them from these scores. Until that sentence says this is the allocation the rule chose, or that this is also an answer, do not read the picture as that answer.</li>
            <li>First look at how many people are not empty-handed. Only when those counts match do we compare the product of utilities. A larger product does not, by itself, make this one better.</li>
            <li>Apply the maximum total gives each item to a person with the highest score for it. When several people tie, another press can give that item to a different one of them. The total stays the same, and the diamond still gives the tie to the earliest person.</li>
            <li>Apply the rule&apos;s answer can choose a different allocation when several share the same count and product. The ring keeps the one found first.</li>
            <li>Under the envy graph is who holds which item right now. Drag an item onto another person and the allocation changes, and the arrows change with it.</li>
            <li>With two people, the filled dot is now, the ring is the rule&apos;s answer, and the diamond is the maximum total. Green is the region where neither person prefers the other&apos;s bundle.</li>
            <li>An arrow points from the person who envies to the other person. Click an arrow, or one of the lines beside the graph, and only one item is hidden. It does not change hands.</li>
          </ol>
        </details>
      </header>
      <PresetBar
        page="mnw"
        letterLabels
        peopleCount={draft.names.length}
        itemCount={draft.items.length}
        onPeopleCount={resizeDraftPeople}
        onItemCount={resizeDraftItems}
      >
        <button type="button" className="primary" onClick={() => publish("mnw")} disabled={Boolean(applyKind) || (!draftDirty && !solved)}>
          {applyKind === "mnw" ? "Computing the rule's answer" : "Apply the rule's answer"}
        </button>
        <button type="button" onClick={() => publish("greedy")} disabled={Boolean(applyKind) || (!draftDirty && !solved)}>
          {applyKind === "greedy" ? "Computing the maximum total" : "Apply the maximum total"}
        </button>
        <label className="check only-two">
          <input type="checkbox" checked={showCloud} disabled={names.length !== 2 || !cloud} onChange={(event) => setShowCloud(event.target.checked)} />
          All utility points
        </label>
        <label className="check only-two">
          <input type="checkbox" checked={showEf} disabled={names.length !== 2} onChange={(event) => setShowEf(event.target.checked)} />
          Envy-free region
        </label>
      </PresetBar>
      <p className="blurb">{blurb}</p>
      <div className="workspace">
        <section>
          <h2>Scores</h2>
          <p className="log-note">Click the arrow to collapse a row. Names and scores are edited here. Add or delete an item in this table. The sentence below and the chart stay as they are until you press Apply the rule&apos;s answer.</p>
          <div className="score-tools">
            <button type="button" onClick={addDraftItem} disabled={Boolean(applyKind)}>
              Add item
            </button>
          </div>
          <div className="score-names">
            {draft.items.map((item, index) => (
              <div className="score-name" key={`${index}-${item}`}>
                <NameField
                  className="item-name"
                  label={`Name of item ${index + 1}`}
                  value={item}
                  disabled={Boolean(applyKind)}
                  onCommit={(raw) => renameDraft("item", index, raw)}
                />
                <button
                  type="button"
                  className="item-delete"
                  onClick={() => removeDraftItem(index)}
                  disabled={Boolean(applyKind) || draft.items.length <= LIMITS.minItems}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
          <div className="score-folds">
            {draft.names.map((name, person) => (
              <ScoreFold
                key={person}
                name={name}
                person={person}
                items={draft.items}
                row={draft.values[person]}
                disabled={Boolean(applyKind)}
                onChange={changeDraftValue}
                onRename={(raw) => renameDraft("person", person, raw)}
              />
            ))}
          </div>
          {solved ? null : (
            <p className="status" aria-live="polite">
              {status}
            </p>
          )}
          {applyKind ? <p className="log-note">Computing. The sentence and the chart stay as they are until this finishes.</p> : null}
          {applyError ? <p className="warn">{applyError}</p> : null}
          {draftDirty && !applyKind ? (
            <p className="log-note">These scores are not on the chart yet. Press Apply the rule&apos;s answer to update the page.</p>
          ) : null}
        </section>
      </div>
      {approximate ? (
        <p className="status preview">
          The exact search did not finish within {solved.limitMs / 1000} seconds, so this page shows the 2-approximation of Garg and McGlaughlin instead.{" "}
          {approximate.cleared
            ? "It still guarantees that no other allocation leaves everyone at least as well off and someone better off, and that the geometric mean of utilities is at least half of the maximum. "
            : "Its price search did not settle, so those guarantees do not apply. "}
          It does not guarantee that hiding one item removes the envy.{" "}
          {approximateEf1 ? "For these scores it does anyway." : "For these scores it does not."}
        </p>
      ) : null}
      {solved ? (
        <section className="utility-section figure-split">
          <p className="status status-span" aria-live="polite">
            {status}
            {improvement.witness ? (
              <>
                {" "}
                <button type="button" onClick={() => commit(improvement.witness)}>
                  Show that allocation
                </button>
              </>
            ) : null}
          </p>
          <UtilityView
            title={names.length === 2 ? "Utilities for two people" : "Each person's utility"}
            names={names}
            values={values}
            assignment={activeAssignment}
            preview={null}
            optimal={solved.pruned}
            greedyAssignment={solved.greedy}
            cloud={cloud}
            showCloud={showCloud}
            showEf={showEf}
            onPick={commit}
            ruleName={approximate ? "the approximate answer" : undefined}
          />
          <div className="rule-compare">
            <h2>What the rule compares</h2>
            {greedyKey ? (
              <ScoreTable current={currentKey} optimal={solved.pruned} greedy={greedyKey} ruleLabel={approximate ? "Approximate answer" : undefined} />
            ) : null}
            {approximate ? (
              <p className="nodes">
                mnw.cpp was stopped after {solved.limitMs / 1000} seconds. nsw_approx.cpp then took {formatInt(Math.round(solved.approximation?.ms ?? 0))} ms.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
      {solved ? (
        <TurnsCompare
          names={names}
          values={values}
          rule={solved.pruned}
          exact={!approximate}
          range={turns}
          activeAssignment={activeAssignment}
          onShow={commit}
        />
      ) : null}
      <section className="envy-section">
        <div className="envy-head">
          <h2>Who thinks whose bundle is better</h2>
          <label>
            View
            <select
              aria-label="Whose view"
              value={focusActive < 0 ? "all" : String(focusActive)}
              onChange={(event) => {
                setEnvyFocus(event.target.value);
                setEf1On(false);
              }}
            >
              <option value="all">Everyone</option>
              {names.map((name, index) => (
                <option key={index} value={String(index)}>
                  {name}&apos;s view
                </option>
              ))}
            </select>
          </label>
        </div>
        {approximate ? (
          <p className="log-note envy-check">
            This graph is a check of the allocation on screen, not a guarantee. The approximation does not promise that hiding one item removes every envy, so an arrow here can stay after the item is hidden.
          </p>
        ) : null}
        <div className="envy-layout">
          <EnvyGraph
            names={names}
            items={items}
            pairs={shownPairs.map((entry) => entry.pair)}
            selectedIndex={ef1On && shownSelected >= 0 ? shownSelected : -1}
            onSelect={(shownIndex) => selectEnvy(shownPairs[shownIndex].index)}
            preview={false}
          />
          {shownPairs.length === 0 ? (
            <p className="empty-envy">
              {focusActive < 0
                ? "Nobody thinks someone else's bundle is better than their own."
                : `${names[focusActive]} does not think anyone else's bundle is better than their own.`}
            </p>
          ) : (
            <div className="envy-list">
              {shownPairs.map(({ pair, index }) => {
                const itemName = pair.witness >= 0 ? items[pair.witness] || "that item" : "that item";
                return (
                  <button
                    key={`${pair.from}-${pair.to}-${pair.witness}`}
                    type="button"
                    aria-pressed={ef1On && index === pairIndex}
                    onClick={() => selectEnvy(index)}
                  >
                    <strong>
                      {names[pair.from]} thinks {names[pair.to]}&apos;s bundle is better
                    </strong>
                    <span>
                      Their own utility is {formatInt(pair.own)}. {names[pair.to]}&apos;s bundle is worth {formatInt(pair.other)} to them.
                    </span>
                    <span>
                      {pair.repaired
                        ? `After hiding ${itemName} (${names[pair.from]} scores it ${formatInt(pair.witnessValue)}), they see ${formatInt(pair.after)}. This envy disappears.`
                        : `After hiding ${itemName}, they see ${formatInt(pair.after)}, which is still more than their own ${formatInt(pair.own)}. This envy remains.`}
                    </span>
                    {pair.repaired ? null : <span className="envy-tag">Hiding one item is not enough here</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {focusActive < 0 ? (
          <p className="log-note what-if-hint">Choose one person under View to see what would change if they received an item someone else holds.</p>
        ) : (
          <div className="what-if">
            <h3>If {names[focusActive]} received an item someone else holds</h3>
            {offers.length === 0 ? (
              <p className="log-note">{names[focusActive]} gives 0 to every item that someone else holds.</p>
            ) : (
              <>
                <p className="log-note">Each line moves one item to {names[focusActive]} and keeps everything else where it is. Nothing changes until you press Try it.</p>
                <ul className="what-if-list">
                  {offers.map((effect) => (
                    <li key={effect.item}>
                      <span>{describeMove({ names, items, person: focusActive, effect })}</span>
                      <button type="button" onClick={() => takeItem(focusActive, effect.item)}>
                        Try it
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <h2 className="alloc-result">Allocation</h2>
        <CompareButton side="mnw" />
        <p className="log-note">Drag an item onto another person. Beside it are everyone&apos;s scores for that item. The dark one is the current owner. The envy graph above uses these same scores.</p>
        {ghostFrom >= 0 ? (
          <p className="log-note">This only hides the item. {names[ghostFrom]} is not looking at it for now, and it has not changed hands.</p>
        ) : null}
        <AllocationBoard
          names={names}
          items={items}
          values={values}
          assignment={activeAssignment}
          utilities={utilities}
          ghostItem={ghostItem}
          ruleAssignment={solved?.pruned.assignment}
          worse={worse}
          onMove={takeItem}
        />
      </section>
    </>
  );
}

function NoScores() {
  const { names, items, ranks, elicit, blurb } = useInstance();
  const wide = names.length > TABLE_PREVIEW.people || items.length > TABLE_PREVIEW.items;
  return (
    <>
      <header className="top">
        <p className="kicker">MNW · indivisible goods</p>
        <h1>MNW needs scores</h1>
        <p className="lead">
          This instance only has a ranking. A ranking says which good is wanted more, not by how much, so this page cannot add utilities, draw envy, or maximize a product.
        </p>
        {elicit ? (
          <p className="blurb">
            {elicit.headline} {elicit.guarantee}
          </p>
        ) : (
          <p className="blurb">{blurb}</p>
        )}
        <p>
          <Link className="button-link primary" href="/rr">
            Open round-robin
          </Link>
        </p>
      </header>
      <PresetBar page="mnw" />
      <h2>Ranking</h2>
      {wide ? (
        <p className="log-note">
          {names.length} people and {items.length} items. The ranking stays on the round-robin page.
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
              {ranks[person].map((rank, item) => (
                <td key={item}>{rank}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </>
  );
}

function AllocationBoard({ names, items, values, assignment, utilities, ghostItem, ruleAssignment, worse, onMove }) {
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);
  const nativeDrag = useRef(false);

  function personAt(x, y) {
    const hit = document.elementFromPoint(x, y);
    const row = hit?.closest?.("[data-person]");
    if (!row) return -1;
    const person = Number(row.dataset.person);
    return Number.isInteger(person) ? person : -1;
  }

  function pointerDown(event, item) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const next = { item, x: event.clientX, y: event.clientY, over: assignment[item] };
    dragRef.current = next;
    setDrag(next);
  }

  function pointerMove(event) {
    if (!dragRef.current || !event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
    const next = { ...dragRef.current, x: event.clientX, y: event.clientY, over: personAt(event.clientX, event.clientY) };
    dragRef.current = next;
    setDrag(next);
  }

  function pointerUp(event) {
    if (nativeDrag.current) {
      nativeDrag.current = false;
      dragRef.current = null;
      setDrag(null);
      return;
    }
    const item = dragRef.current?.item;
    dragRef.current = null;
    setDrag(null);
    if (item == null) return;
    const over = personAt(event.clientX, event.clientY);
    if (over < 0) return;
    onMove(over, item);
  }

  function dragStart(event, item) {
    nativeDrag.current = true;
    event.dataTransfer.setData("text/plain", String(item));
    event.dataTransfer.effectAllowed = "move";
    const next = { item, x: event.clientX, y: event.clientY, over: assignment[item] };
    dragRef.current = next;
    setDrag(next);
  }

  function dragOverRow(event) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const row = event.currentTarget.closest("[data-person]");
    const person = Number(row?.dataset.person);
    if (!Number.isInteger(person) || !dragRef.current || dragRef.current.over === person) return;
    const next = { ...dragRef.current, over: person };
    dragRef.current = next;
    setDrag(next);
  }

  function dropOnRow(event) {
    event.preventDefault();
    const item = Number(event.dataTransfer.getData("text/plain"));
    const row = event.currentTarget.closest("[data-person]");
    const person = Number(row?.dataset.person);
    dragRef.current = null;
    setDrag(null);
    if (!Number.isInteger(item) || !Number.isInteger(person)) return;
    onMove(person, item);
  }

  return (
    <div className="alloc-rows">
      {names.map((name, person) => {
        const held = items.map((_, item) => item).filter((item) => assignment[item] === person);
        return (
          <div
            className={drag && drag.over === person ? "alloc-row over" : "alloc-row"}
            key={person}
            data-person={person}
            style={{ "--person": COLORS[person % COLORS.length] }}
            onDragOver={dragOverRow}
            onDrop={dropOnRow}
          >
            <span className="swatch" style={{ background: COLORS[person % COLORS.length] }} />
            <span className="alloc-name">{name}</span>
            <div className="held">
              {held.length === 0 ? <span className="empty-held">Drop here</span> : null}
              {held.map((item) => {
                const ruleOwner = ruleAssignment?.[item];
                const off = Boolean(worse && ruleAssignment && ruleOwner !== person && names[ruleOwner]);
                const label = items[item] || itemName(item);
                const valueText = names.map((who, index) => `${who} ${values[index][item]}`).join(", ");
                return (
                  <button
                    key={item}
                    type="button"
                    className={["item-chip", ghostItem === item ? "ghost" : "", off ? "off" : "", drag?.item === item ? "dragging" : ""].filter(Boolean).join(" ")}
                    draggable
                    aria-label={`${name} has ${label}. Scores: ${valueText}. Drag it to another person to change the allocation`}
                    title={off ? `The rule's answer gives this to ${names[ruleOwner]}` : "Drag to another person"}
                    onDragStart={(event) => dragStart(event, item)}
                    onDragEnd={() => {
                      dragRef.current = null;
                      setDrag(null);
                    }}
                    onPointerDown={(event) => pointerDown(event, item)}
                    onPointerMove={pointerMove}
                    onPointerUp={pointerUp}
                    onPointerCancel={() => {
                      dragRef.current = null;
                      setDrag(null);
                    }}
                  >
                    <span className="item-chip-name">{label}</span>
                    <ItemValues names={names} values={values} item={item} holder={person} />
                  </button>
                );
              })}
            </div>
            <p className="utility" style={{ color: COLORS[person % COLORS.length] }}>
              <span className="utility-label">Utility</span>
              {formatInt(utilities[person])}
              {utilities[person] === 0n ? <span className="zero-tag">Not in the product</span> : null}
            </p>
          </div>
        );
      })}
      {drag ? (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
          <span className="item-chip-name">{items[drag.item] || itemName(drag.item)}</span>
          <ItemValues names={names} values={values} item={drag.item} holder={assignment[drag.item]} />
        </div>
      ) : null}
    </div>
  );
}

function ItemValues({ names, values, item, holder }) {
  return (
    <span className="item-values">
      {names.map((who, index) => (
        <span key={index} className={index === holder ? "holder" : undefined}>
          {who} {values[index][item]}
        </span>
      ))}
    </span>
  );
}

function ScoreFold({ name, person, items, row, onChange, onRename, disabled }) {
  const opened = useRef(false);
  return (
    <details
      className="score-fold"
      style={{ "--person": COLORS[person % COLORS.length] }}
      ref={(node) => {
        if (!node || opened.current) return;
        node.open = true;
        opened.current = true;
      }}
    >
      <summary>
        <span className="swatch" style={{ background: COLORS[person % COLORS.length] }} />
        <NameField className="person-name" label="Name" value={name} disabled={disabled} onCommit={onRename} />
      </summary>
      <div className="score-items">
        {items.map((item, index) => (
          <label key={index}>
            {item}
            <input
              className="value-input"
              inputMode="numeric"
              aria-label={`${name}'s score for ${item}`}
              value={String(row[index] ?? "")}
              disabled={disabled}
              onChange={(event) => onChange(person, index, event.target.value)}
            />
          </label>
        ))}
      </div>
    </details>
  );
}

function snapshot(names, items, matrix) {
  return { names: names.slice(), items: items.slice(), values: cloneMatrix(matrix) };
}

function cloneMatrix(matrix) {
  return matrix.map((row) => row.slice());
}

function sameList(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameMatrix(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((row, index) => Array.isArray(row) && sameList(row, right[index] || []));
}

function unusedLabel(existing, make) {
  for (let index = 0; index < 40; index += 1) {
    const label = make(index);
    if (!existing.includes(label)) return label;
  }
  return `${make(0)} ${existing.length + 1}`;
}

function fitColumns(matrix, count) {
  return matrix.map((row) => {
    const next = row.slice(0, count);
    while (next.length < count) next.push(0);
    return next;
  });
}

function fitAssignment(assignment, itemCount, userCount) {
  const next = assignment.slice(0, itemCount);
  while (next.length < itemCount) next.push(0);
  return next.map((owner) => (owner >= 0 && owner < userCount ? owner : 0));
}

