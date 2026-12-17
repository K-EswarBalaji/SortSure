import { describe, expect, it } from "vitest";
import india from "../../public/rules/india.json";
import guide from "../../public/rules/items.json";
import { recognise, searchItems, type Item } from "./guide";

const items = guide.items as Item[];
const streamOf = (name: string) => recognise(items, name).items[0]?.stream;
const namesOf = (text: string) => recognise(items, text).items.map((i) => i.name);

describe("bin rules", () => {
  it("every stream used by a photo type or item exists", () => {
    const used = [...Object.values(india.classes).map((c) => c.stream), ...items.flatMap((i) => i.stream ?? [])];
    for (const s of used) expect(Object.keys(india.streams)).toContain(s);
  });
  it("every item gives exactly one kind of advice", () => {
    for (const i of items) expect([i.battery, i.check, i.stream].filter(Boolean), i.name).toHaveLength(1);
  });
  it("matches the national guide (CPHEEO, September 2026)", () => {
    const official = { newspaper: "dry", "tetra pak": "dry", footwear: "dry", thermocol: "dry", eggshells: "wet", "chicken bones": "wet",
      diaper: "sanitary", "cfl": "special", "led bulb": "special", aerosol: "special", "shaving blade": "special", "broken glass": "special",
      "usb cable": "ewaste",
      umbrella: "dry", "broken bricks": "building", tiles: "building", "paper cup": "dry", "shampoo bottle": "dry", "stale bread": "wet", coconut: "wet", syringe: "special", condom: "sanitary",
      router: "ewaste", television: "ewaste", cartridge: "ewaste" };
    for (const [name, stream] of Object.entries(official)) expect(streamOf(name), name).toBe(stream);
  });
  it("forgives small spelling mistakes, but does not guess wildly", () => {
    const names = (q: string) => searchItems(items, q).map((i) => i.name);
    expect(names("toothbrsh")).toContain("Toothbrush");
    expect(names("umbrela")[0]).toBe("Umbrella");
    expect(names("powr bank")[0]).toBe("Power bank");
    expect(names("vap")[0]).toBe("Vape or e-cigarette");
    expect(recognise(items, "batteries").items[0]?.battery).toBe(true);
    expect(names("elephant")).toEqual([]);
  });
});

describe("understanding typed text", () => {
  it("finds the item in everyday text", () => {
    const expected = { "coke bottle": "Plastic bottle", "used Coke bottles": "Plastic bottle", "empty bisleri water bottle 1 litre": "Plastic bottle",
      "coke can": "Drink can", "bottle cap": "Plastic bottle", "i want to throw a pizza box": "Pizza box", "banana peel": "Fruit or vegetable peels",
      "steel glass": "Steel utensil", "mom's old phone": "Mobile phone", "electric kettle": "Electric fan or small appliance", "beer bottle": "Glass bottle or jar" };
    for (const [text, name] of Object.entries(expected)) expect(namesOf(text), text).toEqual([name]);
  });
  it("looks at the thing, not at what it is in", () => {
    expect(namesOf("dog poo in plastic bag")).toEqual(["Pet waste or cat litter"]);
    expect(namesOf("pizza box in the kitchen")).toEqual(["Pizza box"]);
  });
  it("puts danger before packaging", () => {
    for (const text of ["bottle of paint", "chemical container", "box of medicine", "acid bottle", "empty phenyl bottle"]) expect(streamOf(text), text).toBe("special");
    const r = recognise(items, "box of batteries");
    expect(r.battery || r.items[0]?.battery).toBe(true);
  });
  it("notices words that mean a battery, and 'without battery'", () => {
    for (const text of ["toy with battery", "wireless mouse", "battery operated clock", "rechargeable fan"]) {
      const r = recognise(items, text);
      expect(r.battery || r.items.some((i) => i.battery), text).toBe(true);
    }
    expect(recognise(items, "toy without battery")).toMatchObject({ battery: false });
    expect(recognise(items, "battery charger")).toMatchObject({ battery: false });
  });
  it("asks the user to confirm a corrected spelling, and does not invent an answer", () => {
    expect(recognise(items, "plastik botle")).toMatchObject({ spelling: true });
    expect(recognise(items, "plastic bottle").spelling).toBe(false);
    for (const text of ["asdfgh", "elephant", "", "   ", "!!!"]) expect(recognise(items, text).items, text).toEqual([]);
  });
  it("returns every item when the word is unclear", () => {
    expect(namesOf("tablet").sort()).toEqual(["Laptop or tablet", "Medicine"]);
    expect(namesOf("earbuds").sort()).toEqual(["Earbuds", "Used tissue or mask"]); // electronic, or cotton
  });
  it("sends everyday items to the right bin", () => {
    const expected = {
      wet: "potatoes, lady finger, aloo, ginger, pumpkin, popcorn, dal, atta, chawal, chai patti, houseplant, banana leaf, prawn shell, nariyal, used cooking oil, peanut shells",
      dry: "chopsticks, jhadu, frying pan, adhesive tape, phone cover, mouse pad, brake pad, cable ties, guitar, cricket bat, playing cards, wardrobe, cycle tyre, matchbox, tiffin, coffee jar, chewing gum, cigarette butts, skateboard, necklace, baby bottle, winter gloves, electric bill, house dust",
      sanitary: "nappies, cotton pads, menstrual pad, hair, nail clippings, cat litter, n95 mask",
      special: "dettol, hand sanitizer, floor cleaner, face powder, axe, kitchen knives, gas lighter, paint bucket, pesticide drum, bullets, asbestos sheet, dead rat, covid test kit, smart bulb",
      ewaste: "food processor, water purifier, geyser, table lamp, electric guitar, electric pan, digital photo frame, treadmill, tape recorder, cctv camera, old car",
      building: "bathtub, wooden door, wall tiles, window frame, stones",
    };
    for (const [stream, names] of Object.entries(expected)) for (const n of names.split(", ")) expect(streamOf(n), n).toBe(stream);
  });
  it("never sends a powered item or a toy to the wet or dry bin (official e-waste list, 2022)", () => {
    const powered = ["personal computer", "laptop computers", "notebook computers", "printers", "copying equipment", "electronic typewriter", "facsimile machine", "telephones", "pay telephones", "cordless telephones", "cellular telephones", "answering system",
      "phablet", "scanners", "routers", "gps", "ups", "inverter", "modems", "television sets", "refrigerator", "washing machine", "air conditioners", "electronic photo frame", "electronic display panel", "monitors", "radio sets", "set top boxes", "video cameras",
      "video recorders", "audio amplifiers", "solar panels", "digital camera", "freezers", "clothes dryers", "dish washing machines", "electric cookers", "electric stoves", "electric hot plates", "microwaves", "electric radiators", "electric fans", "vacuum cleaners",
      "carpet sweepers", "sewing machines", "iron", "grinders", "coffee machines", "smoke detector", "thermostats", "air purifier", "hair dryer", "electric shaver", "electric kettle", "drills", "electric saw", "welding tool", "soldering iron", "lawn mower",
      "electric trains", "car racing set with battery", "hand held video games consoles", "video games", "electric chair", "led mirror", "solar hat", "toy drum", "toy guitar", "digital scale", "pen drive", "musical card", "heated blanket", "recliner with motor"];
    for (const text of powered) {
      const r = recognise(items, text);
      expect(r.battery || (r.items.length > 0 && r.items.every((i) => i.battery || i.check || i.stream === "ewaste" || i.stream === "special" || i.material)), `${text}: ${r.items.map((i) => i.name)}`).toBe(true);
    }
  });
  it("recognises every item by its own name", () => {
    for (const i of items.filter((x) => !x.material)) expect(namesOf(i.name), i.name).toContain(i.name);
  });
});
