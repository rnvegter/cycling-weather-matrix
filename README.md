# Cycling Weather Effect Matrix

Works out what to wear on the bike for one specific ride. You give it a location, a date and
start time, and a distance or duration; it pulls the hourly forecast for the hours you are
actually riding, converts air temperature into a **ride-feel** temperature, and names the
garments — from your own inventory, or from a generic list.

```bash
node server.js          # http://localhost:8765
```

No build step, no npm dependencies, no API key. To put it on a server, see
[INSTALL.md](INSTALL.md); for a Proxmox LXC container, [INSTALL-PROXMOX.md](INSTALL-PROXMOX.md).
A Docker install updates itself with `./deploy/update-docker.sh`.

## Why ride-feel rather than "feels like"

Standing-still numbers are wrong on a bike, because a rider makes their own 25–30 km/h
headwind. The app starts from air temperature at the ride's start hour and adjusts for
self-generated wind (scaled by your actual average speed), ambient wind, rain, sun, darkness,
pace, terrain, and whether you run hot or cold. Every adjustment is shown as a line in the
effect matrix, so the number can be checked against your own experience instead of being
taken on trust.

Hands and feet get their own number. They sit still in the airflow while the body generates
heat, so they run several degrees behind — and a rider who runs hot does not run hot in the
fingers.

## The heat-balance check

On top of the empirical model sits a physical one. Required insulation is

```
It ≈ 0.148 × (33 − T) ÷ MET    clo
```

with 33 °C the minimum comfortable skin temperature and MET the work rate, taken from the
[Compendium of Physical Activities](https://pacompendium.com/bicycling/) by average speed
(6.8 at 16–19 km/h, 12 at 26–31 km/h).

The outfit's catalogue clo is then knocked down by the apparent wind, and how much survives
depends on the **outermost** layer. That is why a 75 g windproof gilet beats a much thicker
permeable fleece — the physics reproduces the advice rather than being told it.

The tolerances are deliberately wide. The formula is a dry-heat requirement for a fully
covered body, while a working cyclist dumps a great deal of heat evaporatively and through
bare skin, so only a clear mismatch is worth flagging.

## Humidity, and the heat you can't get rid of

Everything above is dry heat: air, wind, and rain landing on the outside of the garment. But
a working rider sheds most of their surplus by evaporating sweat, and whether that works
depends on the air it has to evaporate into. **24 °C at 85% and 24 °C at 45% are the same
figure on the forecast and two quite different rides.**

It takes both humidity numbers to say this, and either one alone gets a corner of the world
wrong.

What physically blocks evaporation is the water already in the air — the **vapour pressure**,
in hPa, which is what a dew point states outright and a percentage only implies. So the size
of the penalty comes from that. A percentage cannot size it: 90% at 8 °C is drier air, in
absolute terms, than 50% at 26 °C, and reading the percentage ranks them the wrong way round.

But vapour pressure alone cannot decide *whether* there is a penalty, which a desert
afternoon proves. Las Vegas at 37 °C and 23% carries more water than a pleasant Dutch morning
does, and evaporates sweat off you faster than anywhere else in this model, because the air
is nowhere near full. An early version of this term called that **muggy**, which is the kind
of number that stops a reader trusting the rest of the page. So the percentage gates the
penalty — it says how close the air is to being full — and nothing is charged until it is
getting there. The dry side is the same argument mirrored: thirsty air is a real help, and
how thirsty it is, is the vapour pressure deficit.

The coefficient is anchored to the Bureau of Meteorology's apparent temperature, which
carries humidity as +0.33 e with e in hPa. That is a standing person in still air, and a
rider has 25–30 km/h of their own airflow carrying the vapour away — the single most
effective thing there is for evaporation — so what is charged here sits well under it, capped
at +3 °C and −2 °C.

Below 10 °C the term is off entirely. Cold damp air does feel worse than cold dry air, but
the mechanism there is conduction through wet clothing rather than blocked evaporation, and
the rain term already owns it. Every threshold ramps rather than steps.

**It does not touch the heat balance's requirement, and that is deliberate.** Insulation is
what holds heat *in*, and how much you need is a dry question. Humidity governs getting heat
*out*. What it does change is the tolerance: the balance above allows a wide surplus because
"above 15 °C the extra can always be sweated away", and that clause is only true while the
air will take the sweat. So the warm-side tolerance closes as evaporation is blocked — the
same surplus layer that is harmless at 22 °C and 40% is genuinely too much at 22 °C and 90%.

### Wet through before the top

Climbing at 7% is the warmest **and the wettest** you will be all day: hard effort, low speed,
and almost no airflow to carry the sweat away. The descent that follows is then ridden in
whatever the climb left you wearing — and that leg's ride-feel was worked out for a dry
rider.

It is the pair that matters, so the route check looks across legs rather than at any one of
them: a wet climb with only flat road after it dries out as you ride, and a cold descent with
no climb before it is already described by its own numbers. Where both halves are there, the
route card names the climb, the descent, and the drop between them. The answer is not a
thicker layer underneath but something windproof you can shut over a wet one.

Off a route, the same warning is drawn from the pace and the length of the ride instead, and
it steps aside when the route card has already said it with kilometres attached.

## Gear

`gear.js` seeds an inventory. Each item carries a slot, the coldest and warmest ride-feel °C
it works at, clo, windproofness and waterproofness (0–1), and flags for short-sleeve,
packable and rain-only.

Once saved, the list is yours and the seed is not read again. A correction to the seed reaches
a saved list only as an entry in `GEAR_SEED_CHANGES`: new garments are added once, and a changed
number moves only while it still holds the old seed value, so nothing you edited is overwritten.
The Gear tab says what an upgrade changed. It does not count as an edit for sync, so an edit on
another device stays newer.

**Two layers on the upper body, at most.** The base layer counts as one, and a third only goes
on when it is a rain jacket, because that one goes over whatever is worn. Where the garment
ranges would pick a jersey and a shell together, or the heat balance would add a gilet over a
jersey, one layer stays over the base: the one whose heat balance comes closest to what the
ride needs — so at 8°C it is the long-sleeve merino under the Perfetto, not the merino, the
Espresso Thermal and a gilet. A base layer is judged with the layer over it: a 150gsm merino
under the Winter Jacket is inside the jacket's range at 0°C, and only when the outer layer is
past its own limit too does the app say you are at the limit of what you own.

**Wind keeps a jacket on.** On a windy or exposed ride the layer kept over the base must block
the wind, so every windproof jacket in range is considered, not only the one first picked — at
13°C on a dike that is the Gabba RoS with arm warmers, not a jersey. A rain-only jacket such as
the Shakedry is never worn in the dry, however windproof: it is uninsulated. In the rain it goes
over the kit, never instead of it — the one third layer the two-layer rule allows — so at 3°C
in steady rain it is the merino, the Winter Jacket and the Shakedry, and in drizzle the jacket is
still chosen with the Shakedry in the pocket. And colder than
every jacket you own, the warmest one is worn and the app says it is past its limit, wind or no
wind.

**Shoes.** Cycling shoes are a slot of their own, picked on the feet's number like socks and
overshoes, and judged by the feet's verdict. The seed has the rider's Lake MX146-X Wide winter
boots (−4 to 8°C; −4°C is Lake's rating) and a vented summer pair from 8°C up, still under a
generic name; the advice follows the range, not the name.
Boots alone in the dry cold; overshoes go over them in the rain, and below the boots' own range,
where the overshoes are what covers it and the boots are not called past their limit. On summer
shoes toe covers and overshoes work as before. A pair counts as boots when it is windproof
(`wind` ≥ 0.6); the gear lookup gives a name with "winter boot" or "boots" that rating. An
install from before shoes gets both pairs once, through seed version 2.

**Ranges select the garment; clo sizes the stack.** The ranges are the rider's own
calibration rather than any maker's air-temperature claim, so they stay in charge — the
heat balance is a check on top, allowed to add a gilet only when it is genuinely cold.

The gear screen (`#gear`) adds, edits and removes items. Each row carries an **In / Out**
toggle deciding whether that garment is considered when picking kit — for anything lent out,
in the wash, or not packed for a trip — with All In / All Out for the packing case. Clicking a
row anywhere else selects it; double-clicking it opens the editor, which saves a trip back up
to the toolbar for anything near the bottom of a long list. Opening the editor either way
scrolls it into view.

**Five columns, not nine.** The table shows what you scan a wardrobe for — whether it counts,
who made it, which garment, what it competes with, and the range it covers. clo, wind and
water are two or three characters each and flags is a word, but a column's width is set by its
heading, and every heading carries a label, a sort button and a filter control: those four
were charging 100–115px apiece to display a 32px number. Nine columns is also why this screen
used to widen the whole page from 44 to 82rem, moving the header, the tabs and the footer as
you arrived. One page width now, and the table fits inside it.

The three flags travel with the model instead, as small **SS / PACK / RAIN** badges beside the
garment's name — whether something packs into a pocket is worth seeing while reading down the
list, and it is what the route packing plan reads to decide what can go on at the roadside.

Clicking a row opens a **detail line** underneath it with clo, wind, water, the flags, the
range and the garment's note — more than the columns ever showed, since no column had room for
the note. Not a tooltip, deliberately: this app is read on a phone at 06:40 with cold hands,
and hover does not exist there, so the numbers would have been unreachable on the device that
matters most. One tap works everywhere.

Brand and model are separate fields, so the table sorts and filters by maker. Every column
header carries its description on hover or keyboard focus, plus a sort button cycling
ascending, descending and off, and a filter shaped to the column: a checklist for brand and
type, contains-text for model, and for the range a single temperature that asks the question
actually worth asking — *what covers 8°C?* Filters stack, and the row count says how many are
showing. Sorting and filtering by clo, wind, water or flags went with their columns; the
values themselves are a tap away, and in the editor.

The range column is a chart, so it carries a scale: ticks every 5 °C under the heading and
gridlines at the same spacing on every row, which is what lets one bar be read as a
temperature rather than only as longer or shorter than its neighbours.

Columns are declared once in `GEAR_COLS`, which carries each label, description, sort
accessor and filter type, so the header controls can't drift out of step with the data. The
four that left the table are still declared there, marked `inTable: false` — a column this app
stops drawing is not a column it stops knowing about, and the detail line reads their labels
and descriptions straight from those definitions. Both the add and edit flows offer a
lookup that fetches manufacturer and retailer pages through the local service and extracts
the quoted temperature range and fabric technology. Found values are shown next to yours with
per-field checkboxes — nothing is overwritten silently.

Edits live in `localStorage` and sync to the server when one is running — see below.

## The lookup service

Browsers cannot fetch manufacturer sites directly, so `/api/lookup` in `server.js` does it
server-side: it searches, pulls the two or three most promising pages, strips them to text,
and hands that to the same inference engine that runs in the page.

Scraped pages carry navigation, related products and reviews of other garments, so a keyword
appearing once proves nothing. Each fabric signature is scored by where it appears and how
often, and the best-supported one sets each property — without which a Perfetto page that
mentions Shakedry in a sidebar comes back waterproof, which it is not.

When the search or the fetches fail, the engine still runs on the garment name alone and says
so. Confidence is reported on every result.

The inference fallback is fitted against the seeded wardrobe: mean error 0.016 clo and
1.4 °C on the temperature ranges.

**This is scraping, and scraping breaks.** Site markup changes, search endpoints rate-limit.
The fallback means the button always returns something, but treat a low-confidence result as
a starting point rather than an answer.

## Fuel and drink

Beside what to wear and what to carry, a card says what goes in the bottles and in the
pockets. Drinking follows the warmest hour of the ride and whether the air will take the
sweat — the same evaporation the humidity section works out — so a muggy 24° asks for more
than a dry one. Eating follows how long and how hard: up to about an hour your own stores
cover it, beyond that the range climbs towards the 90 g an hour a trained gut takes from a
glucose–fructose mix. Bottles are counted at 750 ml; more than two gets a refill time.
Electrolyte is suggested in the heat, on long rides, and when the sweat can't leave.
Everything ramps, so a ride of 89 minutes and one of 91 get the same advice. These are
general sports-nutrition ranges, not a sweat test.

How hard comes from the pace chips — or, for a session planned in Fietscoach, from its
effort score. Fietscoach links here with the ride in the address:

```
/?date=2026-11-14&time=09:30&hours=2.25&pace=steady&effort=3&name=Long%20ride#ride
```

Date, start, hours and pace are filled in and stay editable; the effort is used for the
fuel card until you change the hours or the pace yourself. The query is dropped from the
address after it is read, so a reload does not apply it again. Malformed values are ignored
rather than guessed at.

## Best time to go

The same forecast is read for every whole-hour start from 05:00 to the last one that gets you
home by 22:00, each through the same ride-feel model as the start you chose. Each start gets a
cost: rain while you ride (and how likely it is), ride-feel below 12° or above 24°, wind above
15 km/h and gusts above 45, and the share of the ride in the dark. Every term ramps. When a
start costs clearly less than yours — about two degrees, or a light shower's worth — the card
says which, and what it gains: "dry instead of wet, 5° warmer on the bike". Otherwise it says
nothing else in the day rides clearly better.

The weights are a judgement, not a fit: a millimetre of rain costs about as much as five
degrees colder. They only order the starts; the kit is still worked out for the start you
chose, so read the weather again for the other one. Only the start point is read — a loaded
route's legs are checked for your chosen start, not for every start in the scan. Starts that
have already gone today are left out.

## The hours ahead, and which way to set off

The forecast runs from the start hour to a few hours past the planned finish, so a shower
landing twenty minutes after you would be home is visible before you decide how long to go
out for. Riding hours are lit; the rest are dimmed but present. Each hour carries its sky as
an inline SVG icon tinted from the ramp, its temperature, an arrow pointing the way the wind
is blowing, and the chance of rain.

Distance, time and speed are one triangle: give any two and the third follows. Speed is the
one you can state from experience when you have no idea how long a route will take, which is
the usual case for a route you have not ridden. Give all three and the two facts win, and it
says so rather than quietly ignoring what you typed.

Wind gets a map, a **Beaufort** force with what that force means on a bike, and a bearing to
set off on. The map carries the direction on its own — the compass rose that used to sit beside
it said the same thing a second time. The rule is out into it, home with it: the return leg is the one ridden
tired, and a headwind there is what actually makes people cold. The bearing follows the wind
in the **second half** of the ride rather than the average, because that is the wind the way
home is ridden in — and when the two differ by more than 40° the app says so rather than
quietly picking one.

Below force 3 it says the wind isn't worth planning a route around, instead of inventing
advice.

**Clockwise or anticlockwise.** With a loop loaded, the bearing gives way to the choice you
actually make at the start. The legs are run the other way round too — same roads, headings
turned, climbs become descents, timed from the same start — against the forecast already
fetched for them. In a steady wind the total headwind on a closed loop is the same either way;
what the direction decides is *when* you meet it, so the comparison reads the ends of the
ride: the mean headwind over the last third, ridden tired, decides, and the first third is
reported as what you get in exchange. A difference under 5 km/h is called what it is: little
difference today. A wind that veers or builds during the ride tells the two directions apart on
top of that.

**How sure is it?** Open-Meteo's default already serves the highest-resolution model for a
location — over the Netherlands that is KNMI HARMONIE at 2.5 km, and it is what everything
above is built from. What one model cannot say is how much to trust itself, so the ensemble
answers that: ECMWF runs its model **51 times** from slightly different starting conditions.
Where the members agree the atmosphere is behaving predictably; where they scatter it is not.
That turns "it might rain" into "9 of 51 members have rain", and it covers the globe — checked
from Reykjavik to Sydney. If it fails, the line disappears and nothing else changes.

**A quarter hour of memory.** Each Open-Meteo answer is kept for 15 minutes in the open page
and reused, so reading the weather again for the same place — another start, another distance —
is immediate and does not count against the free service's limit. The hours card says when the
forecast was fetched; a reload asks afresh. A refused request is never kept.

**Where the forecast ends.** The 16-day forecast runs dry before its last day is over: the rain
probability stops first, about a day and a half before the end, and the rest some twenty hours
before it. An hour with no probability is read from the forecast rain itself (wet if 0.1 mm or
more is forecast), as for past rides. A ride that reaches past the last full hour is refused
with the time the data runs out, rather than read as missing numbers.

**When Open-Meteo says no.** The free service limits requests per connection. When that limit
is reached the app says so, quoting Open-Meteo's reason, instead of reporting a lost
connection. From a home connection it is rarely reached; shared cloud addresses reach it more
often.

The map is what makes the bearing usable: "set off towards the WSW" means nothing until you
can see which way that is from where you're standing. It draws the route, or the start point,
north-up with the wind and the outbound bearing over the top. Tiles come from OpenStreetMap —
no key, but it does need crediting, and the credit is on the map. **Everything except the
tiles is drawn locally**, so a blocked host or an offline server costs you the basemap and
leaves the route, arrows, north arrow and scale bar intact.

## Checking a route

Load a GPX and the kit gets checked against the whole ride rather than the start point. Three
things change along a route and none are visible from where you set off: **where you are**,
because a coastal leg and an inland one are different weather; **how high**, at roughly
0.65 °C per 100 m; and **which way you're pointing**, because wind only chills you by the part
of it you ride into.

The route is cut into legs — more of them when there's climbing, since cutting an 11 km
mountain route by distance alone smooths a col down to its leg average and hides the thing you
loaded the route to find. Each leg gets its own position, elevation, heading, and clock time,
arrived at with a gradient-adjusted speed so a col is reached when you'd actually reach it.
One forecast call covers every leg.

How much a route climbs is measured on the shape of the road, not point to point. Counting
every rise between consecutive points goes wrong both ways on a real recording: a device
logging every second moves a fraction of a metre per point up a steady climb, so a clean
150 m climb read 0 m, while GPS elevation jitters enough that a noisy recording of the same
climb read 365 m. So elevation is laid out against distance, averaged and smoothed — more for a
noisy recording, as measured from the track itself, and not at all beyond that for a route
planner's terrain-model file — and a climb only counts once the road has turned back by 2 m.
Recordings, route files and favourites now agree on the same road to within a few metres. The
one compromise is small bumps under poor GPS reception: an 8 m bridge reads short rather than a
flat road reading hilly.

Climbing and descending are treated as opposite problems, which they are: climbing at 7% is
the warmest you'll be all day — hard effort, low speed, almost no airflow — and the descent
that follows is the cold one.

The verdict compares what you'd have to **put on or take off**, not garment names. Two
near-equivalent jerseys swapping over a single degree is the model breaking a tie, not the ride
needing different kit, and reporting that as a change would cry wolf on every route.

When the kit doesn't hold, it says what to bring. The distinction that decides everything is
what you can change at the roadside: arm warmers, a gilet, gloves and overshoes go on and come
off in a layby, while a base layer, a jersey and bib tights mean stripping. So the
unchangeable things are chosen for the **warmest** leg — anything warmer would cook you on the
climb with no way out — and the cold end is covered by what goes in a pocket, with the
kilometre and clock time each item goes on.

That plan is then checked rather than assumed: worn plus carried is run back through the heat
balance at the coldest leg. If a pocket can't close it, the conflict is named as one garment
with the trade either way, plus any workaround the wardrobe has — the shorts-and-warmers route
to where tights reach. If nothing closes it, it says so and suggests shortening the ride.

### Without a route

A long ride asks the same question a col does even with no GPX loaded: a 07:00 start at 3°
that ends at 13° needs layers on at the start and off later. Rides of three hours or more are
cut into hourly stretches at the start point, from the forecast already fetched, and run
through the same check; when the kit changes, **Through the ride** gives the same packing plan
as a route, with times. A carried layer is wanted on every stretch at least as cold as the
warmest one the model picked it for, so on a morning that warms up it is on from the start and
comes off when the day has warmed, and on an afternoon that cools it goes on when needed.
Where a layer that cannot come off is the trade-off, the plan says on which side of the ride
it would run warm. With no change across the hours, nothing is added: the headline already
says the same kit works.

## intervals.icu

With an intervals.icu API key on the server, three buttons appear, and a fourth thing happens
by itself.

- **History → Import from intervals.icu.** Outdoor rides recorded since the last import (a
  month back, the first time) come in. A ride within 90 minutes of one planned here becomes
  that ride's recording — the measured speed replaces the guess, exactly as attaching the file
  by hand does — and one never planned here is added with the weather from the archive, as
  "Add a ride from GPX" does. Trainer rides and rides without GPS are left out; a ride from
  today waits until the archive has the day, and is asked for again next time.
- **Your rating goes back.** Once a rating has stood for 20 seconds it is written to the ride
  on intervals.icu as a comment — "Weather Effect: kit a bit cold (hands too cold). Planned at
  4° ride-feel, 5° air… Wore: …" — so it sits beside the power and heart rate. A comment is
  added, never the ride's description changed. Change the rating later and the change is sent
  too.
- **Ride → Planned in intervals.icu.** The next seven days' planned rides; Use fills in the
  date, the start time (when one was planned), the hours, and the pace and effort from the
  training load per hour, which the fuel card reads — the same way the Fietscoach link does.
- **Favourites → Routes from intervals.icu.** The routes intervals.icu has found in rides you
  repeat, most ridden first; Add keeps one as a favourite. On the Favourites tab these come
first, ahead of routes added from files, each group with the last ridden on top. intervals.icu stores a route's path
  without height, so climbing is unknown for these.

The key stays on the server: the browser only ever sees the few fields above. Rides synced to
intervals.icu from Strava cannot be read through its API (Strava's terms), so rides need to
reach intervals.icu from the head unit or its own app — a Wahoo does that directly. How to set
the key is in INSTALL.md.

## There and back

A commute, or a ride to somewhere you spend the day, is ridden twice in one kit with a bag in
between. Fill in **Back at** and the same ride is worked out again for the way home, from the
forecast already fetched, and **The way back** says what it reads and what that means for the
bag: what is worn **both ways**, what goes **in the bag** for the return, and what to **stow**
when the afternoon no longer wants it. A garment worn in the morning that still covers the way
back's number counts as both ways, even if a fresh pick would differ — two near-identical
jerseys are not a reason to pack a second. Rain kit and eyewear are chosen by the weather and
the light, so sunglasses at 08:00 do not cover 18:30 in the dark. The way back gets its own
entry in History, to be rated on its own. Back at is not remembered between rides, so a
weekend ride never inherits Tuesday's return.

## On the phone, the evening before

**Install it.** Served over HTTPS (or on localhost), the app can be added to a home screen and
opens like an app, with its own icon — drawn from the same geometry as the logo.

**It opens with no signal.** A service worker keeps every file of the app as it loads and
serves them only when the network fails; with a connection it always fetches afresh, so an
update lands on the next load exactly as before. The last forecast for your two most recent
places is kept too, for up to 36 hours: with no connection, Read the weather uses it and says
so in words — "No connection, so this is the forecast kept from Sun 22:10." A refusal from
Open-Meteo is an answer and is shown as one, not papered over with an old forecast. The API
(sync, lookups, backups) is never served from the cache.

**A usual start for a favourite.** Give a favourite the time you usually ride it and its
button reads *Ride tomorrow 08:00* (or *today*, while there is still half an hour to go): it
fills in route, surface, speed, date and time, and Read the weather does the rest.

## Favourite rides

The routes you ride again live on the **Favourites** tab. Add them from GPX files there — a
planned route or a recorded ride, several at once — or load one on the Ride tab and press
**Save as favourite**. **Ride now** puts a favourite back on the Ride tab: the route, where it
starts, its surface and your usual speed on it. It deliberately stops short of asking for the
forecast, because the date and start time are the one thing a favourite cannot know, and advice
for the wrong morning is worse than a second click.

A favourite always moves the start point to the route's own start, where loading a file only
fills it in when nothing is set. That is the difference between a place you searched for on
purpose and a ride that starts where it starts; keeping Utrecht in the box while loading a
route from Amerongen would forecast for the wrong town without a word. It also clears any
leftover ride duration, which would otherwise override the favourite's speed.

A **recorded** ride brings its own average speed, read off the timestamps of the full recording.
A planned route has none until you give it one, and meanwhile uses the Ride tab's assumption
for the surface and pace — so it follows those instead of freezing a guess.

Tracks are kept thinned to about one point per 50 m, never more than 2,500. A four-hour
recording is some 14,000 points and the best part of a megabyte, and favourites share
localStorage's 5 MB with the gear and history and sync into a state file capped at 4 MB. In
testing, a 677 KB recorded file and a second planned route took 43 KB between them once thinned
and packed. The start, finish, highest and lowest points are always kept, since the summit is
the reason to check a route at all.

Favourites sync between devices and go into backups like the rest. Whole-list, newest wins, as
the gear does — so a favourite deleted on one device cannot be merged back in by another that
still has it, and deleting the last one counts. Restoring a backup taken before favourites
existed leaves the current list alone rather than wiping it.

## Syncing

The gear list and the ride history are the two things here that cannot be regenerated, and
`localStorage` is one browser and one cleared-site-data away from losing them. When the server
is running they sync to a single `state.json` beside it.

**Local-first, deliberately.** `localStorage` stays the working copy, so the app still answers
at 06:40 on bad signal with nothing reachable; the server is a sync point rather than the
source of truth. Writes land locally first and are pushed after, a failed push is queued and
retried on the next change, and where there is no server at all — files opened directly, or a
static deployment — none of it runs and the app behaves exactly as it did before.

The two stores merge differently because they are used differently. **History merges ride by
ride**, in the browser and on the server, on the same rules as the import: rides accumulate
independently on whichever device you open, so both sides hold real entries the other has never
seen. A rated copy beats an unrated one; between two ratings the more recent stands; a copy with
a recorded ride attached beats one without; and two unrated copies take the newer write. The
server merging too is what lets a tab left open for a day push its history without dropping the
ride another device added since. **Gear is last-write-wins**, guarded by a timestamp — you edit
it deliberately, in one sitting, and merging per garment would mean stamping every item to
protect against something that does not happen. A missing stamp counts as older than any.

When a push comes back changed — the server kept newer gear or favourites, or merged in rides
this page had not seen — the page fetches the server's copy at once and says so in the sync
line ("Another device had newer gear and rides; this page shows them now") instead of
reporting "Synced" over yesterday's list.

A merge of lists cannot see a deletion, so **a deleted ride leaves a tombstone** — its id and
when — that travels with the history and is applied on every device; planning the same ride
again lifts it, and a ride rated after the deletion is kept. **Restoring a backup replaces** the
history outright, tombstones included, and carries a stamp so the server replaces as well
instead of merging the rides you just undid back in. Another device takes the restore on its
next pull rather than merging into it, and one that pushes before it has seen the restore may
add rides it saved since, but cannot bring back the ones the restore removed.

**The document carries a version** (`schema`, 1 today; no number means 1). A page that meets
data written by a newer version of the app reads none of it and writes nothing over it, and says
"reload the page"; the server refuses a write in an older shape over a newer one, and a newer
shape than it understands, with a 409 that says which to update. Restoring a backup from a newer
version is refused for the same reason. The number goes up when a field changes meaning, not
when one is added.

The file is written temp-then-rename so a crash mid-write cannot leave truncated JSON where
your gear list was, and the previous version is kept alongside as `state.prev.json`. Backing up
is a file copy. Note that the endpoint has no authentication of its own: on a public
deployment, put auth in front of it — see INSTALL.md.

## Ride history

Every ride the model works out is kept, because the question the calibration needs — how did
that actually feel — can only be answered after the ride, while the forecast is read before it.
Rating happens on the History tab and nowhere else: the ride screen is read before you leave,
which is the one moment the question cannot be answered.
Without somewhere to put them, rating a ride meant remembering to re-run the identical query
afterwards.

A ride is identified by where and when, not by when you looked it up, so tweaking the pace and
pressing the button again updates that entry instead of filling the list with near-duplicates
of one morning — and any rating already given survives the re-run.

The history splits on the only distinction that matters: a ride in the future says *not ridden
yet* and waits, and a ride in the past asks the question. Rides can be rated, re-rated and
deleted, and deleting a rated one tells you it also removes what that ride taught the model.

**A ride you never planned here can still be rated.** For a long time only rides worked out on
the Ride tab could be, which quietly assumed you always plan before riding — and if you simply
went out and rode, there was nowhere to put the result. **Add a ride from GPX** closes that: a
recorded file already says where you were, when you started and how long you took, and the
weather is the one missing input that can be looked up afterwards. The archive is asked what
actually happened, the same model is run over it, and the ride lands in the history rateable,
tagged *from GPX* so its provenance stays visible.

The reconstruction is better evidence than a planned entry, not worse. It uses measured weather
rather than a forecast, and measured speed rather than an estimate — which is the larger of the
two errors the calibration otherwise has to absorb. So these count toward the learned offset on
equal footing. Effort is the one thing a GPX cannot tell you, since a slow hour into a headwind
and a slow hour freewheeling look identical, so that keeps whatever pace you have set.

**Attach what actually happened.** Speed is the model's weakest input: it is typed in
beforehand and it drives the self-generated wind chill. Drop the GPX of a completed activity
onto a ride — Strava's activity export carries a timestamp on every point, its route export
does not — and the real moving average replaces the guess.

That separation matters more than it sounds. Speed touches ride-feel through exactly one term,
so the size of the error is exact rather than estimated, and the calibration learns only what
is left after it. Assume 24 km/h, ride 30, and come home cold, and the naive reading is "runs
cold"; the correct reading is that you rode harder, and the correction is zero.

Export writes `cycling-rides-<date>.json`. **Import merges rather than replaces** — the
opposite of the gear list, and deliberately. Gear is one inventory kept in one place; rides
accumulate wherever you happen to open the app, so a file from the laptop must not discard what
the phone recorded since. Where the same ride exists on both sides the rated one wins, because
a rating is evidence and an empty slot is not, and if both are rated the more recent rating
stands.

## Learning your calibration

The rider setting began as a single hand-set number — +3 °C for "runs hot", decided once. It
is the most influential term in the model and was the least evidenced.

After a ride, one question: too cold, about right, or too warm. Each answer is a correction,
and the running mean of the corrections is worth more than any one-off self-assessment. Two
guards keep it honest: nothing applies until three rides exist, because one cold morning says
more about that day than about you; and only the last twenty count, so the number follows a new
jacket or a fitter spring instead of being anchored to a season that has passed. It is capped
at ±4 °C and shown as its own row in the effect matrix, because a correction you cannot see is
one you cannot argue with.

Once there are enough wet rides it keeps a separate correction for them. Plenty of riders run
hot in the dry and cold in the wet, and one number cannot hold both.

**Hands and feet, rated apart.** One verdict for the whole body hides the commonest real
outcome: core fine, fingers frozen. Under a rated ride, *Hands or feet different?* opens two
more rows on the same scale. Each zone learns its own correction under the same guards (three
answers, the last twenty, capped at ±4 °C), and it is added to that zone's number only — so a
rider whose hands always run cold gets warmer gloves and the same jersey. The core correction
never sees these answers, and a hands answer never moves the feet. The effect matrix shows each
correction with the number of rides behind it. A glove's range on the Gear tab follows the
hands verdict where there is one, rather than the body's.

## Letting the ranges follow the rides

The ranges on the Gear tab are your calibration, and the history holds the evidence to
revisit them: every rated ride carries the ride-feel it was planned at and the garments it was
planned with. **From your rides**, at the top of the Gear tab, turns that into a proposal when
there is a case: "3 rated rides were too warm near the top of its range (11°). Move its warm
end down to 9°?", with the rides listed under it. Apply moves the edge, and is an ordinary edit
that syncs; Not now keeps that proposal away until the rides behind it change.

A verdict is about the whole outfit, so it is not pinned on one garment lightly. Only rides
planned within 3° of a garment's own edge count for that garment, because that is the only
place its range decided anything; too warm in the middle of a jacket's range says nothing about
the jacket, and goes to the rider correction below instead. It takes three rides pointing the
same way, at least twice as many as say otherwise; the edge moves past the worst of them by a
degree, at most three degrees at a time, and a range never closes below two degrees. Hands, feet,
socks, neck and head are judged on the extremity number, as they are chosen. A ride with a
recorded speed counts with the speed correction applied, as the rider correction does.

Two garments worn together near both their edges can each get a proposal from the same rides,
and the app does not pretend to know which one was too much. That is the rider's call.

## Backups

`state.prev.json` is one step of insurance: the version before the last write. That is the
wrong thing entirely when what you want is the gear list as it stood in March, or the history
back from before an afternoon of edits went sideways. The two stores here cannot be
regenerated from anything — the gear list is your own calibration of every garment you own,
the history is the only record of how the model has done — so the **Backup** tab keeps dated
versions of both.

**In a directory of its own, and that is the point.** Updating this app means replacing the
files in its own directory: a `git pull`, a fresh clone, a rebuilt container. Anything sitting
among them is at the mercy of that. Backups go to `BACKUP_DIR`, which defaults to a `backups/`
directory inside `STATE_DIR` — under systemd that is already outside the app, and locally it
is a directory git neither tracks nor checks out over. Point `BACKUP_DIR` at an external disk
or a synced folder and nothing else changes.

Each version is one JSON file holding the whole document inside an envelope that says when it
was taken and why. The envelope earns its place on the way back in: a restore can check that a
file is one of these before it overwrites anything, rather than trusting a filename. Names are
dated, so sorting them by name sorts them by time, and carry no colons — illegal in a Windows
filename, a nuisance in a shell.

**On a schedule, kept by the server rather than the page.** A backup that only happens while a
tab is open is not a schedule, it is a coincidence — and the morning you most want yesterday's
copy is the one you never opened the app. It is off until you ask for it, because writing files
on someone's disk uninvited is not a decision an app should make for itself. Retention is a
plain count: the newest N survive, the rest are pruned oldest-first. A run that finds nothing
changed since the last version writes no file, so a fortnight off the bike does not fill the
directory with the same document thirty times — and `savedAt` is excluded from that comparison,
since the sync stamps it on every push whether or not anything you own actually moved.

**Restoring replaces rather than merges**, and that is the whole difference between a restore
and the History tab's import. Import is for bringing another browser's rides in alongside your
own; restore is for putting back what you had. Merging here would make it impossible to undo a
bad afternoon, which is the main thing anyone ever wants a backup for. A copy of the current
state is taken first and the restore stops if that copy cannot be written, so a restore is
itself undoable. The restored gear list is stamped with the current time rather than the
backup's own, or the next sync from a device still holding the newer list would quietly bring
back the very thing you just undid.

**With no server there is no list and no schedule**, and the tab says so instead of showing
dead buttons. The two things that never needed one still work: download a copy to your disk,
and restore from a file you downloaded earlier.

Names that arrive from the browser are checked twice before they address a file — against the
pattern this writes, and against the directory listing — so a name can only ever reach
something the app put there. The backup directory is refused by the static file server by
name as well as by extension, and backup actions have their own rate limit rather than sharing
the gear lookup's, which had meant a handful of lookups could leave a restore refused.

## Does the model work?

The calibration above takes every rating you give and collapses it into one mean. That is
the least interesting thing that can be done with them. The ratings are a record of **when
the model was wrong, and in which direction** — read whole, they say *where* it is biased
rather than only by how much on average, and whether the correction it draws from them is
worth anything at all.

So the **Model** tab argues with the model the way the effect matrix argues with its inputs.

Three figures at the top. **Called it right** is the share of rides you answered *about
right*, counted from your verdicts and nothing else. **Mean error** is the average signed
error, and its sign is the part worth being careful about: a verdict of *too warm* is +2,
because you were overdressed, which means the model predicted a colder ride than you got. So
a positive mean means the model **reads cold** — it under-states ride-feel and overdresses
you. **Typical miss** is the same error with the direction thrown away.

The mean is only allowed to claim a bias when it clears its own noise: **anything inside two
standard errors of zero is reported as noise**, not as a finding, because a mean error of
+1.2 over four rides and the same figure over forty are not the same claim. Every figure on
the page carries the number of rides behind it.

### Where it is biased

The same summary again, over each half of the splits the model already treats as different
cases: rain, air temperature at 5 °C, wind, length, and where the ride came from. **The
thresholds are the model's own** — windy is what the outfit picker calls windy, three hours
is what it calls a long ride — because inventing new ones here would measure a model nobody
is running.

The last split is a provenance check rather than a condition. This README claims a ride
rebuilt from a recorded GPX is better evidence than a forecast one; that row is where the
claim can be read off instead of asserted.

A split can also say **don't know**, which is not the same as false. Rides recorded before
the wind was stored carry no wind reading, and counting those as calm would invent evidence,
so they are reported as uncovered. And a side with three or four rides on it is shown greyed
and labelled rather than hidden — a hint about where to look next, not a finding.

One number saying the model is half a degree out cannot tell you it is two degrees out in the
wet and right in the dry. That is a different problem with a different fix, and it is the
reason this section exists.

### Leave one out

The correction is a mean of your ratings, so scoring it against those same ratings would
flatter it — it would do well by construction. So each rated ride is set aside in turn, the
correction is worked out from **every other** ride, and then applied to the ride it never
saw. Against the only baseline that matters: **doing nothing**.

It reports the average miss, the same weighted so that one 3° miss counts for more than three
1° ones, and how many rides would have been called right. **The two can disagree, and when
they do it says so** rather than quoting whichever flatters the feature: shifting every ride
by one number pulls the far misses in and pushes the rides that were already spot on off
their mark. It is entirely possible for a mean of scattered ratings to be worse than no
correction at all, and if that is what the rides say, the page says it.

The wet correction gets the same treatment. `feedback.js` keeps a second mean for rides in
the rain on the argument that a rider can run hot in the dry and cold in the wet and one
number cannot hold both. That is a claim, and it is checked the same way: for each wet ride,
is the wet-only mean of the others closer to it than the pooled mean?

**What this cannot tell you** is on the page too, in as many words. Leaving one out is not a
replay of your season — it does not take the ratings in the order they arrived, so it says
whether the correction generalises, not whether it would have helped on any particular
morning. And every figure rests on one rider's memory of how a ride felt, recorded
afterwards. That is the right evidence for the question, and it is the only evidence there
is, but it is not a measurement.

Nothing in the tab is a second model. It reuses the same `learnedOffset` the app applies,
because a scorecard grading its own reimplementation of the estimator grades the wrong thing.

## Look

An instrument rather than a lifestyle app: it gets read on a phone at 06:40 in December,
outdoors, in poor light, often with cold hands. So it is dark by default, nearly square-
cornered, and set in a condensed display face with a monospace for anything numeric — figures
that don't shift width as they count.

Colour is data. A seven-step temperature ramp runs from frozen blue to baking rust, and every
non-chrome colour comes from it: the ride-feel figure, the mark on the scale beneath it, the
left edge of each card, and the range bars on the gear screen, which are the same band chart
in miniature — a gap in the wardrobe reads as a gap in the column. Controls are the other way
round: buttons, selected choices and the tab underline are neutral, because a control is not a
reading and used to wear "mild" khaki by default.

Each band has an **ink** as well as a colour. Bars and edges use the ramp itself; figures drawn
in a band's colour use its ink, which clears 4.5:1 on every surface in its theme. The ramp was
drawn for a dark background, and on the light one cool, mild, warm and hot read at 2.0–2.6:1 —
the ride-feel figure for nearly every ride. Warnings have their own crimson, per theme, chosen
to sit well clear of "baking": the old warning red was close enough to it that a warning on a
hot day read as part of the scale.

The mark is the app rather than a picture of a bicycle: the ramp as a **gauge**, seven arcs in
order from frozen at the bottom left round to baking at the bottom right, open at the bottom
like a dial, with a needle on "warm". `logo.js` draws it — both the header mark, which follows
the theme, and the tab icon, which carries the same ramp as hex and drops the gaps and thickens
the needle so it survives 16 pixels. One drawing, so the two cannot drift apart as the old
hand-written copies did.

**Glove mode** enlarges tap targets and type for cold hands. It lives on the ride screen,
where it is needed, rather than in the tab row, where it would read as a destination.

The three fonts load from Google Fonts. They degrade to Arial Narrow, the system sans and the
system monospace if that request fails or you are offline, so nothing breaks — but see
INSTALL.md if you want to self-host them for a genuinely offline install.

## Files

| File | |
|---|---|
| `index.html` | Six screens — ride, favourites, history, model, gear, backup |
| `model.js` | Ride-feel, heat balance, outfit selection |
| `fuel.js` | Fuel and drink for the ride, and reading a ride handed over by Fietscoach |
| `ridewindow.js` | The hours you ride, out of the forecast, and the best start across the day |
| `gear.js` | Seeded inventory and storage |
| `insulation.js` | Inference engine, runs in both browser and Node |
| `server.js` | Static files, `/api/lookup`, the synced state, and the backups |
| `app.js` | Forecast, form wiring, and one builder per card of the reading |
| `gearui.js` | Gear screen: add, edit, delete, lookup |
| `sync.js` | Local-first sync of gear, history and favourites |
| `gpx.js` | Route parsing, thinning, leg sampling, headwind and lapse rate |
| `history.js` | Ride records, and the calibration's source of truth |
| `historyui.js` | The history screen |
| `favourites.js` | Favourite routes: storage, thinning, duplicates |
| `favouritesui.js` | The favourites screen, Ride now, and Save as favourite |
| `feedback.js` | Turning ratings into a temperature correction |
| `intervals.js` / `intervalsui.js` | intervals.icu: what to import, matching, writing ratings back; and its buttons |
| `calibrate.js` | Turning ratings into proposals for a garment's range |
| `scorecard.js` | Whether the model and that correction are any good |
| `scorecardui.js` | The model screen |
| `backupui.js` | The backup screen: versions, restore, schedule |
| `map.js` | Slippy-map projection, tiles, and the drawn overlay |
| `logo.js` | The mark and the tab icon, from one drawing |
| `sw.js` / `pwa.js` | Opening offline: the service worker, and registering it |
| `manifest.webmanifest`, `icons/` | Installing to a home screen |
| `styles.css` | The Weather Effect design system, plus app chrome |

## Testing

`npm test` runs the unit tests: Node's own runner, no dependencies, nothing to install.

`npm run test:ui` drives a real browser through the things only the page can show — a reading
with no NaN in it, the end of the forecast refused in words, route legs carrying the learned
correction, the plan through the hours, the way back, garment suggestions, two devices syncing,
opening offline, and no sideways scroll on a phone. It starts its own server on a spare port
with a temporary state directory and serves a fixed forecast, so Open-Meteo is never asked. It
needs Playwright with Chromium; where that is not installed it says so and exits cleanly.

Forecast data from [Open-Meteo](https://open-meteo.com/). Wind correction after
ISO 11079 / 9920.
