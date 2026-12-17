import { useEffect, useRef, useState } from "react";
import { classify, loadModel } from "./engine/photoAI";
import { answer, answerBatteryCheck, next, start, type Answer, type Rules, type Session } from "./engine/sparkCheck";
import { LABEL, recognise, searchItems, type Item, type LocalRules, type StreamId } from "./engine/guide";
import { Courtyard, FourBins, ItemArt } from "./homeArt";
import * as I from "./icons";

const BASE = import.meta.env.BASE_URL;
interface Data { spark: Rules; local: LocalRules; items: Item[] }

type Outcome =
  | { kind: "battery"; why: string; pBattery?: number; checked?: boolean }
  | { kind: "bin"; stream: StreamId; label: string; steps: string[]; pBattery?: number; checked?: boolean };

type Photo = { preview?: string; guesses?: [string, number][] };
type Screen =
  | { name: "home" }
  | { name: "working"; preview?: string }
  | ({ name: "check"; session: Session } & Photo)
  | { name: "search"; query: string; choose?: boolean }
  | { name: "guide"; unknown: boolean }
  | ({ name: "result"; outcome: Outcome } & Photo)
  | { name: "about" }
  | { name: "error"; message: string };

const pct = (p: number) => `${Math.round(p * 100)}%`;

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: "home" });
  const [loadError, setLoadError] = useState("");
  const view = useRef<HTMLDivElement>(null);
  const visit = useRef(0); // goes up on every move, so a slow photo cannot open its result after the user has left

  // each screen is one step in the browser history, so the phone's Back button also undoes an answer
  function go(s: Screen, replace = false) {
    visit.current++;
    history[replace ? "replaceState" : "pushState"](s, "");
    setScreen(s);
  }
  useEffect(() => {
    history.replaceState({ name: "home" }, "");
    const onBack = (e: PopStateEvent) => {
      visit.current++;
      setScreen(!e.state || e.state.name === "working" ? { name: "home" } : e.state);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  useEffect(() => {
    Promise.all(["rules/spark.json", "rules/india.json", "rules/items.json"].map((f) => fetch(BASE + f).then((r) => r.json())))
      .then(([spark, local, items]) => setData({ spark, local, items: items.items }))
      .catch(() => setLoadError("Could not load SortSure's rules. Check your connection and reload."));
    loadModel().catch(() => undefined); // start the 8 MB download early; errors are shown on use
  }, []);
  const step = screen.name === "search" ? "search" : screen; // typing in the search box is not a new step
  useEffect(() => {
    window.scrollTo(0, 0);
    if (step !== "search") view.current?.focus({ preventScroll: true }); // screen readers start at the new question
  }, [step]);

  const home = () => { if (screen.name !== "home") go({ name: "home" }); };
  const shell = (children: React.ReactNode) => (
    <Shell onHome={home} onAbout={() => { if (screen.name !== "about") go({ name: "about" }); }}
      onBack={screen.name === "home" ? undefined : () => history.back()}
      backText={(screen.name === "result" && screen.outcome.checked) || (screen.name === "check" && screen.session.asked.length > 0) ? "Back or change answer" : "Back"} local={data?.local}>{children}</Shell>
  );
  if (loadError) return shell(<Notice kind="error" text={loadError} />);
  if (!data) return shell(<Spinner text="Loading…" />);

  async function onPhoto(file: File) {
    let shown: string | undefined;
    try { shown = URL.createObjectURL(file); } catch { shown = undefined; }
    go({ name: "working" });
    const thisVisit = visit.current;
    setScreen({ name: "working", preview: shown }); // the photo itself stays out of the history
    try {
      const { probs, classes, preview } = await classify(file);
      const guesses = classes.map((c, i) => [c, probs[i]!] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (guesses[0]![1] < data!.spark.thresholds.known) guesses.length = 0; // not sure enough: name nothing
      if (visit.current === thisVisit) go({ name: "check", session: start(probs, classes, data!.spark), preview, guesses }, true);
    } catch (e) {
      console.error(e);
      if (visit.current === thisVisit) go({ name: "error", message: (e as Error).name === "InvalidStateError" // the browser could not read the file as a picture
        ? "This file does not open as a photo. Try a JPG or PNG photo, or type the item's name instead."
        : "Could not check that photo. Check your connection and try again, or type the item's name instead." }, true);
    } finally {
      if (shown) URL.revokeObjectURL(shown);
    }
  }

  const classes = Object.keys(data.spark.batteryChance);
  function startItem(item: Item) {
    if (item.battery) return go({ name: "result", outcome: { kind: "battery", why: /battery/i.test(item.name) ? "This is a battery." : `${item.name}: this usually has a battery inside.` } });
    if (item.check) return go({ name: "check", session: start(classes.map((c) => (c === item.check ? 1 : 0)), classes, data!.spark) });
    go({ name: "result", outcome: { kind: "bin", stream: item.stream!, label: item.name, steps: item.tip ? [item.tip] : [] } });
  }
  // every type equally likely = not recognised: one battery question, then the bin guide
  const startUnknown = () => go({ name: "check", session: start(classes.map(() => 1), classes, data!.spark) });
  function onText(text: string) {
    const found = recognise(data!.items, text);
    const [first] = found.items;
    if (found.battery) return go({ name: "result", outcome: { kind: "battery", why: `The words "${text.trim()}" say that it has one.` } });
    if (!first) return startUnknown();
    const sameBin = found.items.every((i) => i.stream && i.stream === first.stream);
    if (found.spelling || (found.items.length > 1 && !sameBin)) return go({ name: "search", query: text, choose: true }, true);
    startItem(first);
  }

  return shell(
    <div className="screen" key={screen.name} ref={view} tabIndex={-1}>
      {screen.name === "home" && <Home onPhoto={onPhoto} onSearch={() => go({ name: "search", query: "" })} onGuide={() => go({ name: "guide", unknown: false })} quick={<Quick items={data.items} onPick={startItem} />} />}
      {screen.name === "working" && <><Scanning preview={screen.preview} /><button className="btn ghost" onClick={() => go({ name: "search", query: "" })}><I.Search />Type the item's name instead</button></>}
      {screen.name === "error" && <><Notice kind="error" text={screen.message} /><button className="btn primary" onClick={home}>Start again</button><button className="btn" onClick={() => go({ name: "search", query: "" })}><I.Search />Type the item's name</button></>}
      {screen.name === "about" && <About local={data.local} onStart={home} />}
      {screen.name === "check" && <Check data={data} screen={screen} go={go} />}
      {screen.name === "search" && (
        <SearchPage items={data.items} query={screen.query} setQuery={(q) => go({ name: "search", query: q }, true)}
          choose={!!screen.choose} onPick={startItem} onText={onText} onUnknown={startUnknown} />
      )}
      {screen.name === "guide" && <Guide local={data.local} unknown={screen.unknown} onSearch={() => go({ name: "search", query: "" })} onPick={(stream) =>
        go({ name: "result", outcome: { kind: "bin", stream, label: "The group you chose", steps: [], checked: screen.unknown } })} />}
      {screen.name === "result" && <Result data={data} screen={screen} onBattery={() => go({ name: "result", outcome: { kind: "battery", why: "You said it lights up, makes a sound, moves, heats up or charges." } })}
        onAgain={home} onSearch={() => go({ name: "search", query: "" })} />}
    </div>,
  );
}

function Shell(props: { children: React.ReactNode; onHome: () => void; onAbout: () => void; onBack?: () => void; backText: string; local?: LocalRules }) {
  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={props.onHome} aria-label="SortSure home">
          <span className="brand-mark"><I.Leaf size={18} /></span>SortSure
        </button>
        <button className="link light" onClick={props.onAbout}>How it works</button>
      </header>
      <main>
        {props.onBack && <button className="link back" onClick={props.onBack}><I.Chevron />{props.backText}</button>}
        {props.children}
      </main>
      <footer>
        <I.Lock /> Photos are checked on your device and never uploaded.
        {props.local && <div className="fine">Student project · Rules: {props.local.place}. {props.local.last_checked}.</div>}
      </footer>
    </div>
  );
}

function Spinner({ text, sub }: { text: string; sub?: string }) {
  return (
    <div className="center pad" role="status">
      <div className="spinner" />
      <p className="lead">{text}</p>
      {sub && <p className="muted small">{sub}</p>}
    </div>
  );
}

function Notice({ kind, text }: { kind: "error"; text: string }) {
  return <div className={`notice ${kind}`}><I.Alert size={20} />{text}</div>;
}

const QUICK = ["Plastic bottle", "Pizza box", "Food scraps", "Medicine", "Mobile phone", "Vape or e-cigarette"];
function Quick({ items, onPick }: { items: Item[]; onPick: (i: Item) => void }) {
  const found = QUICK.map((n) => items.find((i) => i.name === n)).filter((i): i is Item => !!i);
  return (
    <div className="quick">
      <h2>Common items</h2>
      <div className="tiles">{found.map((it) => <button key={it.name} className={`tile ${groupOf(it)}`} onClick={() => onPick(it)}><ItemArt name={it.name} /><span>{it.name}</span></button>)}</div>
    </div>
  );
}

function Scanning({ preview }: { preview?: string }) {
  if (!preview) return <Spinner text="Looking at your photo…" sub="The first time, the AI has to download (about 20 MB). On slow internet this can take a minute or more." />;
  return (
    <div className="center pad-sm" role="status">
      <div className="scan"><img src={preview} alt="Your photo" /><div className="scan-line" /></div>
      <p className="lead">Looking at your photo…</p>
      <p className="muted small">The first time, the AI has to download (about 20 MB). On slow internet this can take a minute or more.</p>
    </div>
  );
}

function Home(props: { onPhoto: (f: File) => void; onSearch: () => void; onGuide: () => void; quick: React.ReactNode }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) props.onPhoto(f);
  };
  return (
    <section className="home">
      <div className="hero">
        <div className="hero-text">
          <h1>Which bin does it go in?</h1>
          <p>Take a photo or type its name. SortSure shows you the right bin, and warns you if a battery may be hidden inside.</p>
        </div>
        <Courtyard />
      </div>
      <div className="start">
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} data-testid="camera" />
        <input ref={gallery} type="file" accept="image/*" hidden onChange={pick} data-testid="gallery" />
        <button className="btn primary big" onClick={() => camera.current?.click()}><I.Camera />Take a photo</button>
        <button className="btn" onClick={() => gallery.current?.click()}><I.Image />Choose a photo</button>
        <div className="or">or</div>
        <button className="btn type" onClick={props.onSearch}><I.Search />Type the item, like "coke bottle"</button>
      </div>
      {props.quick}
      <button className="btn learn" onClick={props.onGuide}><span>Learn what goes in each bin</span><FourBins /><I.Chevron className="chev" /></button>
      <div className="card signs">
        <h2>Signs of a hidden battery</h2>
        <ul>
          <li><I.Bulb />Lights up</li>
          <li><I.Sound />Makes a sound</li>
          <li><I.Move />Moves</li>
          <li><I.Heat />Heats up</li>
          <li><I.Plug />Charges</li>
        </ul>
        <p className="muted small">Does it do any of these without being plugged in? Then there is probably a battery inside. Keep it out of the bin.</p>
      </div>
    </section>
  );
}

function Meter({ p }: { p: number }) {
  const level = p >= 0.5 ? "high" : p > 0.05 ? "mid" : "low";
  return (
    <div className="meter" aria-label={`Battery chance ${pct(p)}`}>
      <div className="meter-row"><span>Battery chance</span><b>{pct(p)}</b></div>
      <div className="meter-track"><div className={`meter-fill ${level}`} style={{ width: `${Math.max(3, p * 100)}%` }} /></div>
    </div>
  );
}

function PhotoCard({ preview, guesses, p }: Photo & { p?: number }) {
  if (!preview || !guesses) return p === undefined ? null : <div className="card slim"><Meter p={p} /></div>;
  return (
    <div className="card slim photo-card">
      <img src={preview} alt="Your photo" />
      <div className="guesses">
        {guesses.length ? <div className="muted small">The AI thinks this is</div> : <div>I'm not sure which item this is, so I won't guess.</div>}
        {guesses.filter(([, q]) => q >= 0.05).map(([c, q]) => (
          <div key={c} className="guess-row">
            <span>{LABEL[c] ?? c}</span><span className="muted">{pct(q)}</span>
            <div className="bar"><div style={{ width: `${q * 100}%` }} /></div>
          </div>
        ))}
        {p !== undefined && <Meter p={p} />}
      </div>
    </div>
  );
}

function Check({ data, screen, go }: { data: Data; screen: Extract<Screen, { name: "check" }>; go: (s: Screen, replace?: boolean) => void }) {
  const { session } = screen;
  const step = next(session, data.spark);
  const update = (s: Session) => go({ ...screen, session: s });
  const photo = { preview: screen.preview, guesses: screen.guesses };
  const answered = session.asked.length > 0 || !!session.batteryAnswer;
  useEffect(() => {
    if (step.kind === "warn") {
      const why = step.reason === "battery_check" ? "You said it may be a battery, need batteries or charging, light up, make a sound, move or heat up."
        : step.reason === "still_unsure" ? "SortSure could not rule out a battery."
        : answered ? "Your answer suggests it has a battery." : "This kind of item almost always has a battery.";
      go({ name: "result", outcome: { kind: "battery", why, pBattery: step.pBattery, checked: answered }, ...photo }, true);
    } else if (step.kind === "sort") {
      const rule = data.local.classes[step.topClass]!;
      const sure = step.topProbability >= data.spark.thresholds.known; // below this only the bin is certain, not the material
      go({ name: "result", ...photo, outcome: { kind: "bin", stream: rule.stream, label: sure ? LABEL[step.topClass]! : "Not sure of the exact item, but it belongs here",
        steps: sure ? rule.steps : [], pBattery: step.pBattery, checked: answered } }, true);
    } else if (step.kind === "unknown") go({ name: "guide", unknown: true }, true);
  });
  if (step.kind !== "ask" && step.kind !== "battery_check") return null;
  const unknown = step.kind === "battery_check" && !step.known;
  return (
    <section>
      {unknown ? <>
        <div className="card slim photo-card">
          {screen.preview && <img src={screen.preview} alt="Your photo" />}
          <p>{screen.guesses?.[0]?.[0] === "battery" ? <b>This may be a battery. </b> : <><b>I don't recognise this item,</b> so I won't guess. </>}{screen.preview ? <>Search for its name, or answer a question. <span className="muted small">You can also go back and take a brighter, closer photo.</span></> : "Answer a safety question first."}</p>
        </div>
        {screen.preview && <><button className="btn primary big" onClick={() => go({ name: "search", query: "" })}><I.Search />Search by name</button><div className="or">or</div></>}
      </>
        : <PhotoCard {...photo} p={step.pBattery} />}
      <div className={`card question ${step.kind === "battery_check" ? "final" : ""}`}>
        <div className="eyebrow"><I.Battery size={16} />{unknown ? "Battery check" : "Quick question"}</div>
        <h1>{step.text}</h1>
        <Answers onAnswer={(a) => update(step.kind === "ask" ? answer(session, data.spark, step.question.id, a) : answerBatteryCheck(session, data.spark, a))} />
        {/* an honest "no" to "Is it a wireless mouse?" must not send a misread laptop to the bin */}
        {screen.preview && !unknown && <button className="btn something-else" onClick={() => go({ name: "check", session: start(session.classes.map(() => 1), session.classes, data.spark), preview: screen.preview })}>Wrong guess: it is something else</button>}
      </div>
      {screen.preview && !unknown && <button className="btn ghost" onClick={() => go({ name: "search", query: "" })}><I.Search />Type the item's name instead</button>}
    </section>
  );
}

function Answers({ onAnswer }: { onAnswer: (a: Answer) => void }) {
  return (
    <div className="answers">
      <button className="btn primary" onClick={() => onAnswer("yes")}>Yes</button>
      <button className="btn primary" onClick={() => onAnswer("no")}>No</button>
      <button className="btn" onClick={() => onAnswer("not_sure")}>Not sure</button>
    </div>
  );
}

const NOT_IN_A_BIN: StreamId[] = ["special", "ewaste", "building"];

/** What goes where, with examples, so the user can decide about an item SortSure does not know. */
function Guide({ local, unknown, onSearch, onPick }: { local: LocalRules; unknown: boolean; onSearch: () => void; onPick: (s: StreamId) => void }) {
  return (
    <section>
      <h1 className="page-title">{unknown ? "I don't know this item. Which group is it like?" : "What goes in each bin"}</h1>
      <p className="muted">{unknown ? "No battery, so it is safe to sort. Read the question on each card and tap the best match." : "Tap a group to see what to do."}</p>
      {unknown && <button className="btn" onClick={onSearch}><I.Search />Search by name instead</button>}
      {(["wet", "dry", "sanitary", "special", "ewaste", "building"] as const).map((id) => {
        const st = local.streams[id];
        return (
          <button key={id} className="guide-card" style={{ "--tone": st.colour } as React.CSSProperties} onClick={() => onPick(id)}>
            {NOT_IN_A_BIN.includes(id) ? <span className="guide-icon">{id === "ewaste" ? <I.Plug size={34} /> : <I.Alert size={34} />}</span>
              : <I.BinArt colour={st.colour} label={st.name.split(" ")[0]!} />}
            <span><b>{st.name}</b><em>{st.ask}</em><span className="muted small">{st.examples.join(", ")}</span><span className="small where">{st.bin}</span></span>
          </button>
        );
      })}
      {unknown && <p className="muted small">Still not sure? Keep it apart and ask your waste collector. That is better than the wrong bin.</p>}
    </section>
  );
}

const groupOf = (it: Item) => it.battery ? "red" : it.check ? "amber" : it.stream ?? "dry";
/** Group (also the tag colour), tag text and heading in the item list. */
const GROUPS: [string, string, string][] = [
  ["red", "Battery", "Battery inside"], ["amber", "Check", "May hide a battery"], ["wet", "Wet", "Wet waste"], ["dry", "Dry", "Dry waste"],
  ["ewaste", "E-waste", "E-waste"], ["special", "Special care", "Special care waste"], ["sanitary", "Sanitary", "Sanitary waste"],
  ["building", "Building", "Building waste"],
];

function ItemList({ items, onPick }: { items: Item[]; onPick: (i: Item) => void }) {
  return (
    <ul className="list">
      {items.map((it) => {
        const [tone, tag] = GROUPS.find(([id]) => id === groupOf(it))!;
        return (
          <li key={it.name}>
            <button onClick={() => onPick(it)}>
              <span>{it.name}</span><span className={`tag ${tone}`}>{tag}</span><I.Chevron className="chev" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SearchPage(props: { items: Item[]; query: string; choose: boolean; setQuery: (q: string) => void; onPick: (i: Item) => void; onText: (q: string) => void; onUnknown: () => void }) {
  const typed = props.query.trim();
  const found = [...new Set([...recognise(props.items, typed).items, ...searchItems(props.items, typed)])];
  return (
    <section>
      <h1 className="page-title">{props.choose ? "Which one do you mean?" : "What is the item?"}</h1>
      <form onSubmit={(e) => { e.preventDefault(); if (typed) props.onText(typed); }}>
        <label className="search-box">
          <I.Search />
          <input autoFocus placeholder="For example: coke bottle, torch, old shoes" value={props.query} maxLength={100} enterKeyHint="go"
            onChange={(e) => props.setQuery(e.target.value)} aria-label="Item name" />
        </label>
        {typed && !props.choose && <button className="btn primary">Show me the bin</button>}
      </form>
      {found.length > 0 && <ItemList items={found.slice(0, 8)} onPick={props.onPick} />}
      {typed && <button className="btn ghost" onClick={props.onUnknown}><I.Help />None of these</button>}
      {!typed && <>
        <h2 className="browse">Or browse all {props.items.length} items</h2>
        {GROUPS.map(([id, , heading]) => {
          const group = props.items.filter((it) => groupOf(it) === id).sort((a, b) => a.name.localeCompare(b.name));
          return (
            <details key={id} className="group">
              <summary><span className={`tag ${id}`}>{group.length}</span>{heading}<I.Chevron className="chev" /></summary>
              <ItemList items={group} onPick={props.onPick} />
            </details>
          );
        })}
      </>}
    </section>
  );
}

function Result({ data, screen, onBattery, onAgain, onSearch }: { data: Data; screen: Extract<Screen, { name: "result" }>; onBattery: () => void; onAgain: () => void; onSearch: () => void }) {
  const o = screen.outcome;
  const { local } = data;
  return (
    <section>
      {o.kind === "battery" && (
        <div className="result warn">
          <I.BinArt colour="#64748b" label="Bin" crossed />
          <h1>Don't put it in the bin.</h1>
          <p><b>It may contain a battery.</b> {o.why}</p>
          <ul className="ticks">{local.batteryAdvice.map((s) => <li key={s}><I.Check size={18} />{s}</li>)}</ul>
          <a className="btn" href="https://www.google.com/maps/search/e-waste+collection+point" target="_blank" rel="noopener noreferrer"><I.Pin />Find an e-waste drop-off point</a>
          <NoCollector local={local} />
          <p className="danger"><I.Alert size={18} />{local.danger}</p>
        </div>
      )}
      {o.kind === "bin" && (() => {
        const st = local.streams[o.stream];
        return (
          <div className="result bin" style={{ "--tone": st.colour } as React.CSSProperties}>
            <I.BinArt colour={st.colour} label={st.name.split(" ")[0]!} crossed={NOT_IN_A_BIN.includes(o.stream)} />
            <div className="muted small">{o.label}</div>
            <h1>{st.name}</h1>
            <p className="bin-name">{st.bin}</p>
            <p className="muted">{st.about}</p>
            {o.steps.length > 0 && <ul className="ticks">{o.steps.map((s) => <li key={s}><I.Check size={18} />{s}</li>)}</ul>}
            {o.stream === "ewaste" && <NoCollector local={local} />}
            {(o.stream === "dry" || o.stream === "ewaste") && !o.checked && (
              <div className="hint"><I.Battery size={20} /><span>Does it light up, make a sound, move or charge?</span><button className="link" onClick={onBattery}>Yes, it does</button></div>
            )}
          </div>
        );
      })()}
      <PhotoCard preview={screen.preview} guesses={screen.guesses} p={o.pBattery} />
      <button className="btn primary big" onClick={onAgain}>Check another item</button>
      {screen.guesses && <button className="btn ghost" onClick={onSearch}><I.Search />Wrong item? Type its name</button>}
    </section>
  );
}

function NoCollector({ local }: { local: LocalRules }) {
  return (
    <details className="group no-collector">
      <summary>No e-waste collector near you?<I.Chevron className="chev" /></summary>
      <ul className="ticks">{local.noCollector.map((s) => <li key={s}><I.Check size={18} />{s}</li>)}</ul>
    </details>
  );
}

function About({ local, onStart }: { local: LocalRules; onStart: () => void }) {
  const steps: [React.ReactNode, string, string][] = [
    [<I.Camera />, "Photo or name", "An AI on your phone looks at the photo, which is never uploaded. Or type the name: 'coke bottle' works too."],
    [<I.Bin />, "Clear item? Straight to the bin", "Cardboard, food, plastic bottles and other plain waste get an answer with no questions."],
    [<I.Battery />, "May hide a battery? A quick question", "For items like toys and mice, SortSure asks one question, or two if you are not sure. 'Not sure' always counts as a possible battery."],
    [<I.Help />, "Unknown item? No guessing", "SortSure checks only for a battery, then shows what goes in each bin, with examples, so you can choose."],
  ];
  return (
    <section>
      <h1 className="page-title">How SortSure works</h1>
      <ol className="how">
        {steps.map(([icon, title, text]) => <li key={title}><span className="how-icon">{icon}</span><div><b>{title}</b><p className="muted">{text}</p></div></li>)}
      </ol>
      <div className="card slim">
        <p className="small"><b>Why it matters.</b> A battery crushed in a garbage truck can catch fire. In the UK, more than 2,800 battery fires were
          reported in 2025 (<a href="https://recycleyourelectricals.org.uk/campaign/stop-battery-fires-campaign/" target="_blank" rel="noopener noreferrer">Recycle Your Electricals</a>).</p>
        <p className="small">After your first visit, SortSure also works without internet.</p>
        <p className="small">SortSure is a student project and can be wrong. When in doubt, keep the item out of the bin.</p>
        <p className="small muted">Rules: {local.place}. {local.last_checked}. Sources: {local.source}.</p>
      </div>
      <button className="btn primary" onClick={onStart}><I.Camera />Check an item</button>
    </section>
  );
}
