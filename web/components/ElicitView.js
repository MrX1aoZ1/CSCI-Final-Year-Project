"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LIMITS, QUESTIONS, chooseRule, validateEntry } from "../lib/elicit";
import { agentName, agentNames, itemName, itemNames as defaultItemNames } from "../lib/labels";
import { useInstance } from "./InstanceProvider";

function fitList(current, count, make) {
  const next = current.slice(0, count);
  while (next.length < count) next.push(make(next.length));
  return next.length === current.length && next.every((value, index) => value === current[index]) ? current : next;
}

function fitGrid(current, rows, cols) {
  const next = [];
  for (let row = 0; row < rows; row += 1) {
    const source = current[row] || [];
    const line = source.slice(0, cols);
    while (line.length < cols) line.push("");
    next.push(line);
  }
  const same =
    current.length === next.length &&
    next.every((line, row) => line.length === (current[row] || []).length && line.every((value, col) => value === current[row][col]));
  return same ? current : next;
}

export function ElicitView() {
  const router = useRouter();
  const { loadCustom } = useInstance();
  const [answers, setAnswers] = useState({ information: "" });
  const [peopleText, setPeopleText] = useState("2");
  const [itemText, setItemText] = useState("3");
  const [personNames, setPersonNames] = useState(() => agentNames(2));
  const [itemNames, setItemNames] = useState(() => defaultItemNames(3));
  const [prices, setPrices] = useState([
    ["", "", ""],
    ["", "", ""],
  ]);
  const [ranks, setRanks] = useState([
    ["", "", ""],
    ["", "", ""],
  ]);
  const [errors, setErrors] = useState([]);
  const [destination, setDestination] = useState(null);

  const complete = QUESTIONS.every((question) => answers[question.id]);
  const decision = complete ? chooseRule(answers) : null;
  const peopleCount = Number(peopleText);
  const itemCount = Number(itemText);
  const sizeOk =
    Number.isInteger(peopleCount) &&
    peopleCount >= LIMITS.minPeople &&
    Number.isInteger(itemCount) &&
    itemCount >= LIMITS.minItems;
  const kind = decision?.rule === "mnw" ? "price" : decision?.rule === "rr" ? "rank" : null;

  useEffect(() => {
    if (!sizeOk) return;
    setPersonNames((current) => fitList(current, peopleCount, agentName));
    setItemNames((current) => fitList(current, itemCount, itemName));
    setPrices((current) => fitGrid(current, peopleCount, itemCount));
    setRanks((current) => fitGrid(current, peopleCount, itemCount));
  }, [peopleCount, itemCount, sizeOk]);

  useEffect(() => {
    if (destination) router.push(destination);
  }, [destination, router]);

  function choose(id, option) {
    setAnswers((current) => ({ ...current, [id]: option }));
    setErrors([]);
  }

  function editGrid(setter, person, item, raw) {
    setter((current) => current.map((row, rowIndex) => (rowIndex === person ? row.map((cell, col) => (col === item ? raw : cell)) : row)));
    setErrors([]);
  }

  function submit() {
    if (!decision || !sizeOk) return;
    const grid = kind === "price" ? prices : ranks;
    const result = validateEntry({ names: personNames, items: itemNames, grid, kind });
    if (result.errors.length) {
      setErrors(result.errors);
      return;
    }
    loadCustom({
      names: result.names,
      items: result.items,
      values: result.values,
      start: decision.rule === "mnw" ? "mnw" : "greedy",
      valueKind: kind,
      ranks: result.ranks,
      elicit: decision,
    });
    setDestination(decision.rule === "mnw" ? "/mnw" : "/rr");
  }

  return (
    <>
      <header className="top">
        <p className="kicker">Choose a rule</p>
        <h1>First ask what information this instance has</h1>
        <p className="lead">
          One question decides which rule to use, and what that rule actually guarantees. When each good can be given a relative score, the next step is to enter values and then use MNW. When only a ranking is available, the next step is to enter that ranking and then take turns.
        </p>
      </header>
      {QUESTIONS.map((question) => (
        <fieldset className="question" key={question.id}>
          <legend>{question.prompt}</legend>
          {question.options.map((option) => (
            <label className="choice" key={option.id}>
              <input
                type="radio"
                name={question.id}
                value={option.id}
                checked={answers[question.id] === option.id}
                onChange={() => choose(question.id, option.id)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <p className="status" aria-live="polite">
        {decision ? `${decision.headline} ${decision.guarantee}` : "The rule is chosen after this question is answered."}
      </p>
      {kind ? (
        <section>
          <h2>{kind === "price" ? "Enter the people, the names, and the values" : "Enter the people, the names, and the ranking"}</h2>
          <div className="toolbar">
            <label>
              <input
                className="size-input"
                inputMode="numeric"
                aria-label="Number of agents"
                value={peopleText}
                onChange={(event) => setPeopleText(event.target.value.trim())}
              />
              Agents
            </label>
            <label>
              <input
                className="size-input"
                inputMode="numeric"
                aria-label="Number of items"
                value={itemText}
                onChange={(event) => setItemText(event.target.value.trim())}
              />
              Items
            </label>
          </div>
          <p className="blurb">
            {kind === "price"
              ? "A value is that agent's relative score for that one good, not money. Their utility is the sum of the values of the goods they receive. 0 means they do not care about that good."
              : "1 means wanted most. The same number may be repeated when two goods are wanted equally. These cells are not values."}
          </p>
          {sizeOk ? (
            <table className="matrix">
              <thead>
                <tr>
                  <th />
                  {itemNames.map((item, index) => (
                    <th key={index}>
                      <input
                        aria-label={`Name of item ${index + 1}`}
                        placeholder={itemName(index)}
                        value={item}
                        onChange={(event) => setItemNames((current) => current.map((name, itemIndex) => (itemIndex === index ? event.target.value : name)))}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {personNames.map((person, personIndex) => (
                  <tr key={personIndex}>
                    <th>
                      <input
                        aria-label={`Name of person ${personIndex + 1}`}
                        placeholder={agentName(personIndex)}
                        value={person}
                        onChange={(event) =>
                          setPersonNames((current) => current.map((name, index) => (index === personIndex ? event.target.value : name)))
                        }
                      />
                    </th>
                    {(kind === "price" ? prices : ranks)[personIndex]?.map((cell, itemIndex) => (
                      <td key={itemIndex}>
                        <input
                          className="value-input"
                          inputMode="numeric"
                          aria-label={
                            (person.trim() || agentName(personIndex)) +
                            (kind === "price" ? "'s value for " : "'s rank for ") +
                            (itemNames[itemIndex].trim() || itemName(itemIndex))
                          }
                          value={cell}
                          onChange={(event) => editGrid(kind === "price" ? setPrices : setRanks, personIndex, itemIndex, event.target.value)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="warn">People must be an integer of at least {LIMITS.minPeople}, and there must be at least {LIMITS.minItems} item.</p>
          )}
          {errors.map((error) => (
            <p className="warn" key={error}>
              {error}
            </p>
          ))}
          <button type="button" className="primary" onClick={submit} disabled={!sizeOk}>
            {kind === "price" ? "Open MNW with these values" : "Start Round-Robin with this ranking"}
          </button>
        </section>
      ) : null}
    </>
  );
}