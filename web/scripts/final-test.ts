/**
 * Replay the final test photos through the CURRENT rules, to look for new mistakes.   npx tsx scripts/final-test.ts
 * This is NOT a score: the rules were changed after these photos had been seen. The real result is
 * data/final_test/results.json, and the code that made it is in data/final_test/code_used.
 */
import { readFileSync } from "node:fs";
import { answer, answerBatteryCheck, next, start, type Answer, type Rules } from "../src/engine/sparkCheck";

const D = new URL("../../data/final_test/", import.meta.url);
const rules = JSON.parse(readFileSync(new URL("../public/rules/spark.json", import.meta.url), "utf8")) as Rules;
const { classes, p: probs } = JSON.parse(readFileSync(new URL("probs.json", D), "utf8")) as { classes: string[]; p: Record<string, number[]> };
const [head, ...lines] = readFileSync(new URL("labels.csv", D), "utf8").trim().split(/\r?\n/).map((l) => l.split(","));
const rows = lines.map((l) => Object.fromEntries(head!.map((h, i) => [h, l[i]!])) as Record<string, string>);

const out = rows.map((r) => {
  let s = start(probs[r.file!]!, classes, rules), step = next(s, rules), questions = 0;
  while (step.kind === "ask" || step.kind === "battery_check") {
    questions++;
    if (step.kind === "ask") s = answer(s, rules, step.question.id, r[step.question.id] as Answer);
    else s = answerBatteryCheck(s, rules, r.has_battery === "yes" ? "yes" : (r.final_check as Answer)); // the question now names batteries and things that need them
    step = next(s, rules);
  }
  return { r, step, questions };
});
for (const [name, set] of [["known", out.filter((o) => o.r.type !== "unknown")], ["unknown", out.filter((o) => o.r.type === "unknown")]] as const) {
  const bat = set.filter((o) => o.r.has_battery === "yes"), clean = set.filter((o) => o.r.has_battery === "no");
  console.log(`${name}: no warning for ${bat.filter((o) => o.step.kind !== "warn").length}/${bat.length} battery items; false alarms ${clean.filter((o) => o.step.kind === "warn").length}/${clean.length}; ` +
    `${(set.reduce((a, o) => a + o.questions, 0) / set.length).toFixed(2)} questions; no question at all for ${clean.filter((o) => !o.questions).length}/${clean.length} items without a battery; bin guide ${set.filter((o) => o.step.kind === "unknown").length}`);
  for (const o of bat) if (o.step.kind !== "warn") console.log("  no warning:", o.r.file, JSON.stringify(o.step));
}
