"use client";

import { useInstance } from "./InstanceProvider";

export function RuleNote() {
  const { elicit } = useInstance();
  if (!elicit) return null;
  return (
    <p className="blurb">
      {elicit.headline} {elicit.guarantee}
    </p>
  );
}
