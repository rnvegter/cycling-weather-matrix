# Cycling Weather Effect Matrix — project record

A single reference for everything built in this project: the instructions it started from, the files it was built on, every decision and validated approach, and the requests that worked. First compiled on 17 September 2026 from the conversation, the repository's first 41 commits, and the knowledge files on disk. **Refreshed on 31 December 2026** against the working tree, covering the 33 commits since.

**Repository:** `rnvegter/cycling-weather-matrix` (GitHub — see the visibility note below) · **Describes the app as of commit:** `9ed83d1` (8 November 2026, 78 commits) · **Tests:** 328 passing, 69 suites, 1 skipped, zero dependencies · **Plus** 12 optional browser checks.

**What it is:** a web app that tells one rider exactly which of their own garments to wear for a specific ride — from location, start time, distance or speed, and optionally a GPX route — and learns from how each ride actually felt. Six tabs: Ride, Favourites, History, Model, Gear, Backup. It syncs with intervals.icu, installs as a progressive web app, and works offline.

> **Visibility — worth checking.** This document and `CLAUDE.md` both describe the repository as private. On 31 December 2026 a clone from a session holding no GitHub credentials succeeded, and the tooling that performed it reported the repository as public. That could not be confirmed against the GitHub API from where the check ran, so it is recorded as a question rather than a fact: **confirm the setting on the repository's own settings page.** It matters because the tree carries the rider's full wardrobe, home region and usual routes, and because `deploy/proxmox-lxc.sh` copies rather than clones specifically on the grounds that the repository is private.

---
## Project instructions

### No custom instructions were set

This project was built in **Claude Code** (the desktop app's Code tab), not in a claude.ai Project, so there is no custom-instructions field to quote. Checked on disk rather than assumed:

- No `CLAUDE.md` exists in `~/Downloads/Claude code/` or any folder up to three levels below it.
- No user-level `~/.claude/CLAUDE.md` exists.
- The project memory folder (`~/.claude/projects/-Users-nielsvegter-Downloads-Claude-code/memory/`) is empty.

Nothing was invented to fill this section.

### The standing instructions the app was built from

The nearest thing to project instructions is the **`cycling-kit` skill**, which defined the advice the app turns into software — the ride-feel adjustments, the kit bands, the answer shape and the wardrobe rules. It is reproduced verbatim below. Source: `…/skills-plugin/…/skills/cycling-kit/SKILL.md` (7,596 bytes).

````markdown
---
name: cycling-kit
description: Recommends exactly which cycling clothing to wear for a specific ride, based on the location, the forecast for the ride window, and the rider's own wardrobe. Use this whenever the user asks what to wear on the bike, what kit to pack, whether they need a jacket/warmers/overshoes, whether it's too cold or too wet to ride in what they have, or what to bring on a cycling trip — including indirect phrasings like "riding to Utrecht at 7am, how cold is it going to feel?", "gravel ride tomorrow morning, bib tights or leg warmers?", or "packing the bike for two weeks in the Dordogne". Also use it when the user mentions a planned ride and the weather in the same breath, even if they don't explicitly ask for clothing advice.
---

# Cycling kit advisor

Pick kit for one specific ride, out of the clothes the rider actually owns. The whole value of this skill is specificity: "long-sleeve thermal jersey, gilet, knee warmers, mid gloves" is useful, "dress in layers" is not.

Mirror the user's language — answer in Dutch if they write Dutch, English if English.

## Workflow

### 1. Establish the ride

Needed: **where**, **when** (start time + rough duration), and **what kind of ride**. Ask only for what's genuinely missing — if they say "gravel ride tomorrow morning from home, about 3 hours", that's all three.

- "here" / "near me" / no location → `user_location_v0`
- relative times ("tomorrow", "this evening") → `user_time_v0` first
- No duration given → assume 2 hours and say so.
- No ride type given → assume the rider's usual (see `references/wardrobe.md`).

### 2. Get the forecast for the ride window, not the day

Search for an hourly forecast covering the actual hours on the bike. A day's high is useless for a 07:00 start. Pull:

- temperature at start hour and at end hour
- wind speed **and direction**, plus gusts
- precipitation probability and intensity
- cloud cover / sun
- sunrise and sunset if the ride runs near either

A ride that starts at 8°C and finishes at 17°C is a layering problem, not a temperature problem. Note both ends.

### 3. Compute ride-feel temperature

Standing-still "feels like" numbers are wrong on a bike — a rider makes their own 25–30 km/h headwind. Start from the actual air temperature and adjust:

| Factor | Adjustment |
|---|---|
| Self-generated wind, below 15°C | −3°C |
| Self-generated wind, 15°C and above | −1°C |
| Ambient wind above 15 km/h (only below 12°C) | −1°C per further 10 km/h |
| Actually getting rained on | −4°C (−6°C if air is below 10°C) |
| Full sun, low wind | +2°C |
| Dark / before sunrise / after sunset | −2°C |
| Hard pace or group ride | +2°C |
| Easy pace, family pace, café or photo stops | −2°C |
| Long descents or exposed climbs | −2°C |
| Rider runs hot | +3°C |
| Rider runs cold | −3°C |

Apply the rider's calibration from `references/wardrobe.md`. Do the arithmetic and state the result — "8°C air, feels like about 4°C on the bike" — because that number is what the rider will sanity-check against their own experience, and it's what makes the advice trustworthy rather than arbitrary.

When start and end differ by more than about 5°C, dress for the **start** and build in something removable that fits in a jersey pocket.

### 4. Pick the kit

Read `references/wardrobe.md` and choose from what's listed there. Never recommend an item the rider doesn't own — if the right answer for the conditions isn't in the wardrobe, say so plainly and give the best available substitute plus the workaround ("no waterproof gloves, so winter gloves and accept wet hands after the first hour").

Then use the bands below. They are keyed to **ride-feel** temperature, after the adjustments above. Where `wardrobe.md` gives a specific range for a specific garment, that range wins — it's calibrated to the actual item, whereas this table is a generic fallback for anything not listed there.

| Ride-feel | Core | Legs | Extremities |
|---|---|---|---|
| 25°C+ | Short-sleeve jersey, mesh base layer or none | Bib shorts | Bare hands or mitts, light socks, sunglasses, cap for sun |
| 20–25°C | SS jersey, light base layer | Bib shorts | Mitts, sunglasses |
| 15–20°C | SS jersey, light base layer | Bib shorts | Mitts; arm warmers in the pocket for the first 30 min |
| 12–15°C | SS jersey + arm warmers, base layer | Bib shorts + knee warmers | Mitts or light full gloves; gilet in pocket for descents |
| 9–12°C | LS thermal jersey, or SS + arm warmers + gilet | Knee or leg warmers | Full-finger gloves, headband if windy |
| 5–9°C | LS thermal jersey + gilet, long-sleeve base layer | Leg warmers or bib tights | Winter gloves, thermal headband, toe covers |
| 2–5°C | Winter thermal jacket + thermal base layer | Bib tights, or leg warmers doubled with knee warmers | Winter gloves, thermal cap, overshoes, thicker socks |
| −2–2°C | Winter jacket + thermal base + LS thermal jersey underneath | Bib tights (thermal) | Winter gloves, thermal cap covering ears, overshoes; flag frozen fingers and toes as the limiting factor |
| Below −2°C | Maximum layering, and be honest that the kit is at its limit | | Shorten the ride, warn about black ice, especially on shaded corners and bridge decks |

**Rain.** A hardshell over a hot rider is a sauna. Below 15°C ride-feel, or for rain lasting more than about 30 minutes, the shell wins. Above 15°C in light rain, a gilet plus getting wet is usually more comfortable, as long as the ride doesn't include a long descent. Always add: overshoes, a cap with a brim under the helmet to keep spray off glasses, and clear or light lenses.

**Wind.** Say which direction it's coming from and what that means for the route. A 25 km/h wind means planning the outbound leg into it so the ride finishes with a tailwind — a rider who does it the other way arrives home cold, tired, and underdressed for how slowly they're going. Gusts above 50 km/h on open, exposed ground (dikes, polder, coastal roads, ridgelines) are a safety point, not a comfort one — mention it, especially on gravel or with deep-section wheels.

### 5. Answer in this shape

Keep it scannable — this gets read on a phone, five minutes before leaving.

```
**[Location] · [day, time window]**
[Air temp start → end] · wind [speed, direction] · [rain %] · **feels like ~[X]°C riding**

**Wear**
- head → feet, one line each, naming actual garments

**Pocket**
- what to carry rather than wear, and when they'd put it on

**Watch for**
- one or two lines: wind direction, ice, low sun, rain timing, nothing else
```

Skip any section that has nothing worth saying. Don't pad "Watch for" with generic safety advice.

## Multi-day trips

If the ride is a trip rather than a single outing, switch to packing mode: look at the range across the whole period, then list a kit that covers the coldest likely morning and the warmest likely afternoon with the fewest garments. Call out the two or three items that would be genuinely painful to be without, and the ones that can be left home. Mountains change this — a valley at 22°C is a col at 8°C with a 40-minute descent, so pack for the descent, not the climb.

## Keeping the wardrobe current

`references/wardrobe.md` is the rider's actual inventory. If they mention new gear, a gap, or that something no longer fits, offer to update the file. If a recommendation depends on something the file doesn't cover, ask a direct question about that item rather than guessing — one question, not an inventory audit.
````

**The app has since moved past the skill.** The skill is reproduced above as the standing instruction the app was built from, and the shape of its answer — the ride-feel arithmetic, the bands, Wear / Carry / Watch for — is still what the app produces. But the app now does several things the skill does not describe: it learns a correction from rated rides and a separate one for each of hands and feet, proposes moving a garment's own range, plans the way back of a commute, scans the day for a better start, works out which way round to ride a loop, and gives a drink and fuel plan. The skill has not been updated to match. Where the two disagree, **the app is the newer thinking**; the skill remains the record of where it started.

---

## Knowledge files

Four files shaped the app. Two were attached directly during the build (`@style-preview.html`, `@weather-effect.css`); the other two are the `cycling-kit` skill and its wardrobe reference, which seeded the model and the gear library. `wardrobe.md` exists both in `~/Downloads/` and inside the skill's `references/` folder, at the same 15,397 bytes.

### `wardrobe.md`

**Purpose:** the rider's inventory and personal calibration — the source of every garment row and temperature range in the app's seeded gear library.

**Digest:** An editable inventory for a rider who runs hot (+3 °C to ride-feel) and rides road and gravel in the flat, windy Netherlands, with hillier family trips abroad. Tables list shells, jerseys, legs and extremities with maker's range, the rider's own ride-feel range, and notes — including the Gabba R versus Gabba RoS, the Shakedry's abrasion limits, and three over-layers split by wind and pockets. It sets leg bands by ride-feel, insists extremities ignore the run-hot calibration, and names two gaps: no waterproof gloves and no heavyweight base layer. Decision rules cover light rain versus pouring and the crowded 8–15 °C band, and it closes with questions still open.

### `SKILL.md` — the `cycling-kit` skill

**Purpose:** the advice method the app implements: how to establish a ride, compute ride-feel, pick kit, and phrase the answer.

**Digest:** Instructions for recommending specific garments for one ride from the rider's own wardrobe, never generic "dress in layers" advice. The workflow establishes where, when and what kind of ride, assuming two hours when unstated; it takes the forecast for the actual ride window rather than the day. It gives an adjustment table from air temperature to ride-feel — self-generated wind, ambient wind, rain, sun, dark, pace, descents, rider calibration — and generic kit bands for fallback. It adds rules for rain shells, and for starting into the wind. Answers follow a fixed phone-readable shape — Wear, Pocket, Watch for — with a packing mode for multi-day trips.

### `style-preview.html`

**Purpose:** the visual reference for the "Weather Effect" design system, adopted as the app's look.

**Digest:** A standalone preview page titled "Weather Effect — style preview" that shows the design system applied to real content rather than as a component list. It renders the oversized ride-feel readout as the page's signature; a head-to-feet Wear list and a Carry list; an "Air → ride-feel" row of adjustment chips whose sign is carried by colour; a torso garment band chart by temperature range, overlapping because the wardrobe overlaps; a year-long view titled "The Haarlem year"; and the temperature ramp itself. At 21.8 KB it loads the stylesheet's tokens and fonts, and served as the target the app's existing interface was restyled to match.

### `weather-effect.css`

**Purpose:** the stylesheet and design tokens behind the app's `styles.css`.

**Digest:** A 13.5 KB stylesheet whose brief is "an instrument, not a lifestyle app", read on a phone at 06:40 in December with cold hands — hence dark-first, with light mode for daylight and print. Section 1 defines tokens: a seven-step temperature ramp from frozen to baking that is data, not decoration; semantic signal, plus and minus colours; Barlow Condensed, IBM Plex Sans and IBM Plex Mono; a type scale and 4 px spacing; 44 px touch targets and a 3 px temperature edge. Further sections style the ride-feel readout, cards, head-to-feet kit list, adjustment chips, garment bars, controls, tables, alerts, "glove mode", responsive layout, motion and print.

---

## Decisions and patterns

### 1. How the work was done — validated working patterns

These held across the whole project and are worth carrying into any future session. They are now also written as instructions in [CLAUDE.md](CLAUDE.md).

- **Ask when a request is genuinely unclear, with recommended options first.** The favourites feature opened with three multiple-choice questions; all three recommended options were chosen. Routine choices were made and stated instead of asked.
- **Build, test, then push to GitHub** was the standing definition of done ("build it and test it and them push it to github").
- **Prove a bug before fixing it.** Write the test, run it against the *old* code and watch it fail, then fix. Used for the silent scheduled-backup failure, the favourites duplicate key, the climbing count (12 of 42 → 42 of 42), the gear-stamp overwrite, the server-side history merge, DNS rebinding, the zone verdicts, and the forecast running dry.
- **A test can encode a bug.** When the restore fix landed, one existing server test asserted the broken behaviour ("an older restore from a stale tab: merged"). It now asserts the fix. A passing suite is not proof that the assertions are right.
- **Measure, don't reason.** Claims were checked against the real thing: live Open-Meteo calls, real Podman and Docker containers, a live SSRF probe with a control, DOM measurements instead of eyeballed screenshots, contrast measured as rendered rather than computed from hex.
- **Reproduce on the old version before blaming the change.** The favourites that vanished "after an update" were reproduced on the previous version with the same port, state and browser profile — the fault predated the update, which had only changed the advice to hard-reload.
- **Check a finding before acting on it** — an external review, the scraper, the API docs, or your own earlier claim. The reviewer's X-Forwarded-For claim was confirmed against the actual nginx and Caddy configs before patching. The intervals.icu work corrected an earlier answer: the API *does* have routes.
- **Verify with the app's own functions**, not an approximation of them. An estimate of route-section heights was wrong (970 m) until rerun through `sampleRoute` itself (1,098 m).
- **Verify in the real app** on an isolated server with a scratch `STATE_DIR`, so the rider's data is never touched; remove every test ride, container, volume and config afterwards.
- **A throwaway verification script is worth keeping.** Several bugs could only be seen in the page and were each found with a Playwright script that was then discarded. Twelve of them are now `npm run test:ui`.
- **The rider's own calibration beats a maker's rating.** Stored ranges describe when *this* rider reaches for a garment; maker ranges go in the notes.
- **Report honestly:** say what was not done, not tested, or only partly fixed; name trade-offs rather than hide them in loose tolerances; correct a wrong earlier claim plainly.
- **Scope discipline:** fix what was asked; report adjacent bugs and offer them as a next step rather than silently widening a change.
- **Commit messages explain why** — the problem, the evidence, what changed downstream, and what is still open.
- **Zero dependencies** is a hard rule: no npm packages, Node ≥18 built-ins only, tests on `node:test`. The optional browser checks need Playwright but are not part of `npm test` and add no dependency.
- **Smaller commands when the app is unstable.** After repeated "permission stream closed" interruptions, large combined shell commands were split into small steps with output saved to files.

### 2. The ride-feel model

- **Ride-feel, not "feels like".** Start from air temperature at the start and adjust for what the rider is doing: self-generated wind, ambient wind, rain, sun, darkness, pace, terrain, humidity, and the rider's calibration.
- **Self-generated wind is scaled by actual speed** (`speed / 27`, clamped 0.55–1.45) and rounded to 0.5 °C. It is the *only* term speed touches, which makes speed errors exactly correctable.
- **The self-wind term ramps, it does not step.** It used to jump from −1 to −3 at exactly 15 °C, moving ride-feel 2 °C for 0.1 °C of air. Now blended from −3 to −1 across 12–18 °C. Speed correction stays exact because the air term cancels (verified, max error 0).
- **Ambient wind** only bites below 12 °C and above 15 km/h: −1 °C per further 10 km/h.
- **Rain:** −4 °C (−6 °C below 10 °C air), halved for light rain; "wet" means raining and not light.
- **Humidity:** vapour pressure sizes the penalty, relative humidity gates whether it applies (Las Vegas at 37 °C / 23 % must not read "muggy"); dew point preferred when available; capped +3 / −2; off below 10 °C; every threshold ramps. Reported to 0.1 °C because a 0.5 °C step made ride-feel tick *up* as air fell.
- **Heat-balance check:** required insulation `It ≈ 0.148 × (33 − T) ÷ MET` clo; cycling MET from the Compendium of Physical Activities (6.8 at 16–19 km/h, 12 at 26–31 km/h). Wind knocks insulation down per ISO 9920; the outermost layer governs shelter. Warm-side tolerance closes from 1.6 to 1.25 when evaporation is blocked.
- **Extremities run on the air-based number** (`extFeel`), not the run-hot-calibrated ride-feel — **plus, since `d9f0819`, their own learned correction per zone.** `handsFeel` and `feetFeel` are the numbers gloves, shoes and socks are actually chosen on; `extFeel` itself is unchanged.
- **Altitude:** lapse rate 0.65 °C per 100 m relative to model elevation; Open-Meteo's measured `freezing_level_height` warns when a summit is above or within 300 m of 0 °C.
- **Wet through before the top:** a wet climb followed by a descent is flagged as a pair; the wet base layer is a *warning*, not a model term, until the history holds evidence to size it.
- **Monotonicity is a tested invariant:** colder air must never produce a warmer ride-feel. The test now also covers ride-feel for the hands with a zone correction in play.
- **A ride is refused when the forecast runs dry.** Open-Meteo's 16-day forecast ends mid-day: on 8 November 2026 `precipitation_probability` was null from 22 Nov 16:00 and the rest from 23 Nov 02:00–04:00. `rideWindow` took `Math.max` of what was left and produced "rain −Infinity%", "NaN °C felt" and a false "colder than anything you own" alarm. It now requires the fields the model cannot do without for every hour ridden and otherwise refuses with the hour the data runs out. Where only the probability is gone, it is read from forecast rain (100 at ≥0.1 mm, else 0), as the archive path already does.

### 3. Learning from rides

- **Verdict scale:** too cold −2, a bit cold −1, right 0, a bit warm +1, too warm +2. "Too warm" means the model read *cold*.
- **Learned offset:** nothing applies before 3 rated rides; only the last 20 count; capped at ±4 °C; wet and dry rides get separate corrections once enough wet rides exist.
- **Hands and feet are rated apart** (`d9f0819`). One verdict for the whole body hid the commonest real outcome: core fine, fingers frozen — the old offset read "a bit cold" as a correction to the rider and warmed the jersey as much as the gloves. A rated ride can now carry a hands and a feet verdict on the same scale. `learnedExtremities` makes a correction per zone from those answers alone, under the same guards as the core (three answers, last twenty, ±4, speed-corrected). **The core correction never sees these answers.** A hands verdict of "about right" protects the gloves from a cold core verdict. Neck and head still read with the core verdict, having none of their own.
- **Speed errors are not blamed on the rider:** `effectiveDelta = verdictDelta − speedFeelEffect`, exact because speed touches ride-feel through one term. Worked example: assumed 24, rode 30, "a bit cold" → effective delta 0.
- **The garment ranges learn too** (`e2188cc`). `tmin`/`tmax` are the rider's calibration and the most influential numbers in the advice, yet they were set once and never revisited while the history filled with the evidence to revisit them. `calibrate.js` reads, per garment, the rated rides planned within 3 °C of one of its edges and worn with it; three rides pointing the same way, at least twice as many as say otherwise, propose moving that edge past the worst of them by a degree — at most 3 °C at a time, never below a 2 °C range. Hands, feet, socks, neck and head are judged on the extremity number, as they are chosen. **Nothing changes by itself:** the Gear tab shows "From your rides" with the rides behind each proposal; Apply is an ordinary edit, Not now dismisses it until the rides change. Applying moves the rides out of the edge zone, so a proposal does not return.
- **Rides in the middle of a range say nothing about the garment** and are left to the rider correction.
- **Model tab:** hit rate, mean signed error and mean absolute error; a mean inside two standard errors of zero is reported as noise; under 3 rated rides it says so; splits use the model's own thresholds plus forecast-versus-GPX-reconstructed; leave-one-out tests whether the correction helps against doing nothing, and names the trade when it lowers the average miss while calling fewer rides right. It still measures the core verdict only.

### 4. Planning the whole ride, not just the start

- **A GPX checks the kit along the whole ride:** each leg gets its own position, elevation, heading and clock time (gradient-adjusted speed); one forecast call covers every leg.
- **Without a route, a long ride is cut into hours** (`fb65ce0`). Rides of three hours or more become hourly stretches at the start point, run through the same leg analysis a route gets. When the kit changes, a "Through the ride" card gives the packing plan with times; otherwise nothing is added.
- **The packing plan had to work both ways round.** It was written for a route that climbs into the cold and read backwards on a morning that warms — putting leg warmers *on* at 10 °C at 09:00 on a ride that started at 3 °C. A carried layer is now wanted on every leg at least as cold as the warmest leg it was picked for, so it goes on at the first such leg and comes off after the last, whichever way the ride runs.
- **Route packing plan:** unchangeable layers (base, jersey, tights) are chosen for the *warmest* leg; the cold end is covered by pocket items with the kilometre and clock time each goes on; the plan is re-run through the heat balance. Shedding is only suggested into warmth.
- **Route verdicts compare what you'd put on or take off**, not garment names — two near-identical jerseys swapping over one degree is a tie-break, not a change.
- **Route legs must be read with the learned corrections.** The Go handler worked them out before the corrections were put into `opts`, so every leg ignored them: with four rides rated −2 the headline read 6 ° while the legs read 8 8 11 11. Now 6 6 9 9, and the hands and feet corrections reach the legs too.
- **The way back of a commute** (`972065e`). A ride to work at 07:00 and 3 °C and the ride home at 16:00 and 12 ° need different things, and the evening question is what to put in the bag. An optional "Back at" time works the same ride out again later the same day from the forecast already fetched, with its own learned correction. `returnPlan` compares the two outfits slot by slot: a garment worn in the morning that still covers the way back's number is worn both ways even if a fresh pick differs; where it does not, the return's pick goes in the bag and the morning's is stowed. Rain-only items and eyewear are matched by name, because they follow weather and light — the first real run had sunglasses "both ways" on a ride home in the dark. The way back gets its own History entry.
- **Best time to go** (`4f68fa7`). The forecast already covers the day, but only the typed start was read. `bestStarts` runs every whole-hour start from 05:00 to the last one home by 22:00 through `rideWindow` and the real `rideFeel`, costing rain and its likelihood, ride-feel below 12 or above 24, wind above 15 km/h, gusts above 45, and the share in the dark. Every term ramps, and a test checks neighbouring inputs give neighbouring costs. The weights are a judgement (a millimetre of rain is about five degrees colder) and only *order* the starts; the kit is still for the chosen start. A start is offered when it is at least half a point better. Only the start point is scanned, not a loaded route's legs.
- **Which way round to ride a loop** (`d8dd708`). "Set off towards the WSW" is the right rule in the wrong unit for a loop. The first version compared mean headwind over each half, and a test on a square loop showed why that can never decide: **on a closed loop in a steady wind the total headwind is the same either way**, and reversing maps the first half onto the second with the sign flipped, so any linear weighting comes out equal. What the direction changes is the *order*. The comparison therefore reads the ends — the mean headwind over the last third decides, the first third is reported in exchange, and under 5 km/h it says the direction makes little difference. `reverseLegs` keeps the positions, turns the headings, flips the gradients and times them from the same start, taking each reversed leg's wind from the forward leg's forecast block at its own clock time, so no extra request is made.
- **Fuel and drink** (`53aeb83`). Drinking is a weather question, so it belongs here; how much to eat depends on how long and how hard, which only the training planner knows, so that is handed over. `fuelPlan` gives drink per hour and in total (750 ml bottles, refill time beyond two), electrolyte yes/no, and carbohydrate per hour and in total. Fluid ramps with the warmest riding hour, effort and the model's own evaporation term; carbs ramp with duration times effort. No steps: tests sweep temperature and duration and fail on a jump.

### 5. Weather data

- **Open-Meteo, keyless, for everything:** forecast, geocoding, ensemble, air quality (pollen), archive.
- **`best_match` is already the best local model:** matched KNMI HARMONIE on 48 of 48 hours for Utrecht, so there was no better model to switch to.
- **ECMWF 51-member ensemble** replaced a three-model comparison: "9 of 51 members have rain" is actionable; global.
- **Quarter-hourly rain** (`minutely_15`) gives the start time to the 15 minutes where available, falling back to the hour.
- **Pollen** mentioned from 20 grains/m³.
- **Optional feeds can never cost the forecast:** ensemble, pollen, the comparison, the best-start scan and the through-the-ride plan are each wrapped so a failure removes one line or one card and nothing else.
- **Every answer is kept for a quarter of an hour** (`d4b506d`). Each "Read the weather" asked for the same 16 days again even when only the start time had changed, and the free service's request limit is what produced the earlier 429s. `openMeteoJSON` now keys answers by URL for 15 minutes: two requests for the same URL share one fetch, a refused request is never kept, each caller gets its own copy (`structuredClone`), and at most 40 answers are held, oldest out first. Measured live: 1.3 s and three requests, then 410 ms and 58 ms with none.
- **The last forecast survives losing the network** (`e9fb8c9`). When the network fails outright, a kept answer up to 36 hours old is used and marked `offlineFrom`; the page says "No connection, so this is the forecast kept from Sun 10:39". A refusal such as a 429 is *not* papered over, a stand-in is never memory-cached, and a full browser drops the spare forecast before anything else.
- **Open-Meteo's refusals are quoted, not swallowed.** Every non-OK answer used to read "couldn't reach". `openMeteoMessage` names the service, says a 429 is the request limit, and quotes the reason cut to 200 characters — escaped, since it carries text from outside.
- **Wind direction averages on the unit circle** (a naive mean of 350° and 10° gives 180°). **`angleGap` fixed** after it returned 180° for identical bearings.
- **Archive API for past rides** serves data up to yesterday, but has no `precipitation_probability` or `freezing_level_height`; probability is filled from measured precipitation.

### 6. intervals.icu

Added in `ac00e3d`. Learning needs rated rides with their measured speed, and getting the measurement in meant attaching a GPX by hand per ride, which rarely happened. The rider records on a Wahoo that syncs to intervals.icu and plans there, so the data was already in one place with an API.

- **The key lives only in `INTERVALS_API_KEY`** on the server. It is never sent to the browser, written to state or a backup, or logged. `/api/intervals/{status,rides,ride-gpx,planned,routes,route,comment}` answer with the app's own fields, not intervals.icu's objects.
- **Outbound requests go through `checkedTarget` and a pinned connection** like every other outbound request, with Basic auth as `API_KEY`, a browser user agent (intervals.icu sits behind Cloudflare), answers capped at 8 MB, its own 60/min bucket, and ids and dates validated before anything is asked. 401/403, 429 with `Retry-After`, and 404 reach the page in words.
- **The transport is replaceable** (`setIcuTransport`), so tests answer for intervals.icu and a harness can route through a proxy.
- **Import** pulls outdoor rides with GPS since the last import; one within 90 minutes of a ride planned here becomes its recording, the rest are added with archive weather. Already-imported ids are skipped, at most 20 per press, and the window only moves on once nothing failed.
- **A rating is written back** as a comment on the activity once it has stood 20 seconds, and only if it changed.
- **Planned workouts** for the next seven days fill the Ride tab through the same handoff channel Fietscoach uses, with effort derived from training load per hour.
- **Routes intervals.icu found in repeated rides become favourites**, and sort above the rest on the Favourites tab (`0e69f5b`) — they are the routes actually ridden again, so the likeliest to be ridden again.
- **`icuId`, `icuSentAt` and `icuRouteId` are normalised**, so sync and backups keep them.
- **Nothing shows without a key.** `/api/intervals/status` reports whether one is configured.

### 7. Offline and installable

- **Why:** the app is read in two places it handled badly — the evening before, when the kit is laid out, and a garage or stairwell at 06:40 with no signal, where the page did not even load.
- **`sw.js` is network-first, always.** A cache-first worker would keep serving last month's scripts after an update — the failure `INSTALL.md` already warns about with proxies — so the cache is a stand-in for a missing network and never a shortcut past a present one. An update lands on the first load with a connection, exactly as it does without a worker.
- **Only the app's own files.** The API is live or nothing; Open-Meteo answers are kept by the app itself with the time they are from; fonts and map tiles fall back on their own.
- **Registered by `pwa.js` on HTTPS or localhost only**, since browsers allow a worker nowhere else. Where it cannot be registered the app works exactly as before, online.
- **`manifest.webmanifest` and icons** rendered from `logo.js`'s own drawing (192, 512, maskable 512 with the mark in the safe zone, 180 for iOS). The server gained the png and webmanifest MIME types; `.json` stays refused, which is why the manifest uses `.webmanifest`.
- **A usual start for a favourite** (`usualTime`, normalised so it syncs): the button reads "Ride tomorrow 08:00", or "today" while there is half an hour to go, and fills in date and time with the route, surface and speed. It still stops short of fetching, as Ride now always has.

### 8. Gear library

- **Seeded inventory in `gear.js`:** 41 items across 13 slots (base, mid, shell, vest, arms, legs, legextra, hands, socks, feet, neck, head, eyes). Each item carries brand, model, slot, `tmin`/`tmax` (ride-feel), clo, wind (0–1), water (0–1), short/pack/rainOnly/off flags, and a note on what it is for and when it is the wrong call.
- **Legs:** a warmer is only offered below the bib shorts' `tmin` (14 °C), so knee warmers are advised at 11–13 °C rather than their stated 11–16 — two of the rider's own numbers overlapping, left as the rider's call. Ladder verified: bare legs → knee warmers at 13 → leg warmers at 11 → winter tights at 7.
- **Eyewear is chosen by light, not temperature.** Clear lenses (`rainOnly`) when raining or `dark ≥ 0.4`; the tinted Oakley Sutro Lite otherwise. Exactly one pair, verified across noon, overcast, dusk, night, drizzle and heavy rain.
- **Rain-only items** (brimmed cap, over-trousers, clear lenses) are selected by weather in any slot, worn over what is already on.
- **The lookup service is a starting point, not an authority.** It fetches up to three manufacturer or review pages and infers clo, wind and water with frequency scoring. Lessons that shaped it: "Shakedry" in a sidebar once made the Perfetto waterproof; "thermal" inflated the Espresso Thermal to 0.22 clo; `/\bshorts?\b/` matched "short sleeve". Calibrated to a mean error of 0.016 clo / 1.4 °C against the seed.
- **The seed now has versions** (`419708f`). A saved gear list wins over the seed and `loadGear()` never read the seed again, so a corrected or added garment reached only fresh installs and Reset — which throws away the rider's edits. `GEAR_SEED_CHANGES` lists corrections by version: an added garment arrives once, skipped if one with the same brand and model is already there; an updated field moves **only while it still holds the seed's old value** (`from`), so a number the rider edited, a renamed garment, or one removed after the upgrade is left alone. The version is kept per browser, and the upgrade writes storage directly rather than through `saveGear`, so it does not move the sync stamp. Version 1 is today's seed and the change list ships empty. **Every seed edit needs a matching entry, or it reaches only new installs and Reset.**
- **Gear page design:** Brand and Model split; Slot renamed Type; columns sortable and filterable with descriptions; a 5 °C-scaled range bar that prints its range; double-click to edit; In/Out toggle instead of a tick box (with All In / All Out for trip packing); clo, wind, water and flags in SS / PACK / RAIN badges with a click-to-open detail row. A save made behind an active filter clears the filter and says so.

### 9. Routes and GPX

- **Leg count follows climbing as well as distance:** `max(distance / 10 km, ascent / 150 m, 4)`, capped at 12 — distance alone smoothed an 1,850 m col to 1,659 m.
- **Climbing sets `pace: "hard"`; only descending sets `terrain: "exposed"`.** Leg gradient comes from the leg's endpoints by distance, not whichever points fell inside it.
- **Headwind component** = `wind × cos(windFrom − heading)`. A map (OSM tiles plus an SVG overlay) shows the route and wind so the rider knows which way to set off.
- **Climbing is measured on the shape of the road** (`fea1ba8`). The old per-point `> 1 m` count read a clean one-second recording of a 150 m climb as **0 m** and a noisy GPS recording as **365 m**. Now: elevation binned at 20 m along distance, gaps interpolated, smoothed over 100 m (widened up to 400 m for noisy dense tracks, with noise measured from the track's own second differences), and climbing counted between turning points with 2 m hysteresis. On a 34 km recorded col ride: 0 → 822 m (truly 825), highest section 906 → 1,098 m — about 1.2 °C colder at the col. **Trade-off:** 8 m bridges under ±3 m GPS noise read 26–34 m of a true 48; never more than the road climbed.
- **Tracks are thinned for storage** (`simplifyTrack`): about one point per 50 m, never more than 2,500, always keeping start, finish, highest and lowest points.

### 10. Favourites

- Routes ridden again, added from GPX files (several at once), from intervals.icu, or with **Save as favourite** after loading a route.
- **Ride now fills in and stops:** route, start point, distance, surface and speed, then switches to the Ride tab. Date and start time are left to the rider unless the favourite has a usual time; the forecast is not fetched automatically.
- **Ride now always moves the start point** to the route's own start, and **clears any leftover duration** — an old "3 h" would override the favourite's speed (20.7 km/h instead of the recorded 15.4).
- **A favourite remembers surface and speed.** A recorded ride brings its average speed from the full-resolution timestamps; a planned route keeps a speed the rider typed, or none — never the Ride tab's own guess.
- **Stored packed** as `[lat, lon, ele]`, thinned; a 677 KB recording and a second route took 43 KB together.
- **Duplicates are keyed on the thinned track** (start, finish, length to 0.1 km); a route loaded by a favourite is recognised by its id. The first version keyed raw and thinned tracks differently and would have offered "Save as favourite" forever.
- **Storage refuses loudly** when the browser is full rather than dropping a favourite silently.

### 11. Sync, storage and backups

- **Local-first sync.** `localStorage` is the working copy, so the app answers at 06:40 on bad signal; the server is a sync point. Writes land locally first and push afterwards (1.2 s debounce, `sendBeacon` on page hide). With no server the app behaves as a static page.
- **The synced document carries a schema version** (`ea43e8c`). Normalising field by field absorbs *added* fields, but nothing could tell a document whose fields had changed **meaning**: an old page would read it wrongly and push its own shape back over it, and a backup from a newer version would restore half-understood. The document now carries `schema` (1; no number means 1). `sync.js` and `server.js` hold the same constant and a test keeps them equal. A page that pulls a newer schema reads nothing, pushes nothing, and says to reload. The server answers 409 to a write newer than it understands, and to an older one over a newer store, and refuses to restore a backup from a newer version. **Nothing migrates yet: when the number is raised, the migration goes in `mergeIncoming`, before anything is read.**
- **A missing gear stamp counts as older than any** (`92fb1ab`), in the browser and on the server. Two failures came from this: a browser holding only the seed overwrote a built list on its first push, and a stale tab pushed day-old gear and erased a newer list from another device. `hasStoredGear()` tells a seed from a stored list; `keepNewerLists()` keeps the stored list when the incoming stamp is older or missing, while the rest of the write still lands.
- **The server merges history ride by ride** (`375297a`), with the browser's rule moved into one function (`rideWins`, copied in `server.js`, with a test checking the two agree on nine cases): a rated copy beats an unrated one, the newer rating stands, a copy with a recorded ride attached beats one without, and two unrated copies take the incoming one so a re-run's numbers land.
- **Deletions travel as tombstones.** A merge of lists cannot see a deletion, so `deleteRide` and `clearHistory` leave tombstones (id and time, bounded to 500) that travel with the history and are applied on both sides. A ride rated after its deletion is kept, and planning the same ride again lifts the tombstone.
- **A restore stays restored** (`7e87147`). `replaceHistory` clears tombstones and stamps `historyReplacedAt`, but the restore could still be undone two ways: another device pulled the restored history, merged it with its own and pushed the removed rides back; or a device that had not pulled yet pushed its old rides. The browser now adopts a restore whose stamp is newer than its own, keeping only rides it saved after the restore; the server, given an older restore stamp, applies updates to rides it has and adds rides saved after the restore, but not rides from before it.
- **The page is told when the server kept something back** (`ba59f97`). A PUT answers with `kept` and `historyChanged`; when either is set, `syncPush` fetches the server's document at once, merges it as a pull would, re-renders, and says "Another device had newer gear and rides; this page shows them now." The merge does not push again, so it cannot loop.
- **Server state** is one `state.json` in `STATE_DIR`, written temp-file-then-rename, with `state.prev.json` kept; 4 MB cap. Never inside a read-only app directory under systemd.
- **Backup tab:** dated JSON versions in an envelope; `BACKUP_DIR` defaults to `backups/` inside `STATE_DIR`; schedule kept by the server, off until turned on; retention is a plain newest-N count; a run with nothing changed writes nothing; restore *replaces* (import merges) and takes a pre-restore copy first; backup actions have their own 60/minute limit.
- **Backups outside a Docker container** need a host folder owned by `1000:1000` *and* the `:Z` mount flag on SELinux hosts — tested: root-owned fails with or without `:Z`; uid 1000 fails without `:Z` where SELinux is on. Rootless Podman uses `:Z,U`. The image creates `/backups` owned by `node`.
- **Scheduled backup failures are no longer silent.** A bare catch used to swallow them; now they are logged once (and again only if the reason changes), shown in red on the Backup tab, retried every 5 minutes, and recovery is logged.

### 12. Security

- **Static allow-list (`isServable`):** only browser file types (`html css js svg ico png jpe?g webp woff2? webmanifest`); dotfiles, `deploy/`, `node_modules`, `backups/`, `ui-test/`, `server.js`, `package.json`, `package-lock.json` and `Dockerfile` refused, and every `.md` and `.json` by the extension list. The server once served `/.git/config` with a 200 — fixed.
- **SSRF closed in the lookup service:** every destination resolved and refused if loopback, private, link-local (incl. `169.254.169.254`), carrier NAT, multicast or reserved, in v4, v6 and v4-mapped v6; redirects followed by hand and re-checked each hop; only ports 80/443.
- **DNS rebinding closed** (`d50811d`). `checkedURL` resolved a name, refused it if any answer was internal, then handed the URL to `fetch`, **which resolved the name again on its own** — a name answering a public address to the check and 127.0.0.1 to the second lookup passed and landed inside. Proven first: a test played such a name against a loopback server holding a secret, and the old code returned the secret. `get()` now uses `http(s).request` with a lookup function that only answers with the addresses `checkedTarget` passed, in both shapes Node asks in, so the connection never reaches DNS. TLS still verifies against the hostname. Pages are capped at 3 MB and no `accept-encoding` is sent, so bodies arrive as plain text.
- **Rate-limit bypass closed:** the client IP is read `TRUST_PROXY_HOPS` entries from the *end* of `X-Forwarded-For`, and the header is ignored unless the connection came from loopback.
- **Writes require same origin:** a PUT/POST with a foreign `Origin` is refused. Every route that writes goes through the one `sameOrigin` function, so a route added later cannot quietly skip it.
- **The API has no authentication of its own, by design** — expose it only behind proxy auth (Cloudflare Access, basic auth) or not at all. **See the open item in §16: intervals.icu made this a larger claim than it was.**
- **Backup names are checked twice** — against the pattern the server writes and against the directory listing.
- **XSS hygiene:** all rendered user text goes through `escHtml` or `textContent`. Gear names and notes were going in raw until `82523d1`, as were the Carry names; Open-Meteo's quoted refusal is escaped because it carries text from outside.

### 13. Interface and design

- **The Weather Effect design system:** dark-first instrument look, the seven-step temperature ramp as data, a temperature edge on cards, Barlow Condensed / IBM Plex Sans / IBM Plex Mono, near-square corners, 44 px targets, and a **glove mode** for winter.
- **Colour as text needed its own inks** (`82523d1`). The ride-feel figure, leg figures and History's "felt" are drawn in the band's colour, and on the light ground cool, mild, warm and hot measured **2.0–2.6:1** — nearly every ride. Each band now has an ink: same hue, darkened in light mode (warm `#C9A03F` → `#836413`) and lightened where needed in dark. Every ink clears 4.5:1 on `bg`, `surface` and `surface-2` in its theme. Bars and edges keep the ramp.
- **The warning red was the baking colour** — `#C8452C` against `#C85A2B`, four units apart in OKLab. Now a crimson per theme, `#F95C8F` dark and `#BE3265` light.
- **Controls are neutral.** With no reading, `--temp` defaulted to mild khaki and painted every primary button, selected choice and tab underline — the app's most-seen colour was a temperature it was not reporting.
- **Cold and baking share a lightness**, so they print as the same grey. The gear range bars were the one place colour carried a value alone; they now print their range.
- **The logo is a gauge:** seven arcs in ramp order over 270°, open at the bottom, needle on "warm". The old left-to-right gradient on a full ring put colours by position, so clockwise from the top it read warm, baking, hot, mild, cold, frozen, cool — it never drew the seven bands it was built around. `logo.js` draws both the header mark and the tab icon from one geometry, replacing two hand-written copies that had drifted.
- **The answer comes first** (`6935cb7`): the number, Wear, Carry, then the warnings — including a one-line "this kit doesn't hold for the whole route" beside the kit — then the hours, the wind and the route. The warnings used to sit several screens down, after the map.
- **The scale under the ride-feel figure was mislabelled.** The ramp runs −5 to 30 but the labels were spread evenly, so "25" sat where 30 is. Now placed by the same `rampPos` as the marker; measured in the browser at 0 / 28.6 / 57.1 / 85.7 %.
- **Glove mode now reaches the smallest text:** 27 font sizes were fixed at 9–12 px; two tokens (`--step--2`, `--step--3`) make them scale.
- **The compass rose is gone** — the map already shows the wind against the real roads.
- **Standing preferences fold under Settings**, whose closed line still says what they are set to. Tab intros cut to one line; what they explained moved to the empty states.
- **Wear notes are one line until tapped.** Showing every garment's full note made the card a screen tall and pushed Carry and the warnings down.
- **Status messages have `role=status`** on Ride, History, Gear and Backup, so screen readers announce them.
- **Moving Model and Backup out of the tab row was built and reverted** at the rider's request — he looked for them and could not find them. All six tabs stay in their original order.
- **`render()` is one builder per card** (`c332a1b`): `readoutCard`, `wearCard`, `carryCard`, `hoursCard`, `routeFlag`, `warningsList`, `windCard`, `routeCard`, `feelSection`, `heatBalanceCard`, `scaleCard`. The bodies were moved, not rewritten — the `#out` markup is identical once whitespace is collapsed, and a full-page screenshot of the route case is byte-equal.
- **A screen must draw itself when the app opens on it** (`b3c74dd`). `gearui.js` ends with the first `showScreen`, and it loads before `favouritesui.js`, `scorecardui.js` and `backupui.js` — so for those three the draw function did not exist yet and the screen stayed empty. Reported as "favourites gone after an update"; the update had only changed the advice to hard-reload, and the fault reproduced on the previous version. `showScreen` is now called again on `DOMContentLoaded`.
- **Chip rows only sync to settings when they name one** (`[data-group]`), after `syncPills` was found clearing the History filter.

### 14. Testing

- **`node:test`, zero dependencies,** run with `npm test` → `node --test`. The directory form `node --test test/` fails on Node 26.
- **328 tests across 69 suites** in 16 files: `backup`, `calibrate`, `climbing`, `design`, `favourites`, `fuel`, `gearseed`, `intervals`, `model`, `rebinding`, `return`, `ridewindow`, `scorecard`, `security`, `sync`, `zones`.
- **One test is skipped:** the chmod test, which cannot restrict root.
- **The suite is green without a network.** "URL check keeps ordinary product pages" used to resolve `gorewear.com` for real and failed wherever there is no resolver; DNS is now stubbed and restored, with two cases the stub makes possible.
- **Optional browser checks: `npm run test:ui`** (`8522df9`). Twelve checks in `ui-test/run.js`, each one a bug that could only be seen in the page: a reading renders whole with no NaN, Infinity or undefined; a ride past the forecast is refused in words; route legs move with the learned correction; a long ride without a route gets a plan through the hours; the way back lists the bag; garment suggestions appear from rated rides; a stale tab cannot drop a ride another device added; the app opens and reads offline and says the forecast is a kept one; intervals.icu import matches a planned ride; favourites draw on reload; Model and Backup draw when opened directly; no sideways scroll at 390 px. It starts the server on a spare port with a temporary `STATE_DIR`, serves a fixed forecast instead of Open-Meteo, and removes everything afterwards. It needs Playwright with Chromium and exits 0 where that is missing.
- **Every UI check starts from an empty server** (`e964fed`). They share one scratch server, and rides saved by one check reached the next through sync and could win the merge on the same id.
- **The harness must run against old versions.** Five of nine failures against an older build were the harness's own fault — that page has no "Back at" field, so every reading stopped while filling it in. It now fills the field only where the page has it.
- **Browser scripts are loaded into tests with `vm.runInThisContext`**, in `index.html` order; `localStorage` is faked in memory where needed.
- **`parseGPX` needs a DOM** (`DOMParser`) and is exercised in the browser; everything downstream of it is tested in Node.
- **`server.js` exports its internals and only listens when run directly,** so tests bind nothing and write to temporary directories.
- **Every regression test was confirmed to fail against the old code** before being trusted.

### 15. Deployment and updating

- **Recommended stack:** Caddy + systemd (automatic HTTPS). Alternatives documented: nginx (+ certbot), Nginx Proxy Manager, Cloudflare Tunnel (no open port), Docker, Podman with a Quadlet unit, Proxmox LXC, static hosting without Node (the lookup falls back to in-browser inference).
- **systemd:** code stays root-owned in `/opt` and read-only to the service; `StateDirectory=` gives `/var/lib/cycling-weather-matrix`. Do not `chown` the checkout, or `sudo git pull` fails with "dubious ownership".
- **Proxmox LXC** (`INSTALL-PROXMOX.md`, `af36677`): two defaults break the shipped unit, both found by running it in Debian 12 and 13 containers. `ProtectSystem=strict` needs mount namespaces, which an unprivileged container only provides with `nesting=1`; and a host-mounted backup folder is read-only under it, so `Back up now` fails with EROFS without `ReadWritePaths=`. Debian's own `nodejs` package is enough. A proxy in another container shares one rate-limit bucket, because `X-Forwarded-For` is only trusted from loopback. `deploy/proxmox-lxc.sh` (`e075162`) runs the guide's steps 1–5 as one command; it **copies rather than clones**, because a token in a clone URL travels with `.git`.
- **Docker/Podman: replace the container, never just restart it** — a restart keeps running the old image (proven with a marker file). State lives in the `cwem-state` volume at `/state`; bind to `127.0.0.1`.
- **`deploy/update-docker.sh`** (`db804ee`) does the five-command update with both traps covered. It refuses on local changes, and refuses *before changing anything* when the running container mounts something the new settings leave out; shows the incoming commits, keeps the current image as `:previous`, builds while the old container still serves, replaces it, then compares every file the browser loads against the checkout. If the app does not answer within a minute it rolls back on its own. `--rollback` and `--dry-run` as well. Two faults the test runs found are fixed in it: comparing `model.js` alone cannot prove an update that did not touch it, and after a failed update `:latest` still named the broken image.
- **Prove an update landed** by comparing **every file the browser loads** with the checkout — not `model.js` alone.
- **Static deploys copy with an allow-list rsync** (`*.js`, `index.html`, `styles.css`, the manifest and icons), so `.git` never reaches a web root.
- **Proxies send `Cache-Control: no-cache`** so new HTML is never served against week-old scripts.
- **Environment knobs:** `PORT`, `HOST`, `STATE_DIR`, `BACKUP_DIR`, `LOOKUP_RATE` (12/min), `BACKUP_RATE` (60/min), `TRUST_PROXY_HOPS` (1), `INTERVALS_API_KEY`, `INTERVALS_ATHLETE_ID`.

### 16. File map

| File | Role |
|---|---|
| `index.html` | Six screens: ride, favourites, history, model, gear, backup |
| `model.js` | Ride-feel, heat balance, outfit selection, `returnPlan`, `scaleMarkup` |
| `gear.js` | Seeded inventory, slots, storage, `GEAR_SEED_CHANGES` |
| `calibrate.js` | Garment range proposals from rated rides |
| `insulation.js` | Garment inference engine (browser and Node) |
| `feedback.js` | Ratings into a temperature correction, core and per zone |
| `fuel.js` | Drink and carbohydrate plan; the Fietscoach handoff |
| `server.js` | Static files, `/api/lookup`, `/api/state`, `/api/intervals/*`, backups, scheduler |
| `app.js` | Forecast, archive, form wiring, route loading, one builder per card |
| `ridewindow.js` | `rideWindow`, and the best start across the day |
| `gpx.js` | Parsing, thinning, climbing, leg sampling, headwind, lapse rate, `reverseLegs` |
| `history.js` / `historyui.js` | Ride records, tombstones, `rideWins`; the History screen |
| `scorecard.js` / `scorecardui.js` | The Model screen |
| `favourites.js` / `favouritesui.js` | Favourites storage and screen, Ride now, Save as favourite |
| `intervals.js` / `intervalsui.js` | intervals.icu import, write-back, planned workouts, routes |
| `sync.js` | Local-first sync of gear, history and favourites; schema version |
| `backupui.js` | Backup screen: versions, restore, schedule |
| `gearui.js` | Gear screen, tab switching, `showScreen` |
| `map.js` / `weather.js` | Map projection and overlay; sky icons, Beaufort, compass, the 15-minute cache |
| `logo.js` | The gauge mark and the tab icon, from one geometry |
| `pwa.js` / `sw.js` / `manifest.webmanifest` / `icons/` | Installable, opens offline |
| `styles.css` | Design system plus app chrome |
| `README.md` / `INSTALL.md` / `INSTALL-PROXMOX.md` / `deploy/` | What it does, how to run it, proxy, systemd, Proxmox and update scripts |
| `CLAUDE.md` | Working agreements for this repository |
| `test/` (16 files) | `npm test` |
| `ui-test/run.js` | `npm run test:ui`, optional browser checks |

### 17. Known limitations and open items

**Security**

- **The intervals.icu write is reachable without a browser.** `sameOrigin()` deliberately passes when the `Origin` header is absent — correct for `sendBeacon`, but `curl` sends no Origin either. Probed on an isolated server on 31 December 2026: a POST to `/api/intervals/comment` with a foreign Origin is refused with 403, while the same POST with **no** Origin header passes the gate and reaches the key check (503 there only because no key was set). On an instance with `INTERVALS_API_KEY` configured, anyone who can reach the server can write a comment to the rider's intervals.icu account. This is consistent with "the API has no authentication of its own, by design", but that design note was written when an exposed instance leaked local data; this is a write path into an external account. Either require a shared secret on `/api/intervals/*`, or treat an absent Origin as untrusted for that route alone.
- **Repository visibility** — see the note at the top of this document.

**Model and advice**

- **Two garments worn together near both their edges** each get a range proposal from the same rides. The app does not guess which one was too much. Stated in the README.
- **The scorecard measures the core verdict only**; neck and head read with the core verdict, having none of their own.
- **Wet base layer** is a warning, not a model term.
- **Knee warmers are advised only at 11–13 °C** because the shorts claim 14 — the rider's call whether to raise the shorts' `tmin`.
- **Only the start point is scanned** for a better start, not a loaded route's legs.
- **Small bumps under poor GPS read short** (the climbing smoothing trade-off).
- **GPX-added ride places** use the track name, not a real place name.

**Interface**

- **"Back at" is not saved between rides**, so a weekend ride never inherits it; and **a favourite cannot carry a usual return time** yet, only a usual start.

**Not tested**

- **The live intervals.icu account.** The key available in the build environment got 401, and that sandbox reached intervals.icu only through its proxy, so the server's own connection was never exercised end to end.
- **`deploy/proxmox-lxc.sh` on a real Proxmox host.** Checked with ShellCheck and end to end against recording stand-ins for `pct`, `pveam` and `pvesh`.
- **`deploy/update-docker.sh` with Podman.** Tested against real Docker containers.
- **Rootless Podman backup mounts** (`:Z,U`) follow Podman's documentation.

**Maintainability**

- **`app.js` (1,449 lines) and `server.js` (1,231 lines)** are the two files a change is most likely to go wrong in. `server.js` now carries static serving, state sync, backups, the scheduler, the lookup proxy and the intervals proxy. `render()` has already been split; these have not.
- **Nothing migrates on a schema change yet.** The hook exists in `mergeIncoming`; the first real migration will prove it.

**Done since the first edition of this record** (all were listed here as open): the `render()` split; gear seed versions; a missing gear stamp counting as older than any; DNS rebinding; the best-start scan; server-side history merge, so a stale tab can no longer drop rides another device added; and the page being told when the server kept something back.

### 18. Commit timeline

| Date | Commit | Change |
|---|---|---|
| 2026-08-13 | `403edf3` | Cycling weather effect matrix |
| 2026-08-13 | `c33c17b` | Add install instructions and harden for standalone deployment |
| 2026-08-14 | `cf28c61` | Adopt the Weather Effect design system |
| 2026-08-14 | `2b10363` | Add the hours ahead, sky icons, Beaufort and a bearing to set off on |
| 2026-08-14 | `61e7614` | Drop the hour-by-hour table, and make gear inclusion an explicit toggle |
| 2026-08-14 | `79c06d6` | Split gear into brand and model, and give every column a description, a sort and a filter |
| 2026-08-14 | `f86963b` | Fix gear saved behind an active filter vanishing without a word |
| 2026-08-14 | `765b362` | Widen the gear screen, and stop column controls reading as the next column's |
| 2026-08-14 | `c1c8dcb` | Rename Slot to Type, realign the headings, and put a scale on the range |
| 2026-08-14 | `8aaa741` | Double-click a row to edit it, and scroll the editor into view |
| 2026-08-14 | `a2058f9` | Check the kit against a GPX route, not just the start point |
| 2026-08-14 | `383850a` | Say what to bring when one outfit won't cover the route |
| 2026-08-14 | `b69aefb` | Review the gear list against the makers, and write a note for every item |
| 2026-08-14 | `b31dcc5` | A mark for the app: the ramp wrapped into a wheel |
| 2026-08-16 | `09595f0` | Enter an average speed, and put the bearing on a map |
| 2026-08-22 | `d7d3676` | Document updating, and stop the proxy caching scripts for a week |
| 2026-08-22 | `2c176b8` | Add a Podman route, and stop the server handing out its own .git |
| 2026-09-01 | `e2f557f` | Add Nginx Proxy Manager and Cloudflare Tunnel as proxy alternatives |
| 2026-09-01 | `99bb420` | Ask three more models whether they agree |
| 2026-09-01 | `d197a84` | Learn from the ride, and use four free feeds that were sitting there |
| 2026-09-01 | `b269887` | Keep a ride history, and ask for feedback at a time you can answer |
| 2026-09-01 | `48a0442` | Export and import the ride history |
| 2026-09-01 | `0bf103d` | Rate rides only in History, and put History next to Ride |
| 2026-09-01 | `e1a68a8` | Attach a recorded ride, and stop blaming the rider for a bad speed guess |
| 2026-09-02 | `70bcaed` | Sync gear and rides to the server, local-first |
| 2026-09-02 | `985a206` | Fill the gaps in the gear library, and give the neck a slot |
| 2026-09-02 | `b222308` | Three gaiters, socks, named gloves, and an honest rain-trouser rating |
| 2026-09-02 | `6bb634d` | Name the sunglasses, knee warmers and leg warmers |
| 2026-09-02 | `b47b709` | Knee warmers are the C3 Windstopper |
| 2026-09-02 | `bb59d41` | Ramp the self-wind term instead of stepping it at 15C |
| 2026-09-02 | `8f5ead9` | Fix the update paths that silently did nothing |
| 2026-09-02 | `c2dd0a3` | Add a ride from a GPX file, and rate it |
| 2026-09-08 | `46ef76b` | Close the SSRF and the rate-limit bypass, and add tests |
| 2026-09-08 | `6543020` | Weigh the humidity, and say when you'll be wet through |
| 2026-09-08 | `70ca31d` | Let the form rows line up, and stop a span inventing a column |
| 2026-09-09 | `2990c65` | Ask the model how it is actually doing |
| 2026-09-09 | `26c74ef` | Keep dated backups somewhere an update cannot reach |
| 2026-09-09 | `cfe31e6` | Give the gear screen the same width as every other one |
| 2026-09-11 | `7d1661b` | Keep backups in a host folder, and stop scheduled failures hiding |
| 2026-09-11 | `a6145cd` | Add a Favourites tab: keep routes, and put one on the Ride tab |
| 2026-09-15 | `fea1ba8` | Measure climbing on the shape of the road, not point to point |
| 2026-09-17 | `74a8c8b` | Add PROJECT.md: a record of how and why the app was built |
| 2026-09-17 | `ba1bd5a` | Add CLAUDE.md: the working agreements for this repo |
| 2026-09-18 | `6935cb7` | Put the answer first, and fix what the interface got wrong |
| 2026-09-18 | `6edcf0a` | README: the wind card no longer has a compass rose |
| 2026-09-18 | `82523d1` | Readable colour in both themes, a gauge for a logo, shorter Wear notes |
| 2026-10-24 | `af36677` | Add INSTALL-PROXMOX.md: running the app in an unprivileged Proxmox LXC |
| 2026-11-07 | `53aeb83` | Fuel and drink card, and a ride handed over by Fietscoach |
| 2026-11-08 | `d50811d` | Pin the lookup's connections to the address that was checked |
| 2026-11-08 | `92fb1ab` | Treat a missing gear stamp as older than any, in the browser and the server |
| 2026-11-08 | `419708f` | Give the gear seed versions, so a saved list takes corrections |
| 2026-11-08 | `c332a1b` | Split render() into one builder per card |
| 2026-11-08 | `4f68fa7` | Say when another start in the day rides clearly better |
| 2026-11-08 | `e075162` | Add a one-command Proxmox install: deploy/proxmox-lxc.sh |
| 2026-11-08 | `3366e74` | Refuse rides past the end of the forecast, and say when Open-Meteo refuses |
| 2026-11-08 | `e2188cc` | Propose moving a garment's range when the rated rides make the case |
| 2026-11-08 | `d8dd708` | Say which way round to ride a loop |
| 2026-11-08 | `375297a` | Merge the ride history on the server too, and let deletions travel |
| 2026-11-08 | `d9f0819` | Rate hands and feet apart, and let each zone learn its own correction |
| 2026-11-08 | `9091946` | Answer DNS in the URL-check test instead of asking the real resolver |
| 2026-11-08 | `7e87147` | Keep a restore restored on the devices that did not make it |
| 2026-11-08 | `ea43e8c` | Put a schema version on the synced document |
| 2026-11-08 | `d4b506d` | Keep each Open-Meteo answer for a quarter of an hour |
| 2026-11-08 | `ba59f97` | Tell the page when the server kept something back, and fetch it |
| 2026-11-08 | `fb65ce0` | Plan what to carry on a long ride without a route, and read route legs with the learned corrections |
| 2026-11-08 | `e9fb8c9` | Make the evening before and the stairwell at 06:40 work |
| 2026-11-08 | `972065e` | Work out the way back of a commute, and what goes in the bag |
| 2026-11-08 | `8522df9` | Add optional browser checks: npm run test:ui |
| 2026-11-08 | `fe773ae` | Let the UI checks run against a page without the Back at field |
| 2026-11-08 | `e964fed` | Start every UI check from an empty server |
| 2026-11-08 | `ac00e3d` | Sync with intervals.icu: recorded rides, planned workouts, routes, and ratings back |
| 2026-11-08 | `0e69f5b` | Put routes from intervals.icu first on the Favourites tab |
| 2026-11-08 | `db804ee` | Add deploy/update-docker.sh: update a Docker install and prove it landed |
| 2026-11-08 | `b3c74dd` | Draw Favourites, Model and Backup when the app is opened on them |

Merge commits for pull requests #1–#4 are omitted; `9ed83d1` is the merge of #4 and the current head.

---

## Reusable prompts

### No prompts were saved as reusable templates

No prompt was refined into a template during this project — there is no prompt library, saved command or skill created from these requests. What follows is not invented: these are **the rider's own requests, verbatim** (typos included), grouped by the kind of work they started, chosen because each one produced a complete, shipped result.

**On the later sessions:** the requests from the work after September 2026 were not captured verbatim anywhere on disk. The commit messages paraphrase them ("the rider asked for an update script", "the rider reported the favourites gone after an update", "the rider asked for the imported routes at the top of the favourites"), and those paraphrases are recorded in §1–§15 above where they explain a decision. They are **not** reproduced here as quotations, because they are not quotations.

### Starting a build

> I want to build a simple web application (cycling weather effect matrix) that can advise which cycling gear to wear depending on location, time, expected distance and expected time

> can you add an extra tab to the application where i can maintain favourite rides based on imported gpx files. The favourites can be selected with a button "ride now" and when clicked the ride is loaded in the ride tab. Ask me additional questions if my request is not clear.

*Why it worked:* one outcome stated from the rider's side, plus explicit permission to ask. It produced three multiple-choice questions and a build with no rework.

### Multi-part change requests

> can you make the following changes: * rename the slot column to Type * The flags column does not align properly. Its too far to the left * It would be nice of you can add a scale to the ride feel range column. For example in increments of 5 degress celcius

> The filter button is too far to the right and in looks like it is in the next colum / The width of the page is too narrow and the columns are now squuezed. / The windproofness column is no longer visible / Expand the width of the page so the layout is clean

> can you make the following changes: * add the option to enter the average ride speed if the ride time is unknow * add a map of the location or ride when showing the wind direction so I know the starting direction relative to the map.

*Why it worked:* one bullet per change, each describing what is wrong as seen on screen.

### Definition of done

> yes please. build it and test it and them push it to github

> can you push this release to my github

> are all updates committed in github?

### Asking for judgement before building

> i have a windy.app lifetime subscription. would the data from windy.app help to make a more accurate and elaborate forecast such as wind direction?

> I use strava to record my rides. Would it make sense to add a connection with it?

> no but would it be a good addition to add a profile module that also enables a multi user approach with authentication

> can you suggest a number of enhancements I can make to futher improve the application? For example by looking at commercial alternatives?

*Why it worked:* each asks whether something is worth doing before asking for it, which led to researched answers (no API in Windy's consumer plans, Strava's paid API) and cheaper alternatives.

### Reporting a problem

> i can't upload a gpx file of a completed ride to give feedback to the model. Is that a bug or intentional? The upload screen does not accept a gpx file

> the whole app does not update if i follow the install.md instructions

> after updating it still see the old version

*Why it worked:* the symptom as experienced, with "bug or intentional?" inviting a diagnosis rather than a guess at a fix. The pattern paid off again in November: "the favourites are gone after the update" was reproduced on the *previous* version and turned out to predate it.

### Handing over an external review

> I reviewed the code for this application and received the following comments. Can you check does and patch any holes in the code?

*Why it worked:* "check" before "patch" — each finding was verified against the code and configs before being fixed, and the one maintainability item was deliberately deferred. It was picked up later as `c332a1b`.

### Completing the gear library

> what do you need to know in order to complete the gear library i have? ask me questions to fill in the missing info

> sun glasses are oakley sutro light, knee warmers are gore c3 and leg warmers are bioracer thermal

### Deployment

> can you add a how to install instruction and push it to github. I want to be able to install it on a standalone web server. Include recommended tools or web servers to use

> can you also add an install and update route using podman as container platform?

> can you add an alternative for caddy as a reverse proxy. For example nginx proxy manager or solution using tunnels within cloudflare

> where is the backup saved when the app is deplotyed via docker

> i want to save the backups in a folder outside the container
