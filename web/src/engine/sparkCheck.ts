/**
 * Spark Check: turns the photo AI's guess into a battery probability, asks the most useful
 * questions, and decides whether to warn, to sort the item, or to admit that it does not know the item.
 *
 * Questions are only asked when they can change the advice: an item that clearly belongs in one
 * ordinary bin gets none, and an item that SortSure does not recognise gets one battery question.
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
  /** A clearer wording when the photo AI has recognised the type. */
  textFor?: Record<string, string>;
  yesIfBattery: number;
  yesIfNoBattery: number;
  byClass?: Record<string, { yesIfBattery?: number; yesIfNoBattery?: number }>;
}

export interface Rules {
  batteryChance: Record<string, number>;
  /** sure: no question above this; known: below this the item counts as not recognised */
  thresholds: { warn: number; sure: number; known: number; warnAfterQuestions: number; maxQuestions: number };
  /** Ordinary types that share a bin, so mixing them up does not change the advice. */
  sameBin: string[][];
  questions: Question[];
  batteryCheck: string;
}

export interface Session {
  readonly classes: readonly string[];
  /** joint[k] = [P(type k and no battery), P(type k and battery)], summing to 1 overall */
  readonly joint: readonly (readonly [number, number])[];
  readonly photo: readonly number[];
  readonly asked: readonly { id: string; answer: Answer }[];
  readonly batteryAnswer?: Answer;
}

export type Step =
  | { kind: "ask"; question: Question; text: string; pBattery: number }
  | { kind: "battery_check"; text: string; pBattery: number; known: boolean }
  | { kind: "warn"; pBattery: number; reason: "likely_battery" | "still_unsure" | "battery_check" }
  | { kind: "sort"; topClass: string; topProbability: number; pBattery: number }
  | { kind: "unknown"; pBattery: number };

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
  return { classes, joint, photo: photo.map((p) => p / total), asked: [] };
}

export function pBattery(s: Session): number {
  return s.joint.reduce((a, [, b]) => a + b, 0);
}

/** Current P(type), after the answers so far. */
export function typeProbabilities(s: Session): number[] {
  return s.joint.map(([n, b]) => n + b);
}

/** What the photo most likely shows: a group of types that share a bin, or one battery-check type. */
function leader(s: Session, rules: Rules): { cls: string; p: number; ordinary: boolean } {
  const of = (c: string) => s.photo[s.classes.indexOf(c)]!;
  const ordinary = rules.sameBin.map((g) => ({
    cls: g.reduce((a, b) => (of(b) > of(a) ? b : a)), p: g.reduce((sum, c) => sum + of(c), 0), ordinary: true,
  }));
  const single = s.classes.filter((c) => !rules.sameBin.flat().includes(c)).map((c) => ({ cls: c, p: of(c), ordinary: false }));
  return [...ordinary, ...single].reduce((a, b) => (b.p > a.p ? b : a));
}

function likelihood(q: Question, cls: string): [number, number] {
  const o = q.byClass?.[cls] ?? {};
  return [o.yesIfNoBattery ?? q.yesIfNoBattery, o.yesIfBattery ?? q.yesIfBattery];
}

function update(joint: Session["joint"], classes: readonly string[], q: Question, yes: boolean) {
  const next = joint.map(([n, b], k) => {
    const l = likelihood(q, classes[k]!);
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
    pYes += n * l[0] + b * l[1];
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
  const best = leader(s, rules);
  const sort: Step = { kind: "sort", topClass: best.cls, topProbability: s.photo[s.classes.indexOf(best.cls)]!, pBattery: p };
  // a likely bin made of several unlikely types (30% paper, 30% glass...) is still a guess, so the type itself must be likely too
  const known = best.p >= t.known && sort.topProbability >= t.known && best.cls !== "battery";
  if (s.batteryAnswer !== undefined) {
    if (s.batteryAnswer !== "no") return { kind: "warn", pBattery: p, reason: "battery_check" };
    return known ? sort : { kind: "unknown", pBattery: p };
  }
  if (p >= t.warn) return { kind: "warn", pBattery: p, reason: "likely_battery" };
  if (best.ordinary && best.p >= t.sure) return sort;
  // smart questions assume the battery is inside something, so a possible loose battery gets the direct question instead
  const loose = s.photo[s.classes.indexOf("battery")]! >= 0.1;
  if (!known || best.ordinary || loose) return { kind: "battery_check", text: rules.batteryCheck, pBattery: p, known };
  if (s.asked.length && p <= t.warnAfterQuestions) return sort;
  const q = s.asked.length < t.maxQuestions ? bestQuestion(s, rules) : null;
  if (q) return { kind: "ask", question: q, text: q.textFor?.[best.cls] ?? q.text, pBattery: p };
  return { kind: "warn", pBattery: p, reason: "still_unsure" };
}

export function answer(s: Session, rules: Rules, questionId: string, a: Answer): Session {
  const q = rules.questions.find((x) => x.id === questionId);
  if (!q) throw new Error(`unknown question ${questionId}`);
  if (s.asked.some((x) => x.id === questionId)) throw new Error(`already asked ${questionId}`);
  const joint = a === "not_sure" ? s.joint : update(s.joint, s.classes, q, a === "yes");
  return { ...s, joint, asked: [...s.asked, { id: questionId, answer: a }] };
}

export function answerBatteryCheck(s: Session, rules: Rules, a: Answer): Session {
  if (next(s, rules).kind !== "battery_check") throw new Error("the battery check is not due");
  return { ...s, batteryAnswer: a };
}
