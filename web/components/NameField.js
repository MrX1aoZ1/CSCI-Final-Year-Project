"use client";

import { useEffect, useState } from "react";

export function NameField({ value, label, className, onCommit, disabled = false }) {
  const [text, setText] = useState(value);

  useEffect(() => {
    setText(value);
  }, [value]);

  function commit(event) {
    const raw = event.currentTarget.value;
    if (raw.trim() === value) {
      setText(value);
      return;
    }
    if (!onCommit(raw)) setText(value);
  }

  return (
    <input
      className={className}
      aria-label={label}
      value={text}
      disabled={disabled}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    />
  );
}
