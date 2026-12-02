"use client";

import { useEffect, useState } from "react";
import { LIMITS } from "../lib/elicit";
import { MNW_PRESETS, RR_PRESETS } from "../lib/presets";
import { useInstance } from "./InstanceProvider";

function readyCount(text, min) {
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  if (!Number.isSafeInteger(number) || number < min) return null;
  return number;
}

function CountField({ label, value, min, onCommit }) {
  const [text, setText] = useState(String(value));
  const [warn, setWarn] = useState(false);

  useEffect(() => {
    setText(String(value));
    setWarn(false);
  }, [value]);

  function commit(raw) {
    const number = readyCount(raw, min);
    if (number == null) {
      setText(String(value));
      setWarn(true);
      return;
    }
    setWarn(false);
    if (number !== value) onCommit(number);
  }

  return (
    <label>
      {label}
      <input
        className="size-input"
        inputMode="numeric"
        aria-label={label}
        value={text}
        onChange={(event) => {
          setText(event.target.value.trim());
          setWarn(false);
        }}
        onBlur={(event) => commit(event.target.value.trim())}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      {warn ? <span className="warn">{`Enter an integer of at least ${min}`}</span> : null}
    </label>
  );
}

export function PresetBar({ page = "mnw", children, letterLabels = false, peopleCount, itemCount, onPeopleCount, onItemCount }) {
  const { presetId, names, items, loadPreset, setPeopleCount, setItemCount } = useInstance();
  const presets = page === "rr" ? RR_PRESETS : MNW_PRESETS;
  const people = peopleCount ?? names.length;
  const itemTotal = itemCount ?? items.length;
  const listed = presets.some((preset) => preset.id === presetId);
  const commitPeople = onPeopleCount ?? ((count) => setPeopleCount(count, letterLabels));
  const commitItems = onItemCount ?? ((count) => setItemCount(count, letterLabels));
  return (
    <>
      <div className="toolbar">
        <label>
          Example
          <select value={listed ? presetId : "custom"} onChange={(event) => loadPreset(event.target.value)} aria-label="Example">
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {page === "rr" && preset.rrLabel ? preset.rrLabel : preset.label}
              </option>
            ))}
            <option value="custom" disabled>
              Custom matrix
            </option>
          </select>
        </label>
        {children}
        <span className="tool-group">
          <CountField label="People" value={people} min={LIMITS.minPeople} onCommit={commitPeople} />
          <CountField label="Items" value={itemTotal} min={LIMITS.minItems} onCommit={commitItems} />
        </span>
      </div>
    </>
  );
}
