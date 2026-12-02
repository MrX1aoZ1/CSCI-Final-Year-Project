"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { LIMITS, orderRanks } from "../lib/elicit";
import { agentName, itemName } from "../lib/labels";
import { initialOrder, moveOrder, shuffledOrder, appendRankPick, finishRankPicks, remainingItems, favoriteRankItem, compareBlockReason } from "../lib/roundRobin";
import { findPreset, MNW_PRESETS } from "../lib/presets";

const InstanceContext = createContext(null);
const first = MNW_PRESETS[0];

function appendLabel(next, preferred, alternatives) {
  const used = new Set(next);
  if (!used.has(preferred)) {
    next.push(preferred);
    return;
  }
  for (const make of alternatives) {
    for (let index = 0; index < 32; index += 1) {
      const label = make(index);
      if (!used.has(label)) {
        next.push(label);
        return;
      }
    }
  }
  next.push(`${preferred} ${next.length + 1}`);
}

function cloneValues(values) {
  return values.map((row) => row.slice());
}

export function InstanceProvider({ children }) {
  const [presetId, setPresetId] = useState(first.id);
  const [names, setNames] = useState(first.names.slice());
  const [items, setItems] = useState(first.items.slice());
  const [values, setValues] = useState(() => cloneValues(first.values));
  const [start, setStart] = useState(first.start);
  const [structureToken, setStructureToken] = useState(0);
  const [valueToken, setValueToken] = useState(0);
  const [presetToken, setPresetToken] = useState(0);
  const [valueKind, setValueKind] = useState("price");
  const [ranks, setRanks] = useState(() => orderRanks(first.values));
  const [ranksFollowScores, setRanksFollowScores] = useState(true);
  const [rrOrder, setRrOrder] = useState(() => initialOrder(first.names.length));
  const [rrPicks, setRrPicks] = useState([]);
  const [compareToken, setCompareToken] = useState(0);
  const [elicit, setElicit] = useState(null);

  useEffect(() => {
    document.body.dataset.people = String(names.length);
  }, [names.length]);

  const preset = findPreset(presetId);
  const blurb = preset
    ? preset.blurb
    : ranksFollowScores
      ? "These scores have been edited. The rule's answer is recomputed. Items on this page stay where you last put them, unless you press Apply the rule's answer. Changing a score clears the round-robin picks, because the favorite can change."
      : "These scores have been edited. Round-robin is using its own ranking, so changing a score here leaves that round as it is.";
  const rrBlurb = preset?.rrBlurb || "";

  function resetRound(people) {
    setRrOrder(initialOrder(people));
    setRrPicks([]);
  }

  function loadPreset(id) {
    const next = findPreset(id);
    if (!next) return;
    setPresetId(next.id);
    setNames(next.names.slice());
    setItems(next.items.slice());
    setStart(next.start || "greedy");
    setStructureToken((token) => token + 1);
    setValueToken((token) => token + 1);
    setPresetToken((token) => token + 1);
    setElicit(null);
    if (next.values) {
      setValues(cloneValues(next.values));
      setValueKind("price");
      setRanks(orderRanks(next.values));
      setRanksFollowScores(true);
    } else {
      setValues(null);
      setValueKind("rank");
      setRanks(cloneValues(next.ranks));
      setRanksFollowScores(false);
    }
    resetRound(next.names.length);
  }

  function loadCustom({ names: nextNames, items: nextItems, values: nextValues, start: nextStart, valueKind: nextKind, ranks: nextRanks, elicit: nextElicit }) {
    const scored = nextKind !== "rank";
    setPresetId("custom");
    setNames(nextNames.slice());
    setItems(nextItems.slice());
    setValues(scored && nextValues ? cloneValues(nextValues) : null);
    setStart(nextStart);
    setValueKind(scored ? "price" : "rank");
    setRanks(scored ? orderRanks(nextValues) : cloneValues(nextRanks));
    setRanksFollowScores(scored);
    setElicit(nextElicit);
    setStructureToken((token) => token + 1);
    setValueToken((token) => token + 1);
    setPresetToken((token) => token + 1);
    resetRound(nextNames.length);
  }

  function renamePerson(index, name) {
    return renameList(names, setNames, index, name);
  }

  function renameItem(index, name) {
    return renameList(items, setItems, index, name);
  }

  function updateValue(person, item, number) {
    if (!values || values[person][item] === number) return;
    const next = values.map((row) => row.slice());
    next[person][item] = number;
    setValues(next);
    setValueKind("price");
    setPresetId("custom");
    if (ranksFollowScores) {
      setRanks(orderRanks(next));
      setRrPicks([]);
    }
    setValueToken((token) => token + 1);
  }

  function useRanks(rankGrid) {
    setRanks(cloneValues(rankGrid));
    setRanksFollowScores(false);
    setPresetId("custom");
    setRrPicks([]);
    setValueToken((token) => token + 1);
  }

  function setPeopleCount(count) {
    if (!Number.isInteger(count) || count < LIMITS.minPeople || count === names.length) return;
    setNames((current) => growLabels(current.slice(0, count), count, agentName));
    const width = items.length;
    if (values && ranksFollowScores) {
      const nextValues = fitScores(values, count, width);
      setValues(nextValues);
      setRanks(orderRanks(nextValues));
    } else {
      if (values) setValues(fitScores(values, count, width));
      setRanks(fitRanks(ranks, count, width));
    }
    setPresetId("custom");
    setStructureToken((token) => token + 1);
    resetRound(count);
  }

  function setItemCount(count) {
    if (!Number.isInteger(count) || count < LIMITS.minItems || count === items.length) return;
    setItems((current) => growLabels(current.slice(0, count), count, itemName));
    const people = names.length;
    if (values && ranksFollowScores) {
      const nextValues = fitScores(values, people, count);
      setValues(nextValues);
      setRanks(orderRanks(nextValues));
    } else {
      if (values) setValues(fitScores(values, people, count));
      setRanks(fitRanks(ranks, people, count));
    }
    setPresetId("custom");
    setStructureToken((token) => token + 1);
    setRrPicks([]);
  }

  function shuffleRound() {
    setRrOrder(shuffledOrder(names.length));
    setRrPicks([]);
  }

  function moveRound(index, direction) {
    setRrOrder((current) => moveOrder(current, index, direction));
    setRrPicks([]);
  }

  function takeRankItem(item) {
    setRrPicks((current) => {
      if (current.length >= items.length || remainingItems(current, items.length).indexOf(item) < 0) return current;
      return appendRankPick(ranks, rrOrder, current, item);
    });
  }

  function takeFavorite() {
    setRrPicks((current) => {
      if (current.length >= items.length) return current;
      const remaining = remainingItems(current, items.length);
      const user = rrOrder[current.length % rrOrder.length];
      return appendRankPick(ranks, rrOrder, current, favoriteRankItem(ranks, user, remaining));
    });
  }

  function finishFavorites() {
    setRrPicks((current) => (current.length >= items.length ? current : finishRankPicks(ranks, rrOrder, current)));
  }

  function restartRound() {
    setRrPicks([]);
  }

  function compareWithMnw() {
    if (compareBlockReason({ values, ranksFollowScores, picks: rrPicks, itemCount: items.length })) return;
    setCompareToken((token) => token + 1);
  }

  function commitDraft({ names: nextNames, items: nextItems, values: nextValues }) {
    const namesChanged = nextNames.length !== names.length || nextNames.some((name, index) => name !== names[index]);
    const itemsChanged = nextItems.length !== items.length || nextItems.some((item, index) => item !== items[index]);
    const valuesChanged =
      nextValues.length !== values.length ||
      nextValues.some(
        (row, index) => !values[index] || row.length !== values[index].length || row.some((cell, column) => cell !== values[index][column])
      );
    if (!namesChanged && !itemsChanged && !valuesChanged) return;
    if (namesChanged) setNames(nextNames.slice());
    if (itemsChanged) setItems(nextItems.slice());
    if (valuesChanged && nextValues) {
      setValues(cloneValues(nextValues));
      setValueKind("price");
      if (ranksFollowScores) setRanks(orderRanks(nextValues));
      else if (itemsChanged || nextNames.length !== names.length) setRanks(fitRanks(ranks, nextValues.length, nextValues[0].length));
    }
    setPresetId("custom");
    if (itemsChanged || nextNames.length !== names.length) setStructureToken((token) => token + 1);
    if (nextNames.length !== names.length) setRrOrder(initialOrder(nextNames.length));
    if (itemsChanged || nextNames.length !== names.length || (valuesChanged && ranksFollowScores)) setRrPicks([]);
    if (valuesChanged) setValueToken((token) => token + 1);
  }

  return (
    <InstanceContext.Provider
      value={{
        presetId,
        names,
        items,
        values,
        start,
        blurb,
        structureToken,
        valueToken,
        presetToken,
        valueKind,
        rrBlurb,
        ranks,
        ranksFollowScores,
        rrOrder,
        rrPicks,
        compareToken,
        elicit,
        loadPreset,
        loadCustom,
        renamePerson,
        renameItem,
        updateValue,
        useRanks,
        setPeopleCount,
        setItemCount,
        commitDraft,
        shuffleRound,
        moveRound,
        takeRankItem,
        takeFavorite,
        finishFavorites,
        restartRound,
        compareWithMnw,
      }}
    >
      {children}
    </InstanceContext.Provider>
  );
}

function growLabels(next, count, make) {
  while (next.length < count) appendLabel(next, make(next.length), [make]);
  return next;
}

function fitScores(matrix, people, width) {
  const next = matrix.slice(0, people).map((row) => {
    const line = row.slice(0, width);
    while (line.length < width) line.push(0);
    return line;
  });
  while (next.length < people) next.push(Array(width).fill(0));
  return next;
}

function fitRanks(rankGrid, people, width) {
  const next = (rankGrid || []).slice(0, people).map((row) => {
    const line = row.slice(0, width).map((rank) => (rank >= 1 && rank <= width ? rank : width));
    while (line.length < width) line.push(width);
    return line;
  });
  while (next.length < people) next.push(Array(width).fill(1));
  return next;
}

function renameList(current, setCurrent, index, name) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed || !Number.isInteger(index) || index < 0 || index >= current.length) return false;
  if (current.some((existing, existingIndex) => existingIndex !== index && existing === trimmed)) return false;
  if (current[index] === trimmed) return true;
  setCurrent((list) => {
    if (!Number.isInteger(index) || index < 0 || index >= list.length) return list;
    if (list.some((existing, existingIndex) => existingIndex !== index && existing === trimmed)) return list;
    if (list[index] === trimmed) return list;
    const next = list.slice();
    next[index] = trimmed;
    return next;
  });
  return true;
}

export function useInstance() {
  const value = useContext(InstanceContext);
  if (!value) throw new Error("useInstance must be used inside InstanceProvider");
  return value;
}
