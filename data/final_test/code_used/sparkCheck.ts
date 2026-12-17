/**
 * Spark Check: turns the photo AI's guess into a battery probability, asks the most useful
 * questions, and decides whether to warn or let the user sort the item.
 *
 * The hidden state is (object type, battery yes/no). The photo gives P(type); the rules give each
 * type's battery chance. Each answer updates the joint probabilities with Bayes' rule, assuming
 * answers are independent once the type and battery state are known. "Not sure" changes nothing.
 * Pure functions only: every call returns a new session, so the UI can keep history for "back".
 */

export type Answer = "yes" | "no" | "not_sure";

export interface Question {
  id: string;
  text: string;
  yesIfBattery: number;
  yesIfNoBattery: number;
  /** Only useful for these types; for others the answer says nothing about a battery. */
  onlyFor?: string[];
  byClass?: Record<string, { yesIfBattery?: number; yesIfNoBattery?: number }>;
}

export interface Rules {
  batteryChance: Record<string, number>;
  thresholds: { warn: number; clear: number; warnAfterQuestions: number; maxQuestions: number; unknown: number };
  questions: Question[];
  finalCheck: { text: string; skipForFood: boolean };
}

export interface Session {
  readonly classes: readonly string[];
  /** joint[k] = [P(type k and no battery), P(type k and battery)], summing to 1 overall */
  readonly joint: readonly (readonly [number, number])[];
  readonly photo: readonly number[];
  readonly asked: readonly { id: string; answer: Answer }[];
  readonly searchDeclined: boolean;
  readonly finalAnswer?: Answer | "food";
}

export type Step =
  | { kind: "search"; pBattery: number; topClass: string; topProbability: number }
  | { kind: "ask"; question: Question; pBattery: number; number: number }
  | { kind: "final_check"; text: string; pBattery: number; canSkipForFood: boolean }
  | { kind: "warn"; pBattery: number; reason: "likely_battery" | "still_unsure" | "final_check" }
  | { kind: "sort"; topClass: string; pBattery: number };

const MIN_GAIN = 0.01; // bits; a question that teaches less than this is not worth asking

export function start(photo: readonly number[], classes: readonly string[], rules: Rules): Session {
  if (photo.length !== classes.length) throw new Error("photo and classes differ in length");
  const total = photo.reduce((a, b) => a + b, 0);
  if (!(total > 0) || photo.some((p) => !(p >= 0))) throw new Error("photo probabilities are invalid");
  const joint = classes.map((c, k) => {
    const chance = rules.batteryChance[c];
    if (chance === undefined) throw new Error(`no battery chance for ${c}`);
    const p = photo[k]! / total;
    return [p * (1 - chance), p * chance] as const;
  });
  return { classes, joint, photo: photo.map((p) => p / total), asked: [], searchDeclined: false };
}

export function pBattery(s: Session): number {
  return s.joint.reduce((a, [, b]) => a + b, 0);
}

/** Current P(type), after the answers so far. */
export function typeProbabilities(s: Session): number[] {
  return s.joint.map(([n, b]) => n + b);
}

function top(s: Session): { cls: string; p: number } {
  let k = 0;
  s.photo.forEach((p, i) => { if (p > s.photo[k]!) k = i; });
  return { cls: s.classes[k]!, p: s.photo[k]! };
}

function likelihood(q: Question, cls: string): [number, number] | null {
  if (q.onlyFor && !q.onlyFor.includes(cls)) return null; // uninformative for this type
  const o = q.byClass?.[cls] ?? {};
  return [o.yesIfNoBattery ?? q.yesIfNoBattery, o.yesIfBattery ?? q.yesIfBattery];
}

function update(joint: Session["joint"], classes: readonly string[], q: Question, yes: boolean) {
  const next = joint.map(([n, b], k) => {
    const l = likelihood(q, classes[k]!);
    if (!l) return [n, b] as const;
    return yes ? ([n * l[0], b * l[1]] as const) : ([n * (1 - l[0]), b * (1 - l[1])] as const);
  });
  const z = next.reduce((a, [n, b]) => a + n + b, 0);
  return next.map(([n, b]) => [n / z, b / z] as const);
}

const H = (p: number) => (p <= 0 || p >= 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p)));

/** How much one question is expected to reduce uncertainty about the battery, in bits. */
export function expectedGain(s: Session, q: Question): number {
  let pYes = 0;
  s.joint.forEach(([n, b], k) => {
    const l = likelihood(q, s.classes[k]!);
    pYes += l ? n * l[0] + b * l[1] : 0.5 * (n + b); // uninformative: no effect either way
  });
  if (pYes <= 0 || pYes >= 1) return 0;
  const after = (yes: boolean) => pBattery({ ...s, joint: update(s.joint, s.classes, q, yes) });
  return H(pBattery(s)) - (pYes * H(after(true)) + (1 - pYes) * H(after(false)));
}

export function bestQuestion(s: Session, rules: Rules): Question | null {
  let best: Question | null = null;
  let bestGain = MIN_GAIN;
  for (const q of rules.questions) {
    if (s.asked.some((a) => a.id === q.id)) continue;
    const g = expectedGain(s, q);
    if (g > bestGain) { best = q; bestGain = g; }
  }
  return best;
}

export function next(s: Session, rules: Rules): Step {
  const t = rules.thresholds;
  const p = pBattery(s);
  const best = top(s);
  if (s.finalAnswer !== undefined) {
    return s.finalAnswer === "no" || s.finalAnswer === "food"
      ? { kind: "sort", topClass: best.cls, pBattery: p }
      : { kind: "warn", pBattery: p, reason: "final_check" };
  }
  if (best.p < t.unknown && !s.searchDeclined && s.asked.length === 0) {
    return { kind: "search", pBattery: p, topClass: best.cls, topProbability: best.p };
  }
  const finalCheck: Step = {
    kind: "final_check", text: rules.finalCheck.text, pBattery: p,
    canSkipForFood: rules.finalCheck.skipForFood && best.cls === "food_waste",
  };
  if (p >= t.warn) return { kind: "warn", pBattery: p, reason: "likely_battery" };
  if (p <= t.clear) return finalCheck;
  const q = s.asked.length < t.maxQuestions ? bestQuestion(s, rules) : null;
  if (q) return { kind: "ask", question: q, pBattery: p, number: s.asked.length + 1 };
  return p > t.warnAfterQuestions ? { kind: "warn", pBattery: p, reason: "still_unsure" } : finalCheck;
}

export function answer(s: Session, rules: Rules, questionId: string, a: Answer): Session {
  const q = rules.questions.find((x) => x.id === questionId);
  if (!q) throw new Error(`unknown question ${questionId}`);
  if (s.asked.some((x) => x.id === questionId)) throw new Error(`already asked ${questionId}`);
  const joint = a === "not_sure" ? s.joint : update(s.joint, s.classes, q, a === "yes");
  return { ...s, joint, asked: [...s.asked, { id: questionId, answer: a }] };
}

export function answerFinalCheck(s: Session, rules: Rules, a: Answer | "food"): Session {
  const step = next(s, rules);
  if (step.kind !== "final_check") throw new Error("the final check is not due");
  if (a === "food" && !step.canSkipForFood) throw new Error("the food shortcut is only for food waste");
  return { ...s, finalAnswer: a };
}

export function declineSearch(s: Session): Session {
  return { ...s, searchDeclined: true };
}
