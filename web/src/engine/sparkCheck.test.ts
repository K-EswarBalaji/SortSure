import { describe, expect, it } from "vitest";
import rulesJson from "../../public/rules/spark.json";
import { answer, answerBatteryCheck, next, pBattery, start, type Answer, type Rules, type Session } from "./sparkCheck";

const rules = rulesJson as Rules;
const CLASSES = ["battery", "cardboard", "computer_mouse", "food_waste", "glass", "headphones", "metal",
  "paper", "plastic", "remote_control", "toothbrush", "toy", "trash"];
const photo = (p: Record<string, number>) => CLASSES.map((c) => p[c] ?? 0);
const begin = (p: Record<string, number>) => start(photo(p), CLASSES, rules);

/** Answer every question the same way and return the final step. */
function run(s: Session, a: Answer, check: Answer = a) {
  for (let i = 0; i < 10; i++) {
    const step = next(s, rules);
    if (step.kind === "ask") s = answer(s, rules, step.question.id, a);
    else if (step.kind === "battery_check") s = answerBatteryCheck(s, rules, check);
    else return { step, s, questions: s.asked.length + (s.batteryAnswer ? 1 : 0) };
  }
  throw new Error("did not finish");
}

describe("battery probability", () => {
  it("matches the worked example in the design", () => {
    expect(pBattery(begin({ toothbrush: 0.95, plastic: 0.05 }))).toBeCloseTo(0.286, 3);
  });
  it("normalizes photo scores that do not sum to 1", () => {
    expect(pBattery(begin({ paper: 2 }))).toBeCloseTo(0.01, 6);
  });
  it("rejects bad input", () => {
    expect(() => start([1, 2], CLASSES, rules)).toThrow();
    expect(() => begin({})).toThrow();
    expect(() => start(photo({ paper: 1 }), [...CLASSES.slice(0, 12), "vape"], rules)).toThrow();
  });
});

describe("ordinary waste", () => {
  it("gets a bin with no question when the photo is clear", () => {
    for (const c of rules.sameBin.flat()) expect(next(begin({ [c]: 1 }), rules), c).toMatchObject({ kind: "sort", topClass: c });
  });
  it("needs no question when the AI only mixes up types that share a bin", () => {
    expect(next(begin({ plastic: 0.5, glass: 0.45, toy: 0.05 }), rules)).toMatchObject({ kind: "sort", topClass: "plastic" });
  });
  it("gets one question, not more, when it might be something else", () => {
    const s = begin({ plastic: 0.75, remote_control: 0.25 });
    expect(next(s, rules)).toMatchObject({ kind: "battery_check", known: true });
    expect(run(s, "no")).toMatchObject({ questions: 1, step: { kind: "sort", topClass: "plastic" } });
  });
});

describe("battery items", () => {
  it("warns at once for a clear battery or remote", () => {
    expect(next(begin({ battery: 0.99, plastic: 0.01 }), rules)).toMatchObject({ kind: "warn", reason: "likely_battery" });
    expect(next(begin({ remote_control: 1 }), rules).kind).toBe("warn");
  });
  it("asks one question that fits the item, and believes a clear answer", () => {
    for (const c of ["toothbrush", "headphones", "computer_mouse", "toy"]) {
      const s = begin({ [c]: 1 });
      expect(next(s, rules), c).toMatchObject({ kind: "ask", text: rules.questions[0]!.textFor![c] });
      expect(run(s, "yes"), c).toMatchObject({ questions: 1, step: { kind: "warn" } });
      expect(run(s, "no"), c).toMatchObject({ questions: 1, step: { kind: "sort", topClass: c } });
    }
  });
  it("never asks more than two questions, and warns if still unsure", () => {
    expect(run(begin({ toothbrush: 0.7, toy: 0.3 }), "not_sure")).toMatchObject({ questions: 2, step: { kind: "warn", reason: "still_unsure" } });
  });
  it("never repeats a question", () => {
    const { s } = run(begin({ headphones: 0.7, toy: 0.3 }), "not_sure");
    expect(new Set(s.asked.map((a) => a.id)).size).toBe(s.asked.length);
    expect(() => answer(s, rules, s.asked[0]!.id, "no")).toThrow();
  });
  it("treats 'not sure' as no new information", () => {
    const s = begin({ toothbrush: 1 });
    expect(pBattery(answer(s, rules, "charge", "not_sure"))).toBe(pBattery(s));
  });
  it("asks directly about a possible loose battery (missed in the final test)", () => {
    const s = begin({ battery: 0.48, plastic: 0.52 });
    expect(next(s, rules).kind).toBe("battery_check");
    expect(rules.batteryCheck).toMatch(/is it a battery/i);
    expect(rules.batteryCheck).toMatch(/need batteries/i); // a remote control does nothing by itself, so the question must name this
    expect(run(s, "no", "yes").step).toMatchObject({ kind: "warn", reason: "battery_check" });
  });
});

describe("items SortSure does not recognise", () => {
  const unsure = begin({ paper: 0.25, plastic: 0.2, toy: 0.3, headphones: 0.25 });
  it("asks only about the battery, then admits it does not know the bin", () => {
    expect(next(unsure, rules)).toMatchObject({ kind: "battery_check", known: false });
    expect(run(unsure, "no")).toMatchObject({ questions: 1, step: { kind: "unknown" } });
  });
  it("does not guess a bin from several unlikely types", () => {
    const s = begin({ plastic: 0.4, glass: 0.35, toy: 0.25 });
    expect(next(s, rules)).toMatchObject({ kind: "battery_check", known: false });
    expect(run(s, "no").step.kind).toBe("unknown");
  });
  it("warns on yes and on not sure", () => {
    for (const a of ["yes", "not_sure"] as const) expect(run(unsure, a).step.kind).toBe("warn");
  });
  it("cannot be answered before it is due", () => {
    expect(() => answerBatteryCheck(begin({ toothbrush: 1 }), rules, "no")).toThrow();
  });
});

describe("safety", () => {
  it("a battery-check type with a real share of the photo is never sorted without a question", () => {
    for (const c of ["battery", "remote_control", "headphones", "computer_mouse", "toy", "toothbrush"]) {
      for (const share of [1, 0.5, 0.2, 0.11]) {
        const s = begin({ [c]: share, paper: 1 - share });
        expect(["ask", "warn", "battery_check"]).toContain(next(s, rules).kind);
        expect(run(s, "not_sure").step.kind).toBe("warn");
      }
    }
  });
});
