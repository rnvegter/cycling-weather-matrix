"use strict";

/* ---------------------------------------------------------------
   Upper-body layers, by the rider's own rule: at most two, the base layer
   counting as one, and a third only when it is a rain jacket. And a base
   layer is judged with what goes over it: a thin merino under a winter
   jacket rated to -2°C is not "past its limit" at 0°C.

   Run against the shipped gear, which is the rider's own list (checked
   item for item against their export, 1 January 2027).
----------------------------------------------------------------*/

const {test, describe, before} = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

globalThis.localStorage = {getItem: () => null, setItem(){}, removeItem(){}};
before(() => {
  ["weather.js", "gpx.js", "gear.js", "model.js"].forEach(f =>
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), {filename: f}));
});

const TORSO = ["base", "mid", "shell", "vest"];
const isRainJacket = i => i.slot === "shell" && i.water >= 0.8;
const ride = (air, o) => {
  const x = Object.assign({wind: 10, gust: 18, precip: 0, prob: 5, pace: "steady", rider: "hot"}, o || {});
  const w = {tStart: air, tEnd: air, tMin: air, tMax: air, wind: x.wind, gust: x.gust, dir: 240, precipTotal: x.precip,
             precipPeak: x.precip / 2, prob: x.prob, cloud: 80, dark: 0, wetHours: x.precip ? 2 : 0, hoursCount: 2, rh: 80, dew: air - 3};
  const opts = {dist: 50, hours: 2, speed: 25, pace: x.pace, terrain: "flat", rider: x.rider, type: "road"};
  const f = rideFeel(w, opts);
  return {f, out: pickOutfit(f, w, opts, GEAR_SEED.map(normaliseItem))};
};
const layers = out => out.wear.filter(i => TORSO.includes(i.slot) && !isRainJacket(i));

describe("at most two layers on the upper body", () => {
  test("never more than two, a rain jacket not counted, across 168 rides", () => {
    const over = [];
    for (const air of [-6, -4, -2, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
      for (const [wind, gust] of [[10, 18], [28, 50]])
        for (const [precip, prob] of [[0, 5], [3, 90]])
          for (const pace of ["easy", "steady", "hard"]){
            const {out} = ride(air, {wind, gust, precip, prob, pace});
            const l = layers(out);
            if (l.length > 2) over.push(`${air}°${wind > 20 ? " windy" : ""}${precip ? " wet" : ""} ${pace}: ${l.map(i => i.name).join(" + ")}`);
          }
    assert.deepEqual(over, []);
  });

  test("a base layer is always one of them", () => {
    for (const air of [-4, 0, 4, 8, 12, 16]){
      const {out} = ride(air);
      assert.ok(out.wear.some(i => i.slot === "base"), `${air}°: no base layer`);
    }
  });

  test("taking a jersey's place never leaves the arms bare", () => {
    for (const air of [4, 6, 8, 10, 12, 14])
      for (const pace of ["easy", "steady", "hard"]){
        const {out} = ride(air, {pace});
        const outer = out.wear.filter(i => ["mid", "shell"].includes(i.slot) && !isRainJacket(i));
        const arms = out.wear.some(i => i.slot === "arms");
        if (air <= 10 && outer.length && outer.every(i => i.short))
          assert.ok(arms, `${air}° ${pace}: short sleeves on top and no arm warmers: ${outer.map(i => i.name).join(", ")}`);
      }
  });

  test("a rain jacket may still go on as the third", () => {
    const {out} = ride(4, {precip: 3, prob: 90});
    const torso = out.wear.filter(i => TORSO.includes(i.slot));
    assert.ok(torso.some(isRainJacket) || out.pocket.some(([i]) => isRainJacket(i)), "no rain jacket worn or carried in the rain");
    assert.ok(layers(out).length <= 2);
  });

  test("at 0°C it is the winter jacket over the long-sleeve merino, as the rider wears it", () => {
    const names = layers(ride(0).out).map(i => i.name).sort();
    assert.deepEqual(names, ["Assos Mille GT Winter Jacket EVO", "Futurum Merino 150gsm long sleeve"]);
  });
});

describe("wind keeps a jacket on", () => {
  /* The first version of the two-layer rule trimmed to the layers already
     chosen and let the heat balance drop the windproof one: on a windy or
     exposed ride at 13-15°C ride-feel the rider got the Spring Fall over a
     merino and no jacket at all (226 of 21,384 rides in a wider sweep). */
  test("on a windy or exposed ride the layer over the base is windproof", () => {
    const bare = [];
    for (const air of [10, 12, 14, 16])
      for (const [wind, gust, terrain] of [[28, 50, "flat"], [8, 14, "exposed"]])
        for (const pace of ["easy", "steady", "hard"])
          for (const speed of [18, 25, 31]){
            const w = {tStart: air, tEnd: air, tMin: air, tMax: air, wind, gust, dir: 240, precipTotal: 0, precipPeak: 0,
                       prob: 5, cloud: 80, dark: 0, wetHours: 0, hoursCount: 2, rh: 80, dew: air - 3};
            const opts = {dist: 50, hours: 2, speed, pace, terrain, rider: "hot", type: "road"};
            const f = rideFeel(w, opts);
            if (f.feel >= 16) continue;                       // the windy branch only asks for a shell below 16°C
            const out = pickOutfit(f, w, opts, GEAR_SEED.map(normaliseItem));
            // Every layer over the base counts here, a waterproof one too: the
            // question is whether something blocks the wind, not how many layers.
            const outer = out.wear.filter(i => ["mid", "shell", "vest"].includes(i.slot));
            if (!outer.some(i => i.wind >= 0.6))
              bare.push(`${air}° ${terrain === "exposed" ? "exposed" : "windy"} ${pace} ${speed}: ${outer.map(i => i.name).join(", ") || "nothing"}`);
          }
    assert.deepEqual(bare, []);
  });

  test("a short-sleeved windproof jacket brings its arm warmers", () => {
    const {out} = ride(12, {wind: 28, gust: 50, pace: "hard"});
    const outer = out.wear.find(i => ["mid", "shell"].includes(i.slot));
    assert.ok(outer && outer.wind >= 0.6, `outer: ${outer && outer.name}`);
    if (outer.short) assert.ok(out.wear.some(i => i.slot === "arms"), `${outer.name} with bare arms`);
  });
});

describe("a rain-only jacket is for rain", () => {
  /* The wind rule took any windproof shell in range, and the Shakedry is
     windproof and rated -10 to 20°C — but it is marked rain-only, and its
     own note says it is uninsulated and only works over adequate layers. At
     4°C in a strong wind, dry, the advice was a merino and the Shakedry, no
     jacket; 123 of 594 dry rides in a sweep wore it. */
  test("no dry ride wears a rain-only jacket", () => {
    const worn = [];
    for (const air of [-4, -2, 0, 2, 4, 6, 8, 10, 12, 14, 16])
      for (const [wind, gust] of [[8, 14], [18, 30], [28, 50]])
        for (const terrain of ["flat", "exposed"])
          for (const pace of ["easy", "steady", "hard"])
            for (const speed of [18, 25, 31]){
              const w = {tStart: air, tEnd: air, tMin: air, tMax: air, wind, gust, dir: 240, precipTotal: 0, precipPeak: 0,
                         prob: 5, cloud: 80, dark: 0, wetHours: 0, hoursCount: 2, rh: 80, dew: air - 3};
              const opts = {dist: 50, hours: 2, speed, pace, terrain, rider: "hot", type: "road"};
              const out = pickOutfit(rideFeel(w, opts), w, opts, GEAR_SEED.map(normaliseItem));
              const r = out.wear.find(i => i.rainOnly && i.slot === "shell");
              if (r) worn.push(`${air}° wind ${wind} ${terrain} ${pace} ${speed}: ${r.name}`);
            }
    assert.deepEqual(worn, []);
  });

  test("colder than every jacket, in the wind: the warmest jacket, not a jersey", () => {
    for (const [air, o] of [[-4, {wind: 8, gust: 14}], [-6, {wind: 28, gust: 50}]]){
      const {f, out} = ride(air, Object.assign({pace: "easy"}, o));
      assert.ok(f.feel < -2, `ride-feel ${f.feel} should be below the winter jacket's -2`);
      assert.ok(out.wear.some(i => i.name === "Assos Mille GT Winter Jacket EVO"),
        `${air}°: ${out.wear.filter(i => ["mid", "shell"].includes(i.slot)).map(i => i.name).join(", ")}`);
    }
  });

  test("4°C in a strong wind, dry: the winter jacket", () => {
    const {out} = ride(4, {wind: 28, gust: 50, pace: "hard"});
    assert.ok(out.wear.some(i => i.name === "Assos Mille GT Winter Jacket EVO"),
      out.wear.filter(i => ["mid", "shell"].includes(i.slot)).map(i => i.name).join(", "));
  });
});

describe("in the rain, the rain jacket goes over the kit", () => {
  /* The rider's ride on 1 January 2027, 16:00-17:31, 38 km: 3°C air, ENE 18
     km/h, rain 100% and 2.7 mm, dark from about 16:40; -6°C felt on their
     screen and here. The rain rule looked for a waterproof jacket in range,
     found only the Shakedry, and wore it INSTEAD of the winter jacket: a
     merino and an uninsulated shell at -6°C, 0.21 of 0.58 clo. */
  const lvs = () => {
    const hours = 91 / 60;
    const w = {tStart: 3, tEnd: 3.1, tMin: 3, tMax: 3.1, wind: 18, gust: 30, dir: 67.5, precipTotal: 2.7, precipPeak: 1.2,
               prob: 100, cloud: 100, dark: 51 / 91, wetHours: 2, hoursCount: 2, rh: 95, dew: 2.5};
    const opts = {dist: 38, hours, speed: 38 / hours, pace: "steady", terrain: "flat", rider: "hot", type: "road"};
    const f = rideFeel(w, opts);
    return {f, out: pickOutfit(f, w, opts, GEAR_SEED.map(normaliseItem))};
  };

  test("the rider's rainy 3°C ride: winter jacket over the merino, the Shakedry over that", () => {
    const {f, out} = lvs();
    assert.equal(f.feel, -6, "the ride-feel the rider's screen showed");
    const top = out.wear.filter(i => TORSO.includes(i.slot)).map(i => i.name).sort();
    assert.deepEqual(top, ["Assos Mille GT Winter Jacket EVO", "Futurum Merino 150gsm long sleeve", "Gore Shakedry rain jacket"]);
  });

  test("in cold rain there is always something warm under the rain jacket", () => {
    const bare = [];
    for (const air of [-2, 0, 2, 4, 6, 8, 10])
      for (const pace of ["easy", "steady", "hard"])
        for (const dark of [0, 0.6]){
          const w = {tStart: air, tEnd: air, tMin: air, tMax: air, wind: 18, gust: 30, dir: 67, precipTotal: 3, precipPeak: 1.2,
                     prob: 100, cloud: 100, dark, wetHours: 2, hoursCount: 2, rh: 95, dew: air - 1};
          const opts = {dist: 45, hours: 1.8, speed: 25, pace, terrain: "flat", rider: "hot", type: "road"};
          const f = rideFeel(w, opts), out = pickOutfit(f, w, opts, GEAR_SEED.map(normaliseItem));
          const warm = out.wear.filter(i => ["mid", "shell"].includes(i.slot) && !i.rainOnly);
          if (f.feel < 10 && !warm.length) bare.push(`${air}° ${pace} dark ${dark} (feel ${f.feel}): ${out.wear.filter(i => TORSO.includes(i.slot)).map(i => i.name).join(" + ")}`);
        }
    assert.deepEqual(bare, []);
  });
});

describe("drizzle still gets a jacket", () => {
  /* In light rain the packable rain jacket goes in the pocket, and that rule
     used to end the choice of jacket: at 0°C or -10°C in drizzle the advice was
     the Espresso Thermal over a merino, no winter jacket; on windy or exposed
     drizzly rides nothing windproof at all (2,848 of 21,384 rides). */
  const drizzle = (air, o) => ride(air, Object.assign({precip: 0.5, prob: 60}, o || {}));

  test("cold drizzle: the winter jacket, with the rain jacket carried", () => {
    for (const air of [-2, 0, 2]){
      const {f, out} = drizzle(air);
      assert.ok(f.light, "light rain");
      assert.ok(out.wear.some(i => i.name === "Assos Mille GT Winter Jacket EVO"),
        `${air}°: ${out.wear.filter(i => TORSO.includes(i.slot)).map(i => i.name).join(" + ")}`);
    }
  });

  test("windy drizzle: something windproof over the base", () => {
    for (const air of [0, 4, 8, 12]){
      const {f, out} = drizzle(air, {wind: 28, gust: 50});
      if (f.feel >= 16) continue;
      assert.ok(out.wear.some(i => ["mid", "shell", "vest"].includes(i.slot) && i.wind >= 0.6),
        `${air}° (feel ${f.feel}): ${out.wear.filter(i => TORSO.includes(i.slot)).map(i => i.name).join(" + ")}`);
    }
  });
});

describe("the base layer judged with what goes over it", () => {
  test("no 'past its limit' for the base while the jacket covers the ride-feel", () => {
    for (const air of [0, -2]){
      const {f, out} = ride(air);
      assert.ok(f.feel >= -2, "the jacket's range reaches this ride-feel");
      assert.ok(!out.notes.some(n => /Colder than anything you own for[^.]*base layer/.test(n)),
        `${air}°: ${out.notes.find(n => /Colder than anything/.test(n))}`);
    }
  });

  test("below the jacket's range the warning still comes, honestly", () => {
    const {out} = ride(-6);
    assert.ok(out.notes.some(n => /Colder than anything you own/.test(n)));
  });

  test("the gap note no longer tells the rider to stack a third layer", () => {
    const {out} = ride(-4);
    assert.ok(!out.notes.some(n => /[Ss]tack the two merinos/.test(n)));
  });
});
