"use strict";

/* ---------------------------------------------------------------
   Cycling shoes. The rider owns a vented summer pair and closed winter
   boots (asked 1 January 2027), and chose: boots alone in the dry cold,
   overshoes over them only in the rain or below the boots' own range.
   On summer shoes the overshoes and toe covers work as before. The boots
   are a Lake MX146-X Wide, rated to −4°C by Lake's distributor and a
   retailer (checked 1 January 2027); the summer pair a Northwave Hammer
   Plus, which has no maker's rating.
----------------------------------------------------------------*/

const {test, describe, before} = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

globalThis.localStorage = {getItem: () => null, setItem(){}, removeItem(){}};
before(() => {
  ["weather.js", "gpx.js", "gear.js", "insulation.js", "model.js", "calibrate.js"].forEach(f =>
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), {filename: f}));
});

const ride = (air, o) => {
  const x = Object.assign({wind: 10, gust: 18, precip: 0, prob: 5, pace: "steady", rider: "hot"}, o || {});
  const w = {tStart: air, tEnd: air, tMin: air, tMax: air, wind: x.wind, gust: x.gust, dir: 240, precipTotal: x.precip,
             precipPeak: x.precip / 2, prob: x.prob, cloud: 80, dark: 0, wetHours: x.precip ? 2 : 0, hoursCount: 2, rh: 80, dew: air - 3};
  const opts = {dist: 50, hours: 2, speed: 25, pace: x.pace, terrain: "flat", rider: x.rider, type: "road"};
  const f = rideFeel(w, opts);
  return {f, out: pickOutfit(f, w, opts, x.gear || GEAR_SEED.map(normaliseItem))};
};
const inSlot = (out, slot) => out.wear.filter(i => i.slot === slot).map(i => i.name);
const SUMMER = "Northwave Hammer Plus", BOOTS = "Lake MX146-X Wide";

describe("shoes in the gear list", () => {
  test("Shoes is a slot, between socks and overshoes", () => {
    assert.ok(SLOT_LABEL.shoes, "a shoes slot");
    assert.ok(ZONE_ORDER.indexOf("socks") < ZONE_ORDER.indexOf("shoes") && ZONE_ORDER.indexOf("shoes") < ZONE_ORDER.indexOf("feet"));
    assert.equal(normaliseItem({model: "x", slot: "shoes"}).slot, "shoes", "normalise keeps the slot, or sync drops it");
  });

  test("the seed has the summer pair and the winter boots, with no gap between them", () => {
    const shoes = GEAR_SEED.map(normaliseItem).filter(i => i.slot === "shoes");
    const s = shoes.find(i => i.name === SUMMER), b = shoes.find(i => i.name === BOOTS);
    assert.ok(s && b, shoes.map(i => i.name).join(", "));
    assert.ok(b.tmax >= s.tmin, `boots up to ${b.tmax}, summer from ${s.tmin}`);
  });

  test("an existing install gets both pairs through a seed change, once", () => {
    const stored = GEAR_SEED.map(normaliseItem).filter(i => i.slot !== "shoes");
    const {list, done} = upgradeGear(stored, 1);
    assert.deepEqual(list.filter(i => i.slot === "shoes").map(i => i.name).sort(), [SUMMER, BOOTS].sort());
    assert.equal(done.length, 1);
    const again = upgradeGear(list, 1);
    assert.equal(again.list.filter(i => i.slot === "shoes").length, 2, "no duplicates");
  });

  test("shoes are read on the feet's number and judged by the feet's verdict", () => {
    const boots = GEAR_SEED.map(normaliseItem).find(i => i.name === BOOTS);
    assert.equal(plannedFeel({feel: 10, extFeel: 4, handsFeel: 3, feetFeel: 1}, boots), 1);
  });
});

describe("boots added through the gear lookup", () => {
  test("a winter boot comes back windproof, so it is treated as a boot", () => {
    const g = inferGarment({name: "Northwave Celsius R GTX winter boots", slot: "shoes"});
    assert.ok(g.wind >= 0.6, `wind ${g.wind}`);
    const summer = inferGarment({name: "Shimano RC7", slot: "shoes"});
    assert.ok(summer.wind < 0.6, `summer shoe wind ${summer.wind}`);
    assert.ok(g.tmin < summer.tmin, `boot from ${g.tmin}, summer shoe from ${summer.tmin}`);
  });
});

describe("which pair, and what goes over it", () => {
  test("summer shoes when it is mild, boots when it is cold", () => {
    assert.deepEqual(inSlot(ride(18).out, "shoes"), [SUMMER]);
    for (const air of [-2, 0, 3]) assert.deepEqual(inSlot(ride(air).out, "shoes"), [BOOTS], `${air}°`);
  });

  test("boots in the dry cold: no overshoes, no toe covers", () => {
    for (const air of [0, 3, 5]){
      const {f, out} = ride(air);
      assert.ok(out.wear.some(i => i.name === BOOTS), `${air}°: boots`);
      assert.ok(f.feetFeel >= -4, `${air}°: feet ${f.feetFeel} inside the boots' range`);
      assert.deepEqual(inSlot(out, "feet"), [], `${air}° (feet ${f.feetFeel}): nothing over the boots`);
    }
  });

  test("boots in the rain: overshoes over them", () => {
    const {out} = ride(3, {precip: 3, prob: 100});
    assert.ok(out.wear.some(i => i.name === BOOTS));
    assert.deepEqual(inSlot(out, "feet"), ["Overshoes"]);
  });

  test("over the boots in the rain it is always the overshoes, never toe covers", () => {
    const wrong = [];
    for (const air of [0, 2, 4, 6, 8, 10, 12]) for (const pace of ["easy", "hard"]) for (const rider of ["hot", "normal", "cold"]){
      const {f, out} = ride(air, {precip: 3, prob: 100, pace, rider});
      if (!out.wear.some(i => i.name === BOOTS)) continue;
      const over = inSlot(out, "feet");
      if (over.join() !== "Overshoes") wrong.push(`${air}° ${pace} ${rider} (feet ${f.feetFeel}): ${over.join(", ") || "nothing"}`);
    }
    assert.deepEqual(wrong, []);
  });

  test("below the boots' range: overshoes over them, and no 'past its limit' for the shoes", () => {
    const {f, out} = ride(-8);
    assert.ok(f.feetFeel < -4, `feet ${f.feetFeel}`);
    assert.ok(out.wear.some(i => i.name === BOOTS));
    assert.deepEqual(inSlot(out, "feet"), ["Overshoes"]);
    assert.ok(!out.notes.some(n => /for shoes/i.test(n)), out.notes.join(" | "));
  });

  test("summer shoes keep their toe covers and overshoes, as before", () => {
    const gear = GEAR_SEED.map(normaliseItem).filter(i => i.name !== BOOTS);
    assert.deepEqual(inSlot(ride(3, {gear}).out, "feet"), ["Overshoes"]);
    const {f, out} = ride(12, {gear});
    if (f.feetFeel >= 8 && f.feetFeel <= 13) assert.deepEqual(inSlot(out, "feet"), ["Toe covers"]);
  });

  test("a gear list without shoes still advises as before", () => {
    const gear = GEAR_SEED.map(normaliseItem).filter(i => i.slot !== "shoes");
    const {out} = ride(0, {gear});
    assert.deepEqual(inSlot(out, "shoes"), []);
    assert.deepEqual(inSlot(out, "feet"), ["Overshoes"]);
  });
});
