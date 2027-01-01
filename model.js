/* ---------------------------------------------------------------
   The model: air temperature -> ride-feel -> outfit -> heat-balance check.
----------------------------------------------------------------*/

const r1 = n => Math.round(n*10)/10;
const r2 = n => Math.round(n*100)/100;
const clamp = (n,a,b) => Math.min(b, Math.max(a, n));
const COMPASS = ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];
const compass = deg => COMPASS[Math.round(((deg%360)+360)%360 / 22.5) % 16];

/* Generic bands, keyed to ride-feel. Used when the rider hasn't got their own
   inventory loaded, and shown as the reference matrix either way. */
const BANDS = [
  {min: 25, label:"25 and up", core:"Short-sleeve jersey, mesh base layer or none", legs:"Bib shorts", ext:"Bare hands or mitts, light socks, sunglasses, cap for sun"},
  {min: 20, label:"20 to 25",  core:"SS jersey, light base layer", legs:"Bib shorts", ext:"Mitts, sunglasses"},
  {min: 15, label:"15 to 20",  core:"SS jersey, light base layer", legs:"Bib shorts", ext:"Mitts; arm warmers in the pocket for the first 30 min"},
  {min: 12, label:"12 to 15",  core:"SS jersey + arm warmers, base layer", legs:"Bib shorts + knee warmers", ext:"Mitts or light full gloves; gilet in pocket for descents"},
  {min:  9, label:"9 to 12",   core:"LS thermal jersey, or SS + arm warmers + gilet", legs:"Knee or leg warmers", ext:"Full-finger gloves, headband if windy"},
  {min:  5, label:"5 to 9",    core:"LS thermal jersey + gilet, long-sleeve base layer", legs:"Leg warmers or bib tights", ext:"Winter gloves, thermal headband, toe covers"},
  {min:  2, label:"2 to 5",    core:"Winter thermal jacket + thermal base layer", legs:"Bib tights, or leg warmers doubled with knee warmers", ext:"Winter gloves, thermal cap, overshoes, thicker socks"},
  {min: -2, label:"-2 to 2",   core:"Winter jacket + thermal base + LS thermal jersey underneath", legs:"Bib tights (thermal)", ext:"Winter gloves, thermal cap over the ears, overshoes — fingers and toes are the limiting factor"},
  {min:-99, label:"below -2",  core:"Maximum layering, and the kit is at its limit", legs:"Everything you own", ext:"Shorten the ride; black ice on shaded corners and bridge decks"}
];
const bandFor = t => BANDS.find(b => t >= b.min) || BANDS[BANDS.length-1];

/* The temperature ramp used for colour. Kept separate from BANDS, which decide
   what to wear: these are the seven steps of the visual scale, and a garment's
   colour should not shift just because an advice threshold moved. */
const RAMP_MIN = -5, RAMP_MAX = 30;
function rampFor(t){
  if (t <  -2) return "t-frozen";
  if (t <   4) return "t-cold";
  if (t <  10) return "t-cool";
  if (t <  15) return "t-mild";
  if (t <  20) return "t-warm";
  if (t <  25) return "t-hot";
  return "t-baking";
}
/* Position on the ramp, 0–100%, for markers and range bars. */
const rampPos = t => clamp((t - RAMP_MIN) / (RAMP_MAX - RAMP_MIN) * 100, 0, 100);

/* The labels under the ramp, each placed by the same rampPos as the marker.
   They used to be spaced evenly across the full width, but the ramp runs −5
   to 30, so "25°" sat where 30° is and a 25° reading landed well to the left
   of its own label. */
const SCALE_TICKS = [-5, 5, 15, 25];
function scaleMarkup(){
  return `<div class="wx-scale" aria-hidden="true">${SCALE_TICKS.map(v =>
    `<span style="left:${rampPos(v)}%">${v < 0 ? "−" : ""}${Math.abs(v)}&deg;</span>`).join("")}</div>`;
}

const BASE_SPEED = {road:27, gravel:22, mtb:16};
const PACE_SPEED = {easy:0.85, steady:1, hard:1.12};

/* The chill you make yourself. Extracted because it is the only place speed
   touches ride-feel, which makes it also the exact size of the error when the
   speed was guessed wrong — see rideNumbersFromActual in history.js.

   The air dependence is a ramp, not a step. It used to switch from -1 to -3 at
   exactly 15°C, so a tenth of a degree of air moved ride-feel by two full
   degrees. Any garment whose band straddled that jump became nearly
   unreachable: the knee warmers were advised across half a degree of air
   temperature at 27 km/h, and at 32 km/h never at all, because the advice
   stepped clean over their window from bare legs to leg warmers.

   Cold air genuinely does make self-generated wind bite harder — a wet-bulb
   effect on skin that is not linear in temperature — so the endpoints are
   unchanged. Only the transition between them is now gradual. */
const SELF_COLD = -3, SELF_WARM = -1;         // the two endpoints, as before
const SELF_RAMP_LO = 12, SELF_RAMP_HI = 18;   // ...blended across this band

function selfWindTerm(air, speed){
  const speedFactor = clamp(speed / 27, 0.55, 1.45);
  const t = clamp((air - SELF_RAMP_LO) / (SELF_RAMP_HI - SELF_RAMP_LO), 0, 1);
  const base = SELF_COLD + (SELF_WARM - SELF_COLD) * t;
  return Math.round(base * speedFactor * 2) / 2;
}

/* ---------------------------------------------------------------
   Humidity: the heat you cannot get rid of.

   Everything above is dry heat — air, wind, and rain landing on the outside
   of the garment. But a working rider sheds most of their surplus heat by
   evaporating sweat, and whether that works depends on the air it has to
   evaporate into. 24°C at 85% and 24°C at 45% are the same figure on the
   forecast and two quite different rides.

   It takes BOTH of the humidity numbers to say this, and using either one
   alone gets a corner of the world wrong.

   What physically blocks evaporation is the water already in the air — the
   vapour pressure, in hPa, which is what a dew point states directly and what
   a percentage only implies. So the size of the penalty comes from that.
   Relative humidity cannot size it: 90% at 8°C is drier air, in absolute
   terms, than 50% at 26°C, and reading the percentage would rank them the
   wrong way round.

   But vapour pressure alone cannot decide WHETHER there is a penalty at all,
   which a desert afternoon proves. Las Vegas at 37°C and 23% carries more
   water than a pleasant Dutch morning does — and evaporates sweat off you
   faster than anywhere in this model, because the air is nowhere near full.
   An early version of this term called that "muggy", which is the kind of
   number that stops a reader trusting the rest of the page. So the percentage
   gates the penalty: it says how close the air is to being full, and nothing
   is charged until it is getting there.

   The dry side is the same argument mirrored. Thirsty air is a real help, and
   how thirsty it is, is the vapour pressure deficit — how much more the air
   could hold at its own temperature.

   The coefficient is anchored to the Bureau of Meteorology's apparent
   temperature, which carries humidity as +0.33e with e in hPa. That is a
   standing person in still air, and a rider has 25–30 km/h of their own
   airflow carrying the vapour away — the single most effective thing there is
   for evaporation — so what is charged here is well under it.

   Below 10°C the whole term is off. Cold damp air does feel worse than cold
   dry air, but the mechanism there is conduction through wet clothing rather
   than blocked evaporation, and the rain term already owns it. Every
   threshold in here is a ramp rather than a step, for exactly the reason
   selfWindTerm ramps: a cliff in the middle of the range makes the garments
   sitting on it unreachable.
----------------------------------------------------------------*/
const E_NEUTRAL = 14;                          // hPa: 60% at 20°C, where charging starts
const HUMID_K = 0.2;                           // °C per hPa above that, under BoM's 0.33
const RH_RAMP_LO = 45, RH_RAMP_HI = 65;        // % — how full the air is
const VPD_RAMP_LO = 20, VPD_RAMP_HI = 40;      // hPa — how thirsty it is
const E_BLOCKED = 12;                          // hPa over neutral: evaporation stalled
const HUMID_RAMP_LO = 10, HUMID_RAMP_HI = 18;  // °C — where any of it applies

/* Asymmetric, deliberately. There is no ceiling on how bad blocked
   evaporation can get, while air that is already dry enough to take everything
   you can produce cannot help any further: the second degree of dryness buys
   much less than the first. */
const HUMID_MAX = 3, HUMID_MIN = -2;

/* Saturation vapour pressure over water, hPa. Magnus with the WMO
   coefficients — good to within a tenth of a percent across riding
   temperatures, which is better than anything else in here. */
const saturationVP = t => 6.112 * Math.exp(17.62 * t / (243.12 + t));

/* Both humidity numbers, whichever one the feed happened to carry, or null
   when it carried neither. A dew point IS the vapour pressure, so it is
   preferred; a percentage needs the temperature it was measured against. */
function humidityOf(w, air){
  if (!w || air == null) return null;
  const es = saturationVP(air);
  if (w.dew != null){
    const e = saturationVP(w.dew);
    return {e, rh: clamp(e / es * 100, 0, 100), vpd: Math.max(0, es - e)};
  }
  if (w.rh != null){
    const rh = clamp(w.rh, 0, 100);
    return {e: es * rh / 100, rh, vpd: es * (1 - rh / 100)};
  }
  return null;
}

/* How far evaporation is blocked: 0 when sweat leaves freely, 1 when the air
   is about as full as it usefully gets. Kept separate from the degrees below,
   because the heat balance and the sweat warning care about whether surplus
   heat can leave at all rather than about how it feels. */
function evaporativeBlock(w, air){
  const h = humidityOf(w, air);
  if (!h) return 0;
  const tempW = clamp((air - HUMID_RAMP_LO) / (HUMID_RAMP_HI - HUMID_RAMP_LO), 0, 1);
  const rhW = clamp((h.rh - RH_RAMP_LO) / (RH_RAMP_HI - RH_RAMP_LO), 0, 1);
  return clamp((h.e - E_NEUTRAL) / E_BLOCKED, 0, 1) * rhW * tempW;
}

/* The ride-feel row, or null when there is nothing to say — in which case the
   line simply disappears and nothing else changes. */
function humidityTerm(w, air){
  const h = humidityOf(w, air);
  if (!h) return null;
  const tempW = clamp((air - HUMID_RAMP_LO) / (HUMID_RAMP_HI - HUMID_RAMP_LO), 0, 1);
  if (!tempW) return null;

  // Charged on the water in the air, gated by how close to full it is.
  const rhW = clamp((h.rh - RH_RAMP_LO) / (RH_RAMP_HI - RH_RAMP_LO), 0, 1);
  const wet = Math.max(0, HUMID_K * (h.e - E_NEUTRAL)) * rhW;
  // Credited on how much more the air could take. Fully thirsty air is exactly
  // where the credit is worth capping, so the cap doubles as its scale.
  const dry = HUMID_MIN * clamp((h.vpd - VPD_RAMP_LO) / (VPD_RAMP_HI - VPD_RAMP_LO), 0, 1);
  /* They cannot both be large: full air is not also thirsty air.

     Reported to a tenth rather than to the half degree the self-wind term
     uses, and that is not cosmetic. On the dry side the credit shrinks as the
     air warms, so a half-degree step can grow faster than a tenth of a degree
     of air can fall — which made ride-feel tick UP as the temperature came
     down. Tenths are finer than the slope, so the ordering holds. */
  const v = Math.round(clamp((wet + dry) * tempW, HUMID_MIN, HUMID_MAX) * 10) / 10;
  if (!v) return null;

  const rh = Math.round(h.rh);
  return {
    v, e: h.e, rh, vpd: h.vpd,
    label: v > 0 ? `Muggy air at ${rh}% humidity, sweat evaporating slowly`
                 : `Dry air at ${rh}% humidity, sweat evaporating freely`
  };
}

/* ---------------------------------------------------------------
   Ride-feel. Standing-still "feels like" numbers are wrong on a bike,
   so start from air temperature and adjust for what the rider is doing.
----------------------------------------------------------------*/
function rideFeel(w, opts){
  const rows = [];
  const air = w.tStart;                       // dress for the start
  rows.push({label:"Air temperature at start", v:air, base:true});

  // Self-generated wind, scaled by actual average speed rather than a fixed 25-30 km/h.
  const self = selfWindTerm(air, opts.speed);
  rows.push({label:`Self-generated wind at ${r1(opts.speed)} km/h`, v:self});

  // Ambient wind only bites below 12°C.
  let ambient = 0;
  if (air < 12 && w.wind > 15) ambient = -Math.ceil((w.wind - 15) / 10);
  if (ambient) rows.push({label:`Ambient wind ${Math.round(w.wind)} km/h from the ${compass(w.dir)}`, v:ambient});

  // Rain. Drizzle and steady rain are not the same problem.
  const raining = w.precipTotal >= 0.2 || w.prob >= 60;
  const light = raining && w.precipTotal < 1 && w.precipPeak < 0.5;
  let rain = 0;
  if (raining) rain = (air < 10 ? -6 : -4) * (light ? 0.5 : 1);
  if (rain) rows.push({label:`${light ? "Drizzle" : "Getting rained on"} (${Math.round(w.prob)}% chance, ${r1(w.precipTotal)} mm)`, v:rain});

  let sun = 0;
  if (!raining && w.cloud < 35 && w.wind < 15 && w.dark < 0.3) sun = 2;
  if (sun) rows.push({label:"Full sun, low wind", v:sun});

  // What the air will let you evaporate. Everything above this line is heat
  // arriving or leaving through the outside of the garment; this is the heat
  // already inside it that cannot get out.
  let humid = 0;
  const hum = humidityTerm(w, air);
  if (hum){ humid = hum.v; rows.push({label: hum.label, v: humid}); }

  let dark = 0;
  if (w.dark >= 0.4) dark = -2;
  if (dark) rows.push({label:"Riding in the dark", v:dark});

  let pace = 0;
  if (opts.pace === "hard") pace = 2;
  if (opts.pace === "easy") pace = -2;
  if (pace) rows.push({label: pace > 0 ? "Hard pace or group ride" : "Easy pace, café or photo stops", v:pace});

  let terrain = 0;
  if (opts.terrain === "exposed") terrain = -2;
  if (terrain) rows.push({label:"Long descents or exposed ground", v:terrain});

  // The only factor that does NOT apply to hands and feet.
  let cal = 0;
  if (opts.rider === "hot") cal = 3;
  if (opts.rider === "cold") cal = -3;
  if (cal) rows.push({label: cal > 0 ? "Rider runs hot" : "Rider runs cold", v:cal, calibration:true});

  // What the rides themselves say, on top of the preset. Shown as its own row
  // rather than folded in, because a correction you cannot see is one you
  // cannot argue with.
  const learned = opts.learned || 0;
  if (learned){
    cal += learned;
    rows.push({label: opts.learnedLabel || "Learned from your rides",
               v: Math.round(learned * 10) / 10, calibration:true});
  }

  const feel = air + self + ambient + rain + sun + humid + dark + pace + terrain + cal;
  // What the environment is doing, for the heat-balance sum: everything except
  // the rider's own preference (not physics) , the pace bonus (already in the
  // work rate) and the self-generated wind (handled as apparent airflow).
  //
  // Humidity is left out too, and for a sharper reason than the others: the
  // balance below asks how much insulation it takes to HOLD heat in, and that
  // requirement is dry and unaffected by what the air is carrying. What
  // humidity changes is how easily surplus heat gets OUT, which is a different
  // question — and one the balance answers separately, via evap.
  const envTemp = air + ambient + rain + sun + dark + terrain;
  /* Hands and feet run on the air-based number, without the rider
     calibration — plus whatever their own verdicts have taught, zone by zone
     (learnedExtremities). The shared extFeel stays as it was; the picks for
     gloves and shoes use the corrected number for their zone. */
  const ext = feel - cal;
  const lx = opts.learnedExt || {};
  return {
    rows, feel: Math.round(feel), extFeel: Math.round(ext), envTemp,
    handsFeel: Math.round(ext + (lx.hands || 0)), feetFeel: Math.round(ext + (lx.feet || 0)),
    raining, light, wet: raining && !light, air,
    humid, rh: hum ? hum.rh : null, evap: evaporativeBlock(w, air)
  };
}

/* ---------------------------------------------------------------
   Heat balance.

   Required insulation:  It ≈ 0.148 × (33 − Ta) / M  clo
     33°C  minimum comfortable skin temperature
     M     metabolic rate in MET (1 MET = 58.2 W/m²)
   Cycling MET from the Compendium of Physical Activities, by average speed.

   Worn insulation is the static (catalogue) clo of the ensemble knocked down
   by the apparent wind, which on a bike is mostly self-generated. How much it
   gets knocked down depends on the OUTERMOST layer: a 75g windproof gilet
   preserves far more of the stack beneath it than a thicker permeable fleece.
----------------------------------------------------------------*/
function metFor(kmh){
  if (kmh < 16)   return 4.5;
  if (kmh < 19.3) return 6.8;
  if (kmh < 22.5) return 8.0;
  if (kmh < 25.7) return 10.0;
  if (kmh < 32.2) return 12.0;
  return 16.8;
}

/* Fraction of static insulation surviving the airflow, for a fully permeable
   garment. ISO 9920's correction is only validated to ~3 m/s, so it is applied
   to 3 and then decayed gently to a floor — cycling sits well past its range. */
function permeableFactor(v){
  const vc = clamp(v, 0.15, 3) - 0.15;
  let f = Math.exp(-0.281*vc + 0.044*vc*vc);
  if (v > 3) f *= (1 - 0.06*(v - 3));
  return clamp(f, 0.42, 1);
}

function heatBalance(f, w, opts, outfit){
  const met = metFor(opts.speed);
  const required = Math.max(0, 0.148 * (33 - f.envTemp) / met);

  // Apparent wind: own speed plus roughly half the ambient, averaged over a loop.
  const vApparent = opts.speed/3.6 + 0.4 * w.wind/3.6;
  const perm = permeableFactor(vApparent);

  // Torso stack: the outermost layer governs how much wind gets in.
  const torso = outfit.filter(it => ["base","mid","shell","vest"].includes(it.slot));
  const outerWind = torso.length ? Math.max(...torso.map(it => it.wind)) : 0;
  const shelter = 1 - (1 - perm) * (1 - outerWind);
  const staticClo = torso.reduce((a,it) => a + it.clo, 0);
  const worn = staticClo * shelter;

  const ratio = required > 0.02 ? worn / required : 1;
  let verdict = "about right", detail = "";

  /* Tolerances are deliberately wide. The formula is a dry-heat requirement for
     a fully covered body; a working cyclist dumps a lot of heat evaporatively
     and through bare skin, so only a clear mismatch is worth flagging. Under-
     insulation only matters on the cold side — above ~15°C surplus heat can
     always be sweated away.

     Except that last clause is only true while the air will take the sweat. It
     was the one assumption in here doing real work without being checked, and
     humid air is exactly what breaks it: the same surplus layer that is
     harmless at 22°C and 40% is genuinely too much at 22°C and 90%, because
     there is nowhere for the heat to go. So the warm-side tolerance closes as
     evaporation is blocked. The cold side is untouched — needing insulation is
     a dry question. */
  const evap = f.evap || 0;
  const overTol = 1.6 - 0.35 * evap;

  if (ratio < 0.7 && f.air < 15){
    verdict = "light for the conditions";
    detail = "A windproof outer layer buys more here than a thicker permeable one.";
  } else if (ratio > overTol && f.air > 2){
    verdict = "warm for the conditions";
    detail = evap >= 0.4
      ? "The air is too wet to sweat into, so a surplus layer has nowhere to send the heat. Something you can open or shed, rather than a thinner one you're stuck in."
      : "Worth having something you can shed rather than a layer you're stuck in.";
  }
  return {met, required, worn, staticClo, shelter, perm, outerWind, vApparent,
          ratio, verdict, detail, evap, overTol};
}

/* ---------------------------------------------------------------
   Outfit selection, driven entirely by the gear inventory.
   Ranges pick the garment; clo breaks ties and sizes the whole stack.
----------------------------------------------------------------*/
function pickOutfit(f, w, opts, gear){
  const rf = f.feel, ex = f.extFeel;
  const windy = w.wind >= 22 || w.gust >= 45 || opts.terrain === "exposed";
  const longRide = opts.hours >= 3;
  const swing = w.tMax - w.tMin;

  const live = gear.filter(g => !g.off);
  const inSlot = s => live.filter(g => g.slot === s);
  const fits = (it, t) => t >= it.tmin && t <= it.tmax;
  // How well a garment is centred on the target temperature.
  const centred = (it, t) => Math.abs(((it.tmin + it.tmax)/2) - t);
  const best = (list, t) => list.length ? list.slice().sort((a,b) => centred(a,t) - centred(b,t))[0] : null;

  const wear = [], pocket = [], notes = [];
  const push = (it, why) => { if (it && !wear.includes(it)) { wear.push(it); if (why) it._why = why; } };

  /* Colder than everything in a slot: fall back to the warmest thing there and
     record that it's past its limit. Warmer than everything: return nothing,
     because bare hands and uncovered feet are a valid answer in July. */
  const edges = [];
  function bestOrEdge(slot, t){
    const usable = inSlot(slot).filter(i => !i.rainOnly);
    if (!usable.length) return null;
    const fitting = usable.filter(i => fits(i, t));
    if (fitting.length) return best(fitting, t);
    if (t > Math.max(...usable.map(i => i.tmax))) return null;
    const pick = usable.slice().sort((a,b) => b.clo - a.clo)[0];
    edges.push(SLOT_LABEL[slot].toLowerCase());
    return pick;
  }

  /* --- Torso outer layer -----------------------------------------
     A breathable jersey is the default and the more adjustable choice, so it
     takes the outer slot whenever one actually covers the temperature. Rain,
     wind, and cold beyond any jersey's range hand the slot to a shell. */
  let mid = best(inSlot("mid").filter(m => fits(m, rf)), rf);
  let shell = null;
  const shells = inSlot("shell").filter(s => fits(s, rf));
  if (f.wet){
    // Staying wet the whole ride: wear the waterproof one. Showers: carry it.
    const proof = shells.filter(s => s.water >= 0.8);
    const showersOnly = w.wetHours < w.hoursCount * 0.6;
    if (proof.length && !showersOnly){
      // Wet from the start and staying wet: prefer the one worn AS the kit over
      // the one that packs away — a packable shell is for rain that comes and goes.
      const worn_ = proof.filter(s => !s.pack);
      shell = best(worn_.length ? worn_ : proof, rf);
    }
    else if (proof.length){
      const carry = proof.find(s => s.pack) || proof[0];
      pocket.push([carry, "Goes over the kit when the shower arrives, back in the pocket when it clears."]);
    } else if (shells.length){
      shell = best(shells.filter(s => s.water >= 0.5), rf) || best(shells, rf);
      notes.push("Nothing fully waterproof in range — this is water-resistant only, so expect to be wet through in sustained rain.");
    }
  } else {
    /* Drizzle: the packable rain jacket goes in the pocket — and the jacket is
       still chosen as on a dry day. This used to be a branch of its own that
       ended the choice, so cold or windy drizzle got a jersey and no jacket. */
    if (f.light){
      const carry = shells.filter(s => s.water >= 0.8 && s.pack);
      if (carry.length) pocket.push([best(carry, rf), "Drizzle: carry it rather than ride in it. A shell over a hot rider is a sauna."]);
    }
    if (windy && rf < 16){
    // Not a rain-only shell: the Shakedry blocks wind too, but it is
    // uninsulated and marked for rain, and in a dry wind at 4°C it was being
    // worn instead of the winter jacket.
    const wind = shells.filter(s => s.wind >= 0.6 && !s.rainOnly);
    if (wind.length) shell = best(wind, rf);
    // Colder than every jacket: the warmest one, past its limit and said so,
    // as on a still day. Without this the wind branch found nothing and the
    // warmest JERSEY was worn at -7°C with no jacket over it.
    else if (!mid) shell = bestOrEdge("shell", rf);
    } else if (!mid){
      shell = bestOrEdge("shell", rf);
    }
  }
  /* A rain-only jacket (the Shakedry) goes OVER the kit, never instead of
     it: its own note says it is uninsulated and only works over adequate
     layers. In sustained cold rain the rule above found it as the only
     waterproof jacket in range and wore it as the outer layer, so at -6°C
     felt the rider got a merino and the Shakedry with no jacket. The kit
     under it is chosen as on a dry day, and the rain jacket is the third
     layer the two-layer rule allows. */
  let rainOver = null;
  if (shell && shell.rainOnly){
    rainOver = shell;
    shell = null;
    if (!mid) shell = bestOrEdge("shell", rf);
  }

  // Colder than every jersey AND every shell: take the warmest jersey anyway.
  if (!shell && !mid) mid = bestOrEdge("mid", rf);

  // A warm shell (Perfetto, winter jacket) is itself the mid layer, and a race-cut
  // shell has room for a base only.
  const shellIsWarm = shell && shell.clo >= 0.28;
  if (shellIsWarm) mid = null;
  else if (shell && shell.clo < 0.2 && shell.short && mid && mid.clo > 0.15) mid = null;

  /* --- Base ----------------------------------------------------- */
  let base = bestOrEdge("base", rf);
  // In the wet, prefer merino: it holds warmth when damp, synthetics don't.
  if (f.wet){
    const wetBase = inSlot("base").filter(b => fits(b, rf) && /merino/i.test(b.name));
    if (wetBase.length) base = best(wetBase, rf);
  }

  /* A base layer is judged with what goes over it. A 150gsm merino alone is
     past its limit at 0°C, but it is not worn alone: under a winter jacket
     rated to -2°C the pair is inside its range, and saying "colder than
     anything you own" there overlooked the jacket. Only when the outer layer
     is past its own limit as well is the base's limit worth saying. */
  const outerCovers = [shell, mid].some(o => o && fits(o, rf));
  if (outerCovers){
    const k = edges.indexOf(SLOT_LABEL.base.toLowerCase());
    if (k >= 0) edges.splice(k, 1);
  }

  if (rainOver) push(rainOver, "Over everything for the rain — the one third layer there is room for.");
  if (shell) push(shell);
  if (mid) push(mid);
  if (base) push(base);

  /* --- Arms: only if the top layer is short-sleeved -------------- */
  const topLayer = shell || mid;
  if (topLayer && topLayer.short){
    const arms = inSlot("arms").filter(a => fits(a, rf) && !a.rainOnly);
    const pick = f.raining ? (best(arms.filter(a => a.water >= 0.5), rf) || best(arms, rf)) : best(arms, rf);
    if (pick){
      if (rf >= 14 && pick.pack) pocket.push([pick, "In the pocket for the first 30 minutes, off at the first climb."]);
      else push(pick);
    }
  }

  /* --- Legs. Bands overlap: take the lower option when long, slow or wet. */
  const legFeel = rf - (longRide?1:0) - (f.wet?1:0) - (opts.pace==="easy"?1:0);
  let legsPick = best(inSlot("legs").filter(l => fits(l, legFeel)), legFeel);
  if (!legsPick && legFeel >= 4){
    // No single leg garment covers this, but shorts plus a warmer will — that's
    // the whole 8–13°C band, and it's removable in a way tights aren't.
    const shorts = best(inSlot("legs").filter(l => l.short), legFeel);
    const extra = best(inSlot("legextra").filter(l => fits(l, legFeel)), legFeel);
    if (shorts && extra) legsPick = shorts;
  }
  if (!legsPick) legsPick = bestOrEdge("legs", legFeel) || best(inSlot("legs"), legFeel);
  if (legsPick){
    push(legsPick);
    if (legsPick.short && legFeel < legsPick.tmin){
      const extra = best(inSlot("legextra").filter(l => fits(l, legFeel)), legFeel);
      if (extra) push(extra);
      else notes.push(`No leg warmer you own covers ${legFeel}°C over shorts.`);
    } else if (legFeel < legsPick.tmin){
      const extra = best(inSlot("legextra").filter(l => l.tmin <= legFeel), legFeel);
      if (extra) push(extra, "Over the top — the tights alone don't reach this far down.");
    }
  }

  /* --- Extremities run on the air-based number ------------------- */
  const hx = f.handsFeel != null ? f.handsFeel : ex, fx = f.feetFeel != null ? f.feetFeel : ex;
  const zoneTemp = slot => slot === "hands" ? hx : FEET_SLOTS.has(slot) ? fx : ex;
  /* Shoes first, because they decide what goes over them. Closed winter boots
     (windproof, as overshoes are) do the overshoe's job in the dry cold, so
     the rider's rule is: boots alone, overshoes over them only in the rain
     (below) or below the boots' own range — and then the overshoes are what
     covers it, so the boots are not "past their limit". */
  const shoes = bestOrEdge("shoes", fx);
  if (shoes) push(shoes);
  const boots = shoes && shoes.wind >= 0.6;
  if (boots && fx < shoes.tmin){
    const over = inSlot("feet").filter(i => !i.rainOnly).sort((a, b) => b.clo - a.clo)[0];
    if (over){
      push(over, f.wet ? "Over the boots — for the rain, and below their range on their own."
                       : "Over the boots — below their range on their own.");
      const k = edges.indexOf(SLOT_LABEL.shoes.toLowerCase());
      if (k >= 0) edges.splice(k, 1);
    }
  }
  ["hands","socks"].concat(boots ? [] : ["feet"], ["neck","head"]).forEach(slot => push(bestOrEdge(slot, zoneTemp(slot))));
  // Feet get covered in the wet whatever the temperature, boots or not. Over
  // boots that is the most waterproof cover: the boot already does the warmth,
  // and a toe cover leaves the rest of it to soak.
  if (f.wet && !wear.some(i => i.slot === "feet")){
    const feet = boots ? inSlot("feet").slice().sort((a, b) => b.water - a.water)[0] : best(inSlot("feet"), fx);
    if (feet) push(feet, "Wet feet are the complaint that outlasts the ride.");
  }
  /* Rain-only items, wherever they live. A brimmed cap and waterproof
     over-trousers are the same kind of thing: chosen by the weather rather than
     the temperature, and worn over whatever is already on. */
  if (f.wet){
    SLOTS.forEach(([slot]) => {
      const pick = inSlot(slot).filter(i => i.rainOnly)
        .sort((a, b) => b.water - a.water)[0];
      if (pick && !wear.includes(pick)) push(pick);
    });
  }

  const eyes = inSlot("eyes").filter(i => !!i.rainOnly === (f.raining || w.dark >= 0.4));
  if (eyes.length) push(eyes[0]);

  /* --- Two layers on the upper body ----------------------------------
     The rider's rule: at most two, the base layer counting as one, and a third
     only when it is a rain jacket, because that one goes over whatever is on.
     The rules above can choose a shell and a jersey together (a packable
     windshell over a long-sleeve jersey on a windy day), and the gilet step
     below could add a third. Where there are more, one layer stays over the
     base: the one whose heat balance comes closest to what is needed. */
  const isRainJacket = it => it.slot === "shell" && it.water >= 0.8;
  const upper = () => wear.filter(i => ["base","mid","shell","vest"].includes(i.slot) && !isRainJacket(i));
  const withOnly = keep => wear.filter(i => !["mid","shell","vest"].includes(i.slot) || isRainJacket(i) || i === keep);
  const closeness = ratio => Math.abs(Math.log(Math.max(ratio, 0.01)));
  function keepTwo(){
    const over = upper().filter(i => i.slot !== "base");
    if (upper().length <= 2 || !over.length) return;
    /* On a windy or exposed ride the wind is why a shell was chosen, so the
       layer kept over the base must block it. Choosing only among the layers
       already picked let the heat balance keep the jersey and drop the
       windshell: at 13-15°C ride-feel on a dike the rider got no jacket at
       all. So when it blows, every windproof shell in range is a candidate,
       not just the one picked, and only windproof ones are. Arm warmers are
       not counted by the heat balance, which reads the torso. */
    const windproof = it => it.slot === "shell" && it.wind >= 0.6;
    let cands = over.slice();
    if (windy){
      inSlot("shell").filter(s => fits(s, rf) && !isRainJacket(s) && windproof(s) && !cands.includes(s))
        .forEach(s => cands.push(s));
      if (cands.some(windproof)) cands = cands.filter(windproof);
    }
    const pick = cands.map(o => ({o, r: heatBalance(f, w, opts, withOnly(o).concat(wear.includes(o) ? [] : [o])).ratio}))
      .sort((a, b) => closeness(a.r) - closeness(b.r))[0].o;
    for (const o of over) if (o !== pick) wear.splice(wear.indexOf(o), 1);
    if (!wear.includes(pick)) push(pick, "Windproof over the base: the wind is why it's needed, and it keeps to two layers.");
    // A short-sleeved jacket wants its arm warmers, as the arms step gives any short top.
    if (pick.short && !wear.some(i => i.slot === "arms")){
      const arms = best(inSlot("arms").filter(a => fits(a, rf) && !a.rainOnly), rf);
      if (arms) push(arms, "Under the short sleeves.");
    }
  }
  keepTwo();

  /* --- Gilet, and the clo check ---------------------------------- */
  let hb = heatBalance(f, w, opts, wear);
  // The clo check is allowed to add a gilet only when it's genuinely cold. The
  // garment ranges are the selector; the heat balance is a check on top of them.
  // A gilet over a jersey over a base is three layers, so where two are already
  // on it goes on only if that leaves two — otherwise a windproof shell in range
  // can take the jersey's place over the base, if that is warmer.
  if (hb.ratio < 0.85 && rf < 12 && !wear.some(i => i.slot === "vest") && upper().length >= 2){
    const jersey = wear.find(i => i.slot === "mid");
    // Long-sleeved only: it takes a long-sleeved jersey's place, and a short
    // one there meant bare arms at 10°C (a Gabba RoS over a short merino).
    const swap = jersey && best(inSlot("shell").filter(s => fits(s, rf) && !isRainJacket(s) && s.wind >= 0.6
                                                        && !s.short && !jersey.short), rf);
    if (swap){
      const trial = withOnly(swap).concat(swap);
      const r = heatBalance(f, w, opts, trial);
      if (r.ratio > hb.ratio){
        wear.splice(wear.indexOf(jersey), 1);
        push(swap, "Windproof over the base: warmer than the jersey, and still two layers.");
        hb = r;
      }
    }
  }
  if (hb.ratio < 0.85 && rf < 12 && !wear.some(i => i.slot === "vest") && upper().length < 2){
    const vest = best(inSlot("vest").filter(v => fits(v, rf)), rf);
    if (vest){
      // Windy days want the windproof one; still days the breathable one.
      const vests = inSlot("vest").filter(v => fits(v, rf));
      const choice = windy ? vests.slice().sort((a,b) => b.wind - a.wind)[0] : vest;
      push(choice, windy ? "Exposed and blowing — the Breaker front actually blocks it."
                         : "Air-permeable front won't cook you, and the pockets mean it can stay on.");
      hb = heatBalance(f, w, opts, wear);
    }
  }

  /* --- Pocket --------------------------------------------------- */
  if (swing > 5){
    const shed = wear.find(i => i.slot === "vest" || i.slot === "arms" || i.slot === "legextra");
    if (shed) notes.push(`Air climbs ${r1(swing)}°C across the ride — the ${shed.name.toLowerCase()} is what comes off.`);
    else {
      const outer = wear.find(i => i.slot === "shell");
      if (outer && !outer.pack)
        notes.push(`Air climbs ${r1(swing)}°C and the ${outer.name} can't come off mid-ride. If you'd rather shed than cook, drop to a jersey with a packable layer over it.`);
      const carry = best(inSlot("vest").filter(v => v.pack), rf);
      if (carry && !wear.includes(carry)) pocket.push([carry, "Dress for the start and shed as it warms."]);
    }
  }
  if (!f.raining && w.prob >= 30 && w.prob < 60){
    const rainShell = inSlot("shell").filter(s => s.water >= 0.8 && s.pack)[0];
    if (rainShell && !pocket.some(p => p[0] === rainShell) && !wear.includes(rainShell))
      pocket.push([rainShell, `${Math.round(w.prob)}% chance of rain — the insurance policy.`]);
  }

  if (edges.length)
    notes.push(`Colder than anything you own for ${[...new Set(edges)].join(", ")} — what's listed is the warmest you have, and it's past its limit. Be honest about shortening the ride.`);

  GEAR_GAPS.forEach(g => { if (g.when(f)) notes.push(g.text); });

  return {wear, pocket, notes, hb};
}

/* Generic fallback — the band table, extremities picked on the air-based number. */
function genericOutfit(f, w, opts){
  const cb = bandFor(f.feel), eb = bandFor(f.extFeel);
  const wear = [
    {_label:"Core", name:cb.core, _why:""},
    {_label:"Legs", name:cb.legs, _why:""},
    {_label:"Extremities", name:eb.ext, _why: eb !== cb ? `Hands and feet run colder — picked on the ${f.extFeel}°C number, not the core one.` : ""}
  ];
  const pocket = [];
  if (f.wet && f.feel < 15)
    wear.push({_label:"Shell", name:"Waterproof jacket, overshoes, brimmed cap under the helmet",
      _why:"Below 15°C ride-feel, or rain lasting more than half an hour, the shell wins."});
  else if (f.raining)
    pocket.push([{name:"Gilet"}, "In light rain above 15°C, a gilet plus getting wet beats a sauna — unless there's a long descent."]);
  if (w.tMax - w.tMin > 5)
    pocket.push([{name:"Removable layer"}, `Air goes ${r1(w.tStart)}°C → ${r1(w.tEnd)}°C. Dress for the start, carry something pocketable.`]);
  if (!f.raining && w.prob >= 30 && w.prob < 60)
    pocket.push([{name:"Packable shell"}, `${Math.round(w.prob)}% chance of rain.`]);
  return {wear, pocket, notes:[], hb:null};
}

/* --- Watch-for: only things that change a decision --------------- */
function watchFor(f, w, opts){
  const out = [];
  if (w.wind >= 20)
    out.push(`Wind ${Math.round(w.wind)} km/h from the ${compass(w.dir)}. Plan the outbound leg into it so you finish with a tailwind — the other way round you arrive cold, tired and underdressed for how slowly you're going.`);
  if (w.gust >= 50)
    out.push(`Gusts to ${Math.round(w.gust)} km/h. On open ground — dikes, polder, coastal road, ridgeline — that's a safety point, not a comfort one${opts.type !== "road" ? ", especially on gravel" : " with deep-section wheels"}.`);
  if (w.tMin <= 2)
    out.push("Black ice on shaded corners and bridge decks. They freeze first and thaw last.");

  // Measured rather than inferred: the altitude of 0°C, against the ground you
  // will actually be on.
  if (w.freezingLevel != null && opts.maxElevation != null){
    const gap = w.freezingLevel - opts.maxElevation;
    if (gap < 0)
      out.push(`The freezing line sits at ${Math.round(w.freezingLevel)} m and your high point is ${Math.round(opts.maxElevation)} m — the top of this ride is below zero, whatever the valley says.`);
    else if (gap < 300)
      out.push(`Freezing line at ${Math.round(w.freezingLevel)} m, only ${Math.round(gap)} m above your high point. Close enough that a colder-than-forecast morning puts ice on the top.`);
  }
  if (w.dark >= 0.2 && w.dark < 1)
    out.push(`Part of this ride is in the dark — sunrise ${fmtTime(w.sunrise)}, sunset ${fmtTime(w.sunset)}. Lights.`);
  else if (w.dark >= 1)
    out.push("Whole ride is in the dark. Lights, and reflective on the moving parts — ankles read best.");
  if (f.raining && w.hourly.length > 1){
    const first = w.hourly.find(h => h.precip >= 0.1);
    const dry = w.hourly.filter(h => h.precip < 0.1).length;
    // The quarter-hourly feed knows 08:45 where the hourly one can only say
    // "sometime in the 09:00 hour", and that decides whether you leave early.
    if (w.rainStart15)
      out.push(`Rain starts about ${fmtTime(w.rainStart15)} — near enough to the quarter hour to be worth leaving before.`);
    else if (first && dry > 0)
      out.push(`Rain starts around ${fmtTime(first.time)} — ${dry} of ${w.hourly.length} hours look dry.`);
  }

  /* The soaked base layer.

     A hard hour in air that will not take the sweat leaves you riding in a wet
     garment, and every dry-heat number above was worked out for a dry one. Both
     halves have to be true before it is worth saying: sweating freely into dry
     air costs nothing, and neither does muggy air at café pace. */
  const evap = f.evap || 0;
  const working = opts.pace === "hard" || opts.speed >= 28 || opts.hours >= 3;
  // Not when the route card has already said it: that version names the climb,
  // the descent and the kilometre, and two warnings about one problem is how a
  // page teaches you to skim past both.
  if (evap >= 0.4 && working && f.rh != null && !opts.sweatNoted){
    // Being wet only turns into being cold where the ride gives it a chance to:
    // a long descent, a real swing in air temperature, or nightfall.
    const cooling = opts.terrain === "exposed" || (w.tMax - w.tMin) >= 4 || w.dark >= 0.4;
    out.push(cooling
      ? `${f.rh}% humidity, so you will be wet through within the hour — and a wet base layer on a long descent is a different garment from a dry one. Something windproof you can shut over it does more here than a thicker layer underneath.`
      : `${f.rh}% humidity, so the sweat has nowhere to go and you will be wetter than ${f.feel}° suggests. Start a layer down rather than planning to shed one, and take the drinking seriously.`);
  }

  // Hay fever on a bike: hard breathing, through the mouth, at head height in
  // open country for hours.
  if (w.pollen && w.pollen.worst){
    const band = pollenBand(w.pollen.worst.count);
    if (band)
      out.push(`${band.charAt(0).toUpperCase() + band.slice(1)} ${w.pollen.worst.name} pollen, ${Math.round(w.pollen.worst.count)} grains/m³. If that bothers you, it is worth an antihistamine before you leave rather than halfway round.`);
  }
  return out;
}

/* ---------------------------------------------------------------
   Where a route soaks you, and then cools you down.

   Climbing at 7% is the warmest and the wettest you will be all day: hard
   effort, low speed, and almost no airflow to carry the sweat away. The
   descent that follows is then ridden in whatever the climb left you wearing,
   and the leg's own ride-feel was worked out for a dry rider.

   It is the pair that matters, which is why this looks across legs rather than
   at any one of them. A wet climb with only flat road after it dries out as you
   ride; a cold descent with no climb before it is already fully described by
   its own numbers.
----------------------------------------------------------------*/
const WET_CLIMB_EVAP = 0.3;    // ...the air won't take the sweat
const WET_CLIMB_HOURS = 0.15;  // ...for long enough to matter: ~10 minutes
const WET_DROP = 5;            // °C of ride-feel between the two

function wetThroughLegs(legs){
  let worst = null;
  legs.forEach((leg, i) => {
    if (!leg.climbing || leg.hours < WET_CLIMB_HOURS) return;
    if ((leg.f.evap || 0) < WET_CLIMB_EVAP) return;
    // The first descent after this climb, not the coldest one anywhere: by a
    // later descent you have had a while to dry out.
    const next = legs.slice(i + 1).find(l => l.descending);
    if (!next) return;
    const drop = leg.f.feel - next.f.feel;
    if (drop < WET_DROP) return;
    if (!worst || drop > worst.drop) worst = {climb: leg, descent: next, drop, rh: leg.f.rh};
  });
  return worst;
}

const fmtTime = s => s ? s.slice(11,16) : "—";

/* ---------------------------------------------------------------
   There and back: the way home, hours later.

   A commute, or a ride to somewhere you stop for the day, is ridden twice in
   one kit, with a bag in between. The question for the way back is what to
   bring that the morning did not need, and what can stay in the bag.

   Slot by slot: a garment worn this morning that still covers the way back's
   number is worn both ways, even if the model would have picked a different
   one fresh — two near-identical jerseys are not a reason to pack a second.
   Where it does not cover it, the way back's own pick goes in the bag. A slot
   only the morning wanted is stowed; a slot only the way back wants is
   brought. Rain-only things and eyewear, chosen by the weather and the light
   rather than by warmth, are matched by name: sunglasses at 08:00 cover
   nothing at 18:30 in the dark. Generic outfits have no ranges, so they
   compare by name.
----------------------------------------------------------------*/
function returnPlan(outThere, outBack, fBack){
  const temp = it => it.slot === "hands" ? fBack.handsFeel
    : FEET_SLOTS.has(it.slot) ? fBack.feetFeel
    : ["neck", "head"].includes(it.slot) ? fBack.extFeel : fBack.feel;
  const covers = it => it.tmin != null && it.tmax != null && !it.rainOnly && it.slot !== "eyes"
    && temp(it) >= it.tmin && temp(it) <= it.tmax;
  const key = it => it.slot || it._label || it.name;

  const both = [], bring = [], stow = [];
  const backBySlot = new Map();
  outBack.wear.forEach(it => { const k = key(it); if (!backBySlot.has(k)) backBySlot.set(k, []); backBySlot.get(k).push(it); });
  const handled = new Set();

  outThere.wear.forEach(it => {
    const k = key(it), back = backBySlot.get(k) || [];
    if (back.some(b => b.name === it.name) || (back.length && covers(it))){
      both.push(it);
      back.filter(b => b.name !== it.name && (!covers(it) || b.rainOnly)).forEach(b => { if (!bring.includes(b)) bring.push(b); });
      handled.add(k);
    } else if (back.length){
      stow.push(it);
      back.forEach(b => { if (!bring.includes(b)) bring.push(b); });
      handled.add(k);
    } else {
      stow.push(it);
    }
  });
  backBySlot.forEach((items, k) => { if (!handled.has(k)) items.forEach(b => bring.push(b)); });
  return {both, bring, stow};
}
