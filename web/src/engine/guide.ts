/** Local rules: bins for each photo type, and finding an item from whatever the user types. */

export type StreamId = "wet" | "dry" | "sanitary" | "special" | "ewaste" | "building";

export interface LocalRules {
  place: string;
  source: string;
  last_checked: string;
  streams: Record<StreamId, { name: string; colour: string; bin: string; about: string; ask: string; examples: string[] }>;
  classes: Record<string, { stream: StreamId; steps: string[] }>;
  batteryAdvice: string[];
  noCollector: string[];
  danger: string;
}

export interface Item { name: string; also: string[]; battery?: boolean; check?: string; stream?: StreamId; tip?: string; material?: boolean }

export const LABEL: Record<string, string> = {
  battery: "Battery", cardboard: "Cardboard", computer_mouse: "Computer mouse", food_waste: "Food waste",
  glass: "Glass", headphones: "Headphones", metal: "Metal", paper: "Paper", plastic: "Plastic",
  remote_control: "Remote control", toothbrush: "Toothbrush", toy: "Toy", trash: "Mixed waste",
};

/** Number of letters to add, remove or change to turn a into b. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const last = row;
    row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return row[b.length]!;
}

/** Items whose name or other names contain every word typed, best matches first. If there are none, small spelling mistakes are allowed. */
export function searchItems(items: Item[], query: string): Item[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (it: Item) => {
    const names = [it.name, ...it.also].map((x) => x.toLowerCase());
    if (!words.every((w) => names.some((n) => n.includes(w)))) return -1;
    return names.some((n) => n === query.toLowerCase().trim()) ? 2 : names[0]!.startsWith(words[0]!) ? 1 : 0;
  };
  const exact = items.map((it) => [it, score(it)] as const).filter(([, s]) => s >= 0)
    .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).map(([it]) => it);
  if (exact.length) return exact;
  const mistakes = (it: Item) => {
    const known = [it.name, ...it.also].join(" ").toLowerCase().split(/[^a-z0-9]+/);
    let total = 0;
    for (const w of words) {
      const d = Math.min(...known.map((k) => editDistance(w, k)));
      if (d > (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0)) return Infinity;
      total += d;
    }
    return total;
  };
  return items.map((it) => [it, mistakes(it)] as const).filter(([, d]) => d < Infinity)
    .sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name)).map(([it]) => it);
}

// "bottles" and "bottle" must be the same word
const single = (w: string) => w.length > 3 ? w.replace(/(ss|sh|ch|x)es$/, "$1").replace(/ies$/, "y").replace(/([^su])s$/, "$1") : w;
const split = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean).map(single);
const names = new Map<string, string[]>(); // the item names never change, so split each one only once
const wordsOf = (name: string) => names.get(name) ?? names.set(name, split(name)).get(name)!;
const HOLDS = new Set(["bottle", "container", "jar", "can", "tin", "tube", "packet", "bag", "bucket", "drum", "pouch", "sachet"]);
const HAS_BATTERY = new Set(["battery", "rechargeable", "wireless", "bluetooth", "cordless"]);
const POWERED = new Set(["electric", "electrical", "electronic", "digital", "solar", "led", "motorised", "motorized", "motor", "heated", "musical", "smart"]);

/**
 * Work out which item the user means, from any text: "old coke bottles" gives [Plastic bottle].
 * The longest known name wins, then the one nearest the end, because in English the last word says
 * what the thing is ("bottle cap", "chips packet"). Several items come back only when they are equally good.
 * `battery`: the words themselves say it has one. `spelling`: a word was corrected, so let the user confirm.
 * shortcut: it knows the names in items.json, not every word; unknown words go to the battery question and the bin guide
 */
export function recognise(items: Item[], text: string): { items: Item[]; battery: boolean; spelling: boolean } {
  const plain = text.toLowerCase().replace(/\b(no|non|without|w\/o)[ -]+(a |any )?batter(y|ies)\b/g, " ");
  const known = new Set(items.flatMap((it) => [it.name, ...it.also].flatMap(wordsOf)));
  let spelling = false;
  const query = split(plain).map((w) => {
    if (known.has(w) || w.length < 5 || w === "dirty" || POWERED.has(w) || HAS_BATTERY.has(w)) return w; // "dirty" is not "dirt" misspelled
    const limit = w.length >= 9 ? 2 : 1;
    let best = w, fewest = limit + 1;
    for (const k of known) if (k.length >= 4) { const d = editDistance(w, k); if (d < fewest) { best = k; fewest = d; } }
    if (best !== w) spelling = true;
    return best;
  });
  // in "packet of chips" the thing is the packet, so look before "of" first
  const cut = query.findIndex((w) => ["of", "with", "for", "from", "in"].includes(w));
  const parts = cut > 0 ? [query.slice(0, cut), query] : [query];
  if (cut > 0 && query[cut] === "in") parts.pop(); // "dog poo in a plastic bag" is not a plastic bag
  const match = (words: string[], material: boolean) => {
    let best: [number, number] = [0, -1], found: Item[] = [];
    for (const it of items) {
      if (!!it.material !== material) continue;
      for (const name of [it.name, ...it.also]) {
        const need = wordsOf(name);
        if (!need.every((w) => words.includes(w))) continue;
        const end = Math.max(...need.map((w) => words.lastIndexOf(w)));
        const better = need.length - best[0] || end - best[1];
        if (better > 0) { best = [need.length, end]; found = [it]; }
        else if (better === 0 && !found.includes(it)) found.push(it);
      }
    }
    return found;
  };
  let found: Item[] = [];
  for (const material of [false, true]) for (const part of parts) if (!found.length) found = match(part, material);
  // something dangerous anywhere in the text matters more than its packaging: "bottle of paint"
  const inside = cut > 0 ? match(query.slice(cut + 1), false).filter((it) => it.stream === "special" || it.battery) : [];
  if (inside.length) found = inside;
  const whole = found.some((it) => [it.name, ...it.also].some((n) => query.every((w) => wordsOf(n).includes(w)))); // "sanitizer bottle" is a known name
  if (!whole && found.some((it) => it.stream === "dry")) { // the same without "of": "acid bottle"
    const danger = match(query.filter((w) => !HOLDS.has(w)), false).filter((it) => it.stream === "special");
    if (danger.length && query.some((w) => HOLDS.has(w))) found = danger;
  }
  // "electric pan" and "toy drum" are not a pan and a drum, unless that full name is known ("electric bill")
  const power = query.find((w) => w === "toy" || POWERED.has(w));
  const named = (it: Item) => [it.name, ...it.also].some((n) => wordsOf(n).includes(power!) && wordsOf(n).every((w) => query.includes(w)));
  if (power && found.every((it) => (it.stream === "dry" || it.stream === "wet") && !named(it))) found = match([power === "toy" ? "toy" : "electric"], false);
  // "battery operated clock" is a clock with a battery, not a loose battery
  if (query.includes("battery") && query.length > 1) {
    const rest = query.filter((w) => w !== "battery"), other = match(rest, false);
    if (other.length && match(query, false).some((it) => !other.includes(it) && it.also.includes("battery"))) found = other;
  }
  const battery = query.some((w) => HAS_BATTERY.has(w)) && !found.some((it) => it.battery || it.also.some((n) => wordsOf(n).every((w) => query.includes(w)) && wordsOf(n).some((w) => HAS_BATTERY.has(w))));
  return { items: found, battery, spelling };
}
