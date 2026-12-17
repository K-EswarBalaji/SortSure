/**
 * Step 16: score the final test.   npx tsx scripts/final-test.ts
 * Reads ../data/final_test/{labels.csv,probs.json} (from ml/final_test.py). Methods, warning rule and
 * targets are the ones written in the design before the test. Nothing is tuned here.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { answer, answerFinalCheck, bestQuestion, declineSearch, next, pBattery, start, type Answer, type Rules, type Session } from "../src/engine/sparkCheck";

const D = new URL("../../data/final_test/", import.meta.url);
const rules = JSON.parse(readFileSync(new URL("../public/rules/spark.json", import.meta.url), "utf8")) as Rules;
const { classes, p: probs } = JSON.parse(readFileSync(new URL("probs.json", D), "utf8")) as { classes: string[]; p: Record<string, number[]> };
const [head, ...lines] = readFileSync(new URL("labels.csv", D), "utf8").trim().split(/\r?\n/).map((l) => l.split(","));
const rows = lines.map((l) => Object.fromEntries(head!.map((h, i) => [h, l[i]!])) as Record<string, string>);
const known = rows.filter((r) => r.type !== "unknown"), unknown = rows.filter((r) => r.type === "unknown");
const T = rules.thresholds, FIXED = ["charge", "active", "parts"];

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const reply = (r: Record<string, string>, id: string, flip: number): Answer => {
  const a = r[id] === "n/a" ? "not_sure" : (r[id] as Answer);
  return a !== "not_sure" && rand() < flip ? (a === "yes" ? "no" : "yes") : a;
};
type Out = { warned: boolean; questions: number; searched?: boolean };
const decide = (s: Session): Out => ({ warned: pBattery(s) > T.warnAfterQuestions, questions: s.asked.length });

function photoOnly(r: Record<string, string>): Out { return decide(start(probs[r.file!]!, classes, rules)); }
function questionsOnly(r: Record<string, string>, flip: number): Out {
  let s = start(classes.map(() => 1), classes, rules);
  for (let q = bestQuestion(s, rules); q && s.asked.length < T.maxQuestions; q = bestQuestion(s, rules)) s = answer(s, rules, q.id, reply(r, q.id, flip));
  return decide(s);
}
function fixed(r: Record<string, string>, flip: number): Out {
  let s = start(probs[r.file!]!, classes, rules);
  for (const id of FIXED) s = answer(s, rules, id, reply(r, id, flip));
  return decide(s);
}
/** The website's own flow; finalCheck off = method D, on = the complete system. */
function smart(r: Record<string, string>, flip: number, finalCheck: boolean): Out {
  let s = start(probs[r.file!]!, classes, rules), searched = false;
  for (;;) {
    const step = next(s, rules);
    if (step.kind === "search") { searched = true; s = declineSearch(s); }
    else if (step.kind === "ask") s = answer(s, rules, step.question.id, reply(r, step.question.id, flip));
    else if (step.kind === "final_check" && finalCheck) s = answerFinalCheck(s, rules, reply(r, "final_check", flip));
    else return { warned: step.kind === "warn", questions: s.asked.length, searched };
  }
}
const methods: Record<string, (r: Record<string, string>, flip: number) => Out> = {
  "A photo only": photoOnly, "B questions only": questionsOnly, "C photo + fixed questions": fixed,
  "D photo + smart questions": (r, f) => smart(r, f, false), "Complete system (with final check)": (r, f) => smart(r, f, true),
};
function score(set: typeof rows, m: (r: Record<string, string>, flip: number) => Out, flip: number) {
  const n = flip ? 500 : 1; let missed = 0, alarms = 0, q = 0; const b = set.filter((r) => r.has_battery === "yes").length;
  for (let i = 0; i < n; i++) for (const r of set) { const o = m(r, flip); q += o.questions; if (r.has_battery === "yes") missed += +!o.warned; else alarms += +o.warned; }
  return { missed: missed / n, batteries: b, alarms: alarms / n, clean: set.length - b, questions: q / n / set.length };
}
const result: Record<string, unknown> = {};
const show = (x: number, n: number) => (n ? `${+x.toFixed(1)}/${n} (${((100 * x) / n).toFixed(1)}%)` : "-");
for (const [name, set] of [["all", known], ["phone", known.filter((r) => r.source === "phone")], ["web", known.filter((r) => r.source === "web")]] as const)
  for (const flip of [0, 0.1]) {
    console.log(`\n${name}, ${flip ? "10% of answers changed" : "true answers"}`);
    for (const [k, m] of Object.entries(methods)) {
      const x = score(set, m, flip); result[`${name}|${flip}|${k}`] = x;
      console.log(`  ${k.padEnd(36)} missed ${show(x.missed, x.batteries).padEnd(16)} false alarms ${show(x.alarms, x.clean).padEnd(16)} questions ${x.questions.toFixed(2)}`);
    }
  }
const caught = unknown.filter((r) => { const o = smart(r, 0, true); return o.searched || o.warned; });
const ub = unknown.filter((r) => r.has_battery === "yes");
result.unknown = { caught: caught.length, n: unknown.length, searched: unknown.filter((r) => smart(r, 0, true).searched).length,
  batteries: ub.length, missed: ub.filter((r) => !smart(r, 0, true).warned).length };
console.log("\nunknown items", result.unknown);
result.mistakes = known.flatMap((r) => Object.entries(methods).filter(([k]) => /^(D|Comp)/.test(k)).flatMap(([k, m]) => {
  const w = m(r, 0).warned; return w === (r.has_battery === "yes") ? [] : [`${k}: ${r.file} ${w ? "false alarm" : "MISSED"}`]; }));
console.log(result.mistakes);
writeFileSync(new URL("results.json", D), JSON.stringify(result, null, 1));
