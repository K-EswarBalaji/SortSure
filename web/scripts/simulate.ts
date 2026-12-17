/**
 * Tune the "sure" threshold on validation photos, then check the whole Spark Check flow on test photos.
 *   npm run simulate
 *
 * Reads ../data/results_blend/probs.json (from ml/export_probs.py). Answers are SIMULATED from the
 * answer rates in the rules file, so the flow results check the logic, not real-world accuracy.
 */
import { readFileSync } from "node:fs";
import { answer, answerBatteryCheck, next, start, type Rules, type Step } from "../src/engine/sparkCheck";

const rules = JSON.parse(readFileSync(new URL("../public/rules/spark.json", import.meta.url), "utf8")) as Rules;
const data = JSON.parse(readFileSync(new URL("../../data/results_blend/probs.json", import.meta.url), "utf8")) as {
  classes: string[]; val: { p: number[][]; y: number[] }; test: { p: number[][]; y: number[] };
};
const C = data.classes;
const SPARK = new Set(["battery", "computer_mouse", "headphones", "remote_control", "toothbrush", "toy"]);

// ---- 1. tune "sure" on validation photos only: how sure must the AI be before plain waste gets no question?
const GRID = [0.6, 0.7, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97, 0.99];
const pct = (a: number, b: number) => `${a} of ${b} (${((100 * a) / b).toFixed(1)}%)`;
const binOf = (c: string) => rules.sameBin.findIndex((g) => g.includes(c));
function direct(split: "val" | "test", sure: number) {
  const r = { spark: 0, waste: 0, wrongBin: 0, nSpark: 0, nWaste: 0 };
  data[split].p.forEach((p, i) => {
    const cls = C[data[split].y[i]!]!, spark = SPARK.has(cls);
    const step = next(start(p, C, rules), { ...rules, thresholds: { ...rules.thresholds, sure } });
    if (spark) r.nSpark++; else r.nWaste++;
    if (step.kind !== "sort") return;
    if (spark) r.spark++; else { r.waste++; if (binOf(cls) !== binOf(step.topClass)) r.wrongBin++; }
  });
  return r;
}
const line = (r: ReturnType<typeof direct>) => `plain waste with no question ${pct(r.waste, r.nWaste)}, wrong bin ${r.wrongBin}, battery-check items with no question ${pct(r.spark, r.nSpark)}`;
// rule: the lowest value with no wrong bin and at most 0.5% of battery-check items skipping the questions
const chosen = GRID.find((t) => { const r = direct("val", t); return r.wrongBin === 0 && r.spark / r.nSpark <= 0.005; })!;
for (const t of GRID) console.log(`  validation, sure at ${t}: ${line(direct("val", t))}${t === chosen ? "   <- chosen" : ""}`);
if (chosen !== rules.thresholds.sure) console.log(`The rules file says ${rules.thresholds.sure}; validation chooses ${chosen}. Update spark.json.`);

// ---- 2. the same on test photos
console.log(`\nTest photos: ${line(direct("test", rules.thresholds.sure))}`);

// ---- 3. full flow with simulated answers
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
function simulate(flip: number) {
  let unknown = 0, batteries = 0, missed = 0, clean = 0, alarms = 0, questions = 0;
  data.test.p.forEach((p, i) => {
    const cls = C[data.test.y[i]!]!;
    const hasBattery = rand() < rules.batteryChance[cls]!;
    const reply = (yesIfB: number, yesIfN: number) => {
      let yes = rand() < (hasBattery ? yesIfB : yesIfN);
      if (rand() < flip) yes = !yes; // a careless user
      return yes ? "yes" : "no";
    };
    let s = start(p, C, rules), step: Step = next(s, rules);
    for (let n = 0; n < 10 && (step.kind === "ask" || step.kind === "battery_check"); n++) {
      questions++;
      if (step.kind === "ask") {
        const q = step.question, o = q.byClass?.[cls] ?? {};
        s = answer(s, rules, q.id, reply(o.yesIfBattery ?? q.yesIfBattery, o.yesIfNoBattery ?? q.yesIfNoBattery));
      } else s = answerBatteryCheck(s, rules, reply(0.97, 0.05));
      step = next(s, rules);
    }
    const warned = step.kind === "warn";
    if (step.kind === "unknown") unknown++;
    if (hasBattery) { batteries++; if (!warned) missed++; } else { clean++; if (warned) alarms++; }
  });
  return `missed batteries ${pct(missed, batteries)}, false alarms ${pct(alarms, clean)}, questions per item ${(questions / data.test.y.length).toFixed(2)}, shown the bin guide ${unknown}`;
}
console.log(`\nSimulated answers on test photos (checks the logic, not real accuracy):`);
for (const flip of [0, 0.1]) {
  console.log(`  ${flip ? "10% wrong answers" : "careful users"}: ${simulate(flip)}`);
}
