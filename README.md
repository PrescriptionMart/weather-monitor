# Prescription Mart — Overnight Shipping Weather Monitor

A zero-backend dashboard that helps the shipping team decide whether to send
next-day-air specialty pharma overnight. It evaluates the **10pm–4am sort
window** at the carrier hubs we depend on and surfaces anything that would
delay the overnight package sort.

Live dashboard: `https://prescriptionmart.github.io/weather-monitor`

---

## What it shows

The site is three pages (tabs at the top):

**Hub Forecasts (`index.html`)**: is it safe to send next-day air tonight?
- **One answer**, with the dates spelled out ("Ships Tuesday, Dec 22 →
  Delivered Wednesday, Dec 23"): clear to ship, ship with monitoring, ship with
  caution, hold (everything, or only the boxes through one airport, with the
  next good night), no delivery that day, or "Can't clear tonight yet" when part
  of the forecast didn't load. **Team message** and **Alert email** open drafts
  that say the same thing as the headline.
- **Each airport, night by night:** the next 3 nights with a pickup at
  **Houston (IAH)**, where every box starts, and the carrier hubs **FedEx
  Memphis (MEM)**, **UPS Louisville (SDF)** and **FedEx Indianapolis (IND)**,
  each for 10pm–4am on its own clock. *Details* shows the readings, the
  warnings and the written forecast. A later night that is already a hold gets
  a heads-up under the headline.
- **Ship days** come from `winter-core.js`, as on Winter Pack: Friday is for
  Saturday-delivery boxes, there are no weekend nights, and the night before a
  carrier holiday says when the box would really arrive.
- **Nothing unchecked is called clear.** An airport whose forecast or storm
  warnings didn't load reads **Not checked**, and there is no message to copy
  until it loads. After a failed refresh the last good copy stands in, with its
  time: forecasts for 3 hours, warnings for 1.
- **Other checks before pickup:** the weather at a delivery ZIP, FAA delays and
  closures at the four airports (with the time of the last check), the
  carriers' own notices, tropical storms, and six more cities for information.
- An open page updates itself every 15 minutes. These rules are pinned by
  `tests/hubs.js`.

Both pages are a **PWA** — open the site on a phone and "Add to Home Screen" for an app-like, installable shortcut that still shows the last-loaded data when offline.

**Winter Pack (`winter-pack.html`)**
- **The rule.** A 3-digit ZIP area gets a **winter pack** when any checkpoint in
  it **stays at 32°F (freezing) or colder for 5 hours in a row between 11am
  and 6pm**, local time, on the delivery day (next-day air lands 11am–3pm, plus
  about 3 hours on the porch; NWS hourly forecast): longer than 4 hours, the
  team's call, so a freeze of 4 hours or less doesn't count. Each place's
  **5-hour low** (the warmest reading during its coldest 5 hours in a row) is
  the one number the page compares (`COLD_HOURS` in
  `winter-core.js`). When more than half of a state's ZIP areas need one,
  the whole state does. The line is actual freezing (`WINTER_PACK_F = 32`),
  the team's choice, with no extra cushion for forecast error. Winter pack =
  refrigerated ice packs mixed with frozen ones (instead of all frozen), so the
  box absorbs the cold.
- **The screen**, top to bottom: the ship nights; one answer ("Winter pack:
  3 whole states and parts of 2", "Standard packing", "Checking the
  forecast… don't pack from this yet", "No forecast"); the lists (*whole
  state* / *only ZIPs starting 960, 961* / *Not checked — ask a pharmacist*);
  **Copy pack-out note**; a **Check a label** box that answers for any 5-digit
  US ZIP; and a map.
- **Nothing unchecked is called standard.** While loading, the page says so
  and shows no all-clear and no copy button. A ZIP area where a checkpoint
  didn't answer reads **Not checked — ask a pharmacist** unless the rest of the
  area is already cold (then it's winter pack anyway) or clearly warm (every
  other checkpoint's 5-hour low above 52°F and the missing one no more than
  1,000 ft higher).
  If the areas still loading or not checked could push a state past half cold,
  none of that state is called standard until they're in. If nothing answers
  at all, the page says the weather service is down. The ZIP box follows the
  same rules and never shows "Standard" before its own exact check is back.
  These rules are pinned by `tests/winter.js`, including randomised loads.
- **Ship nights.** Monday–Thursday deliver the next day; Friday is for
  Saturday-delivery items; no weekend nights. Carrier holidays
  (`NO_SERVICE_DATES` in `winter-core.js`, update yearly) move delivery to the
  next service day and the night is tagged with the days in transit. A night is
  offered only when its delivery day's 11am–6pm is fully inside the NWS hourly
  forecast in every time zone (delivery up to 5 days out). After the 4pm
  pickup the page opens on the next night.
- **Checkpoints** (`data/winter-checkpoints.json`, ~2,750): built from every
  area we shipped to in Jul–Sep 2026 (all services), thinned to one per 20 km,
  plus earlier ship-to towns and cold corners not already covered, plus at
  least one in every 3-digit ZIP area, plus a checkpoint at every town standing
  1,500 ft or more above all the others in its ZIP area (124 mountain towns,
  e.g. Big Bear Lake, Estes Park, Brighton UT), so a warm valley never speaks
  for a mountain town. Each checkpoint sits on a **town
  centre** (Census place point), or a 0.05° grid corner where no town is near,
  never on a ZIP centre, and within 1,000 ft of the elevation of the spot it
  stands for (so a mountainside ZIP centre like Gardiner MT's no longer reads
  8°F too cold). Each one is filed under the state its 3-digit ZIP area
  belongs to (Census ZIP-to-county data), whatever the shipping record said.
  Only coordinates, the 3-digit ZIP area, ground elevation and the NWS
  gridpoint are stored: no patient ZIPs, names, counts or town names, and
  `tests/winter.js` checks the points don't line up with ZIP centres. Rebuild
  with `scripts/build-winter-data.mjs` (instructions at the top of the script).
- **Loading.** Each checkpoint carries its NWS gridpoint, so a load is one
  request per gridpoint (no `/points` lookups; checkpoints sharing a gridpoint
  share the request) through a bounded queue (`MAX_INFLIGHT = 10`; a 10 s
  timeout that covers the body too, so a slow-but-answering NWS still counts;
  retries with backoff; a 5xx retry gives its slot back while it waits, a 429
  keeps it so throttling slows everything; a request that hangs twice is left
  for the end-of-load pass). Failures get one more pass at the end. Three
  checkpoints in a row failing every retry at one NWS office skip the rest of
  that office for this load (its areas read Not checked; **Try these again**
  retries them), so one bad office no longer stalls everyone. If nothing has
  answered at all, ~40 failed tries across 5+ offices after 10 s mean the
  service is down ("No forecast — ask a pharmacist", under 20 s for a fast
  outage); a backlog that keeps failing for 30 s trips the same. The first
  load of the day takes two to three minutes (~2,750 requests at real NWS
  speed, against ~4,650 for the old page). A gridpoint NWS has retired is
  looked up again once and remembered.
- **Saved forecast.** The answer is kept on the computer for the day (tied to
  the checkpoint file's version): a reload shows it instantly, and once it is
  an hour old the page updates in the background, keeping the old answer on
  screen until the new one is complete. The new forecast replaces the old one
  entirely; a place that failed this time shows as not checked rather than
  keeping an older reading. If an update fails, the answer card says which
  time the forecast is from, and automatic retries back off to 10, 20, then
  30 minutes. **Refresh** updates on demand. "Today" and the 4pm pickup are
  Beaumont (Central) time on any computer; past midnight the page reloads
  itself for the new day.
- **The map** is drawn from pre-projected state outlines (`data/us-states.json`,
  which also holds each state's label spot; MA, RI, CT, NJ, DE, MD and DC are
  labelled out in the Atlantic with a short line, and tapping one of those
  labels answers for its state) with no map library. Labels grow on smaller
  screens as far as they fit, and a label that would cover a cold-spot dot
  moves to the nearest clear spot inside its state, placed separately for
  the screen and for paper. It shows whole-state winter packs
  darkest, states with some ZIPs lighter (dots mark the cold places),
  standard pale green and not checked striped grey, so it reads by lightness
  for colour-blind viewers and on a black-and-white printer. If the map file
  fails, the answer above is unaffected.
- **Printing** (Ctrl+P) gives one letter-size page: the ship night, the
  answer, the state and ZIP lists, a one-line statement of the rule and the
  labelled map, in the light palette even from a dark-mode screen and at the
  same dot size from any screen. Buttons, the ZIP box and the explanations
  stay off the paper. Only on an extreme day (very long lists plus many
  places not checked) does the whole map move to a second page.
- **Releasing a change to `winter-core.js` or the shape of
  `data/us-states.json`**: bump `VERSION` in the core, the
  `?v=` on its script tag and `PAGE_VERSION` in `winter-pack.html`, and the
  two versioned URLs in `sw.js` (`tests/winter.js` fails until they match).
  For the 10 minutes browsers cache files, a page and core from different
  releases can meet: a new page with an old core says "Reload the page" (and
  reloads itself once the right file is reachable), and an old page with a
  new core reloads itself into the new page. Neither makes weather requests
  or shows an answer on mixed rules. Saved forecasts are kept per version,
  so the first visit after a release fetches fresh. A Winter Pack tab that
  was already open keeps the old rules until it reloads (it does at Central
  midnight): release after the day's packing, or have each station press F5.
- The rule's numbers are named constants at the top of `winter-core.js`
  (`DELIVERY_START_HOUR`, `DELIVERY_END_HOUR`, `DWELL_HOURS`, `WINTER_PACK_F`,
  `COLD_HOURS`, `CHECK_MARGIN_F`, `WHOLE_STATE_SHARE`, `NO_SERVICE_DATES`).

**Excursion Check (`excursion.html`)**
- A phone script for the "my medication arrived warm / half-frozen" call, with
  one verdict: **OK TO USE / LIKELY OK TO USE / JUDGMENT CALL / REPLACE**, one sentence why, and
  a ready script for the patient. The pharmacist uses it directly; judgment
  cases show the factors to weigh plus a keep-it script and a replace-it script.
  1. Pick the product (allowance shown in one line: *up to 77°F for 14 days ·
     not below 36°F · do not freeze* — from `data/drugs.json`, converted from
     the pharmacy's Temperature Sensitive Stabilities spreadsheet).
  2. Ask how the ice packs felt: **slushy** → the cold chain held → OK.
     **Frozen solid** → the box never warmed, but solid ice raises the freeze
     question instead (see *Freezing* below). **Thawed but cool** or
     **thawed and warm** → the air is scored over the stretch the product
     counted as out of the fridge (see *The clock* below). A product that
     itself looks frozen / has ice crystals / looks different → REPLACE
     regardless.
  3. ZIP (city and state appear as soon as five digits are typed; sort-hub
     ZIPs via chips) + shipped/received dates → observed
     outdoor temperature from the nearest NWS station, scored worst-case
     (outdoor air the whole time) against the product's ceiling, floor (the
     sheet's Min Temp, 36°F for refrigerated) and allowance length. Never
     exceeded and inside the allowance days → OK; exceeded, below the floor,
     or too many days → JUDGMENT CALL with the numbers and the factors to weigh.
- JUDGMENT CALL cards read as bullets: *What we know* (the numbers) and
  *Your call — weigh* (one line per factor with a KEEP / REPLACE lean), then
  a keep-it and a replace-it script. Details (station, distance, daily
  highs/lows, copy-for-the-record) are expanded below the verdict and can be
  collapsed. Constants: `PACKOUT_RATING_HOURS = 48`, `PICKUP_HOUR`.
- **Freezing.** Every product on this list is treated as freeze-sensitive, so
  frozen-solid packs always raise the freeze question rather than clearing the
  shipment. That flag used to be derived from whether the source spreadsheet
  happened to say "do not freeze", which made it an accident of transcription:
  the Mounjaro autoinjector row came out freeze-tolerant and the vial/KwikPen
  row did not, for the same molecule. `scripts/convert-drugs.py` now sets it
  unconditionally.
- **Cold packs never clear a room-temperature product.** Afinitor, Opzelura and
  Monovisc are stored well above freezing, and a melting pack holds the box at
  `PACK_MELT_F` for the whole trip, which is under their floors. The outdoor
  record cannot see that, because the box was colder than the air around it.
  So for these three the packs are the evidence of cold exposure rather than
  the reassurance, and slushy or solid packs give a judgment call naming the
  product's own range. Where the label has a cold window, Opzelura's -4 to 59°F
  for 4 days, the card credits it and asks how long the box sat there instead.
- **Solid packs that outlasted the pack-out** get their own card and can never
  produce a clean OK. Ice that should have melted and did not has usually
  melted and re-frozen, and re-freezing a pack takes air well below freezing —
  the same air the vial was sitting in, which is the one exposure that damages
  a protein irreversibly and often invisibly. The innocent reading, a pack-out
  that simply ran long in a cool hold, fits the same observation and nothing
  inside the box separates the two. The card asks where the parcel was held
  (a hub hold or cold-storage scan) and whether the pack still holds its
  moulded shape. Transit time comes from the shipped and received dates via
  `transitHours()`; pick-up is `PICKUP_HOUR` and the received date is assumed
  to be midday, which puts a next-morning delivery inside the rating and
  anything arriving on a third day outside it.
- **Short allowances are counted in hours.** Anything under three days
  (`SHORT_ALLOWANCE_HOURS`) is measured against elapsed hours, not calendar
  days: Humatrope's 12 hours, Tremfya's 24-hour transit window, Forteo's 36
  hours, Skyrizi's 48. Calendar days were wrong in both directions. A day
  rounded a 4-hour allowance up to "1 of 1 day" and cleared it, and a
  next-day delivery touches two calendar days, so a 24-hour allowance could
  never clear one. Time is counted on the clock below. The received date
  carries no clock time, so delivery is assumed around midday and the budget
  line says so.
- **Manufacturer windows are judged in hours.** Many rows carry a short
  high-temperature window beside the everyday allowance, most of them from
  Lilly's TempEx tool: Humalog allows 86°F for 28 days *and* up to 104°F for
  12 hours. A peak above the everyday ceiling is judged against the window it
  falls in by counting the hours the air spent above that ceiling, and the
  trip must still fit the main allowance. A window that leaves an uncovered
  gap beneath it can never clear across the gap. When a window carries its own
  instruction (Enbrel: back in the fridge, use within 4 days) the card gives
  that instead of the everyday one. Peaks above every window get *outside the
  published windows* with a link to the manufacturer's calculator.
- **The last tenth of a high-heat window is LIKELY OK, never a replace.** A
  window is cleared outright only with more than
  `BAND_MARGIN_SHARE` (10%) of its hours to spare, at least an hour: Aimovig's
  48-hour window clears up to 43 hours, Humalog's 12 up to 10, Basaglar's 4 up
  to 3. It mirrors the 5°F margin on temperature, because the hour count comes
  from station air up to 100 miles away, bucketed by clock hour. Kept small on
  purpose so it does not cost reships: the card says the exposure is covered
  on the numbers, asks one check (it did not wait in the sun or on a hot
  truck), and a clear with room to spare says how many hours were left.
- **Use-by date.** For a product that cannot go back in the fridge, the card's
  *Then tell them* line gives the date to use it by, and so does the NewLeaf
  note. The deadline is when the clock below started plus the allowance, or a
  window's own use-within figure (Enbrel, 4 days after a spell up to 107.6°F;
  `useWithinHours` on the tier). The date shown is the day before the
  deadline's date, so "use it by Monday" always leaves the deadline still
  ahead. Delivered on that day or later with time left, the card says to use
  it today; delivered after the deadline itself, that the time has run out.
  Products that may go back in the fridge keep to their expiration and get no
  date. A product that never counted as out of the fridge (slushy or solid
  packs, or cool packs inside the 48 hours) gets "into the fridge as normal"
  and none of the out-of-fridge instructions.
- **Cold data below the floor** (Avonex down to 23°F for 36 hours, Darzalex
  down to -4°F in limited episodes) is shown on the allowance line and on the
  cold and freeze cards, with where the dip sat against it. It never widens
  the floor or clears a shipment: a station low is not the box, and episode
  limits cannot be read from a weather record.
- **Both ends of the range are reported.** A trip that dipped below the floor
  *and* exceeded the ceiling used to return on the cold hours alone and never
  show the heat. It now reads *cold and heat exposure* and carries both sets
  of numbers.
- **What has to be true before a clean OK.** The weather record has to be good
  enough (at least ~18 of 24 hours reported on every scored day, judged against
  the hours that day could have had, and a station within 100 miles), and the
  peak has to sit at least `CEILING_MARGIN_F` (5°F) under the ceiling, widened
  to 10°F for products whose ceiling could not be verified. Inside the ceiling
  but short of that margin is LIKELY OK with a check; anything else short of
  it is a judgment call naming the reason, never a silent pass. Every verdict
  carries an evidence line: how many readings, from where, how far away.
- **Weather within 100 miles is treated as the same weather**
  (`MAX_STATION_MILES`). The nearest station with readings is the record. When
  it has missing hours, `fillGaps()` fills them from other stations inside the
  radius, nearest first: another station only ever supplies an hour the
  primary has no reading for, never replaces or averages one it has. Filling
  is limited to stations within `FILL_ELEVATION_FT` (1,000 ft) of the primary,
  because air cools about 3.5°F per 1,000 ft and a higher station would
  under-read heat. The evidence line names every station used and how many
  hours each supplied, and so does the NewLeaf note. Extra stations are only
  fetched when the record actually has holes.
- **The clock** (`exposureStart()`, `exposureEnd()`). The pharmacy's rule: a
  product counts as out of the fridge 48 hours after the 4pm carrier pick-up
  (`PICKUP_HOUR`, Central, plus `PACKOUT_RATING_HOURS`). Only the air from
  then until delivery, taken as midday on the received date, is scored, hour
  by hour, and the use-by date and the duration check run from the same
  start. Worked example, Aimovig (77°F for 7 days, can't go back in the
  fridge) picked up Tue 4pm:

  | Delivered | Packs | Counted | Card |
  |---|---|---|---|
  | Wed, on time | slushy or cool | nothing | OK, fridge as normal, no use-by |
  | Thu, 1 day late | cool | nothing, inside the 48 hours | same |
  | Fri, 2 days late | cool | Thu 4pm to Fri noon, 20 h | use by Wed, don't refrigerate |
  | Fri, 2 days late | warm | the same 20 h | same, with the safeguard below |
  | Wed, on time | warm | from the Tue 4pm pick-up | no credit; if kept, use by Mon |

  Two exceptions count from the pick-up itself: **warm packs on an on-time
  delivery**, which prove the pack-out gave out early, and **room-temperature
  products**, which have no pack-out. Hours before the pick-up, when the
  product was still in the pharmacy fridge, and after delivery are never
  counted. No readings inside the counted stretch is treated as no evidence,
  never a pass. Every card's evidence line states the stretch counted. The
  delay reference already worked this way, and a test checks the card and the
  reference agree for every product. Setting `PICKUP_HOUR` earlier than reality
  is conservative; later is not.
- **Cool packs settle the heat question** (`COOL_PACKS_COVER_F`). Packs only
  warm over a trip, so packs still clearly cooler than the room on delivery
  mean the inside of the box was never warmer than that and the product never
  reached the outdoor heat. For every product whose limit is 77°F or higher,
  which is every product with an allowance, cool packs clear the heat side
  however hot the air got: shipped Monday, delivered Thursday in a 95°F
  Houston week, Humira with cool packs is OK TO USE and with warm packs is a
  heat judgment call. Cool packs do not cover cold, do not stretch the time
  allowance, and do not change the use-by or fridge instructions. A gappy
  weather record only matters with cool packs when the low came within 10°F
  of the floor. Room-temperature products are not covered. The pack button
  reads "clearly cooler than the room to the touch", because the rule rests
  on it.
- **LIKELY OK TO USE**, the almost category: green like OK with a dashed amber
  border. Covered on the numbers, with something the numbers cannot see. Every
  one reads the same way: why, then *Check before you clear it* ahead of the
  patient script, then the aftercare, then *If a check fails* with the replace
  script. Three situations:
  - **Cool packs, air over the limit** (shipped Friday, delivered Monday, 91°F
    on Sunday). Packs that outlast their 48-hour rating usually mean the box sat
    indoors, but melted packs are just cold mass and cool back down in an
    air-conditioned building, so they cannot prove it never got warm. Checks:
    packs clearly cooler than the room, and tracking shows the wait at a
    facility rather than on a truck.
  - **Close to the limit**: the peak inside the ceiling by less than the 5°F
    margin, or 10°F on an unverified ceiling. Check: it did not wait in the sun
    or on a hot truck; for an unverified ceiling, also the label's figure.
  - **The last tenth of a high-heat window.** Check: it did not wait in the sun
    or on a hot truck.
  With warm packs on a late delivery, the 48-hour rule can never be the only
  thing that lifts a verdict: judged from pick-up as a judgment call, it gets
  the *clears only on the 48-hour rule* card; judged from pick-up as LIKELY OK,
  it stays LIKELY OK, counted from pick-up. The NewLeaf note reads "If the
  checks hold, use by …".
- **The safeguard on warm packs.** For warm packs on a late delivery the verdict
  is first decided counting from the pick-up. If that would not clear and the
  48-hour rule would, the rule is the only thing clearing it, and warm packs
  mean nothing shows how long the pack-out actually lasted. The card reads
  *JUDGMENT CALL — clears only on the 48-hour rule* with both counts, instead
  of OK TO USE. It never makes a verdict worse than counting from pick-up.
- **No allowance covers time above the ceiling.** A label's "77°F for 14 days"
  is time at or below 77°F; hours above it are outside the label, not spent
  from that budget. The heat cards say so, never weigh hours above against the
  allowance, and ask only whether the heat reached the product: pack state,
  how far and how long over, where it waited, and appearance, which can show
  damage but cannot clear heat.
- **Timezones**: day boundaries resolve in the weather station's own zone, not
  the browser's, and are DST-correct (a fall-back day is 25 hours). Pick-up
  resolves in Central regardless of destination.
- **Budget consumed.** The allowance is a budget, so the tool says what the trip
  spent of it: "about 36% of the 14-day allowance (5 of 14 days, 9 left)", or
  "all of the 2-day allowance and 4 days more" when it overruns. Flat arithmetic
  on the label's own number: labels publish a budget, not a rate, so nothing is
  weighted or modelled. Cumulative products say it counts against the running
  total.

  > Mean kinetic temperature was built and then removed. It is valid as a
  > compliance test against USP's 8°C limit for controlled cold temperature,
  > but ~91% of this list (antibodies, insulins, peptides) fails by aggregation
  > or fibrillation rather than rate-limited chemistry, so the number is not a
  > stability prediction for them, and against a flat labelled allowance it
  > added no decision power. See git history if it is ever wanted back.
- **Copy note for NewLeaf** produces a 2-3 line activity note, not a report.
- **On the call** — a highlighted card right under the verdict with seven one-line tips (packs are
  the thermometer, ask when it went in the fridge, say what you checked then
  the answer, weaker dose vs missed dose, manufacturer med-info line, a
  safety-net line for anxious patients, log it).
- **How late is too late (`delay-guide.html`)** — the duration half of a delay
  call, for every product, with no ZIP and no weather. Enter how many days late
  and it splits the list into still-inside and past-the-allowance. Worked in
  hours: a package N days late arrives around midday N+1 days after the 4pm
  pick-up, the pack-out covers the first 48 hours, and the rest must fit the
  allowance (`maxDaysLate()`, kept identical on both pages). For whole-day
  allowances that is `allowance days + 1`; short ones are no longer rounded up
  to a day they do not have. At 2 days late Darzalex, Omnitrope and Humatrope
  are past it; at 3 days Forteo, Nivestym and Tremfya join them.
  Room-temperature products are left out, since a cold-chain delay does not
  apply. Computed live from `data/drugs.json`, so it tracks the sheet.
- **Basis & references (`excursion-basis.html`)** — what each rule rests on
  (USP <659>/<1079>, CDC excursion procedure, ISTA 7D/7E, URAC P-MD, 22 TAC
  §291.12, JAPhA 2023 mail-transit study, manufacturer allowances), where
  the literature is thin, SOP wording, and a numbered reference list.
- **Product search** — type-ahead over the product list (matches any word
  start, so "kwik" finds Mounjaro KwikPen), each row showing its allowance.
  The last product used is remembered.
- **Pack physics.** `PACK_MELT_F = 32`. Our gel packs are polymer ice, which
  is water held in a superabsorbent polymer, so they melt at essentially 32°F.
  Any ice left means the coldest point in the box was about 32°F and the heat
  that got in was less than the remaining latent heat. That is why "slushy" is
  accepted without a temperature check, and why packs still **frozen solid**
  raise a freeze question for freeze-sensitive products rather than a clean OK.
  If the packs ever change to an engineered phase-change material (many melt
  at 41°F), change that constant and re-read the frozen/slushy wording.
- **Banded allowances.** A few labels publish more than one window. Aimovig
  allows 7 days up to 77°F **and, separately**, 2 days at 86–104°F; Opzelura has
  three. The sheet's Max Temp cell for Aimovig reads `104**`, which is the top of
  the *second* window, not a ceiling that holds for 7 days — using it as one
  would invent an allowance nobody published. So `excursionMaxF` is the primary
  ceiling and the windows live in `tiers`. A peak landing in a higher window is
  judged against **that window's** own allowance, which stops the tool flagging
  exposure the manufacturer has already covered. Aimovig publishes nothing
  between 77°F and 86°F, and a peak in that gap is called out as having no
  coverage either way rather than rounded into a window.
- **Special product classes** the tool handles separately: products with **no
  room-temperature allowance** (Forteo, Genotropin, Omnitrope) go to the
  manufacturer, since no weather reading can clear them; **insulins whose
  allowance depends on the presentation** link the manufacturer's stability
  calculator; **room-temperature products** (Afinitor, Monovisc, Opzelura)
  skip the ice-pack question entirely.
- **Keeping the product** now carries the right aftercare: a **cumulative**
  allowance says the clock does not reset, a **do-not-return-to-fridge** label
  says so, and a one-time allowance is flagged as partly spent.

### Tests
`.claude/hooks/check.sh` is the repo's lint and test run: it parses the inline
JS on every page, validates the JSON feeds, and runs the test files.

`tests/hubs.js` pins the Hub Forecasts call. It cuts the `HubRules` block out of
`index.html` and runs it as it ships: every threshold, warnings by their real
hours, ship days around weekends and holidays, what happens when part of the
data is missing, how old a saved copy may get, and 65,536 combinations of
weather in which the headline, the table, the advice and both messages have to
agree.

`tests/decisions.js` locks down the rules a pharmacist acts on, so a failure
there is not a style nit. It covers freeze handling, solid packs past the
pack-out rating, sub-day allowances, the unverified-ceiling margin, cold and
heat on one trip, and a regression set over the summer heat path: excursions
never clear, the 5°F margin holds, the allowance boundary is exact, distant or
gappy records cannot clear a shipment, and banded products are judged against
the right window. It runs against the page's real `decide()`, extracted by
`scripts/extract-core.py` into `tests/_core.generated.js`, which is generated
and not committed.

### Drug data
`data/drugs.json` is generated. Do not hand-edit it:
```
python3 scripts/convert-drugs.py Temp_Excursion_CV.xlsx -o data/drugs.json
```
The converter finds columns by header (Drug, Manufacturer, Excursion Length,
Max Temp, Min Temp, Protect From Light?, Storage), so a reordered sheet still
converts. Product rows run to the first blank row; the **online stability
calculators** table below them is attached to each product by manufacturer and
shown as a link on the allowance line and on the cards that say to call the
manufacturer.

**The "Credit from Return?" column is deliberately not converted.** It holds
the pharmacy's return-credit figures, not stability data, and this repository
and the site it publishes are public. Keep the spreadsheet itself out of the
repository for the same reason.

The **Max Temp column is not consistently the excursion ceiling**: for Nivestym
and Simponi it is the fridge ceiling (46°F), for Tremfya and Sogroya a hard
limit (86°F), and on the TempEx rows it is the short high-temperature figure
(104°F). The page needs the everyday allowance ceiling, so it is parsed from
the text and every row where the two disagree is printed on each run. Rows
needing human judgment sit in `OVERRIDES` with a stated reason that surfaces
on the page as the ℹ line; a name in `OVERRIDES` that is not in the sheet stops
the run, so a renamed product cannot silently lose its rules.

**Two windows per row.** Where the Storage column gives a room-temperature
allowance and Excursion Length a short manufacturer figure, the row becomes
`tiers`: the everyday window plus a band from its ceiling up to the excursion
limit, judged in hours on the page. Cold figures below the floor become cold
bands for display only.

**After-first-use allowances.** Some rows carry an allowance that applies to a
pen already in use, not to unopened stock in transit, which is always what this
tool looks at. Those rows set `inUseAllowance`, show a warning on the allowance
line, and can never produce a clean OK. They were read by hand, not by wording
heuristics: Ozempic, Saxenda, Victoza, Xultophy, Soliqua, Toujeo, Norditropin.

**Return to the fridge** is read sentence by sentence, skipping in-use rules.
"Do not put pen back in the refrigerator after first use" says nothing about
unopened stock, and reading it as a transit rule marked four insulins wrongly.

Row fields: `name`, `manufacturer`, `ndc` (reference only), `storageMinF`/
`storageMaxF`, `excursionMinF`/`excursionMaxF` (the everyday allowance
ceiling), `allowanceHours`, `cumulative`, `returnToFridge`, `noExcursion`,
`refrigerated`, `calculatorUrl` (only when a row gives no numbers at all),
`mfrCalculator`, `tiers` (`minF`, `maxF`, `hours`, optional `note`),
`inUseAllowance`, `excursionNote`, `storage`, `protectFromLight`,
`freezeSensitive`, optional `flag` and `derivation`.

### Design system
All four pages share one token block (copied into each page's `<style>`, since
there is no build step): **Inter** throughout, a teal brand accent, **one coral
CTA per page** (`.btn-cta` — copy pack-out note on the map, check the
temperature on Excursion Check; none on Hub Forecasts, where colour is kept for
the verdicts) with dark-filled `.btn-primary` for everything else, gold reserved
for advisories. The header and day banner form
one full-bleed dark panel with a 48px rounded bottom; nav is pill-shaped; cards
are 32px-radius hairline surfaces with **no drop shadows** (elevation comes from
surface contrast). Header, tabs and content share one 1200px grid via a
`max()` gutter. Dark mode maps the same tokens onto a charcoal scale.

### Playful layer (`retro.css`, `retro.js`)
Shared by all five pages. Two ideas carry it: `steps()` timing instead of
easing, so motion lands in discrete frames like a sprite, and hard offset
shadows instead of soft blurs.

- **Buttons and tabs** depress on press and snap rather than glide.
- **Verdict cards** land like a title card, with a different entrance per
  outcome. OK bounces, JUDGMENT wobbles, REPLACE gets a single heavy thud and
  no bounce — a binned dose should not feel like a win.
- **The Excursion Check's lookup** gets a scanning bar.
- **Retro mode** is hidden: the Konami code, or five taps on the header mark
  on a phone. It squares every corner, adds scanlines and a slow CRT roll, and
  switches headings and chrome to Press Start 2P. Body copy stays Inter,
  because the pixel font is too wide for running text on a phone — which also
  means the mode degrades gracefully if the font never downloads. The font is
  fetched only when the mode is first switched on, never on a normal load.
  The setting is remembered and restores silently.
- **Retro mode can be left with a button.** An EXIT RETRO control appears next
  to the theme toggle while the mode is on, so nobody has to remember the code
  to get out.
- Everything here is decoration. Nothing gates or delays a verdict, and the
  whole layer is inert under `prefers-reduced-motion`.

### The party (`characters.js` + `battle.js`, Excursion Check only, retro mode only)
A nine-character Shining Force homage that lives on the Excursion Check.
Sprites, portraits, trees, turf, flowers and particles are all generated
from pixel maps in the file, so no image assets ship.

| | Role | | | Role |
|---|---|---|---|---|
| **MAX** | Courier | | **LUKE** | Freezer Keeper |
| **KHRIS** | Pharmacist, heals | | **ZYLO** | Night Shift |
| **GORT** | Pack Knight, opens the battle | | **ADAM** | Pack-out Engine |
| **ANRI** | Forecaster, runs Ice Run | | **AMON** | Sky Scout (flies) |
| **HANS** | Route Scout | | | |

- **They wander on their own.** Nothing reads the cursor. Each character picks
  a spot in the lower half of the page, ambles there, waits a few seconds,
  picks another. A quarter of the time they go visit someone instead, face
  each other and trade a line. AMON circles overhead. Footsteps kick up dust.
- **They comment on choices**, not just the verdict, through the dialogue box:
  Tremfya gets "only 4 hours out of the fridge", Forteo gets the no-allowance
  warning from the pharmacist, Aimovig is flagged as banded, each pack state
  has a line. Lines queue and clicking the box advances.
- **Verdicts are events.** OK: the whole party hops with sparkles and MAX says
  so overhead. REPLACE: a **Heat Wave** spawns beside the verdict card, the
  front four charge it, three hits and it goes down, GORT calls the victory.
- **Ambient chatter**: someone says something over their head every 7–16 s.
- **Party roster** (top right, desktop only) lists everyone; click a name to
  hail them. **Ice Run**: ask ANRI for a 20-second round of catching parcels.
- **THE HEAT FRONT** (`battle.js`): a turn-based tactics battle. Click GORT
  and choose TO BATTLE, or press ⚔ BATTLE on the roster. MAX, KHRIS, GORT
  and ANRI take a 12×8 field of grass, forest (costs 2 to enter, +1 DEF),
  rock and road against three Heat Waves, a Frost Sprite (range 2) and the
  Porch Sun boss. Each turn: pick a unit's move from the highlighted tiles
  (or stay), then attack anything in range, use a special (KHRIS heals 8,
  GORT insulates neighbours for +3 DEF), or stay. Damage is ATK − DEF plus a
  little luck, with a 12% critical. Then the Heat Front advances on the
  nearest party member and hits the weakest one in reach. Clear the field for
  VICTORY and EXP, lose everyone for DEFEAT; GORT has a line for each. The
  wanderers freeze while the battle is open; Esc or ✕ leaves at any time.
- The stage never intercepts a click meant for the page (only sprites and the
  battle are clickable), the whole party and any open battle are torn down
  when retro mode is switched off, and none of it exists under
  `prefers-reduced-motion`.

### Data sources
| Source | Used for | Key required |
|--------|----------|--------------|
| OpenWeatherMap 5-day/3-hour forecast | Hub night-window conditions | Free API key (in `index.html`) |
| OpenWeatherMap geocoding | Delivery-ZIP → coordinates | same key |
| National Weather Service (api.weather.gov) | Active alerts + plain-language forecast + winter map + observation history (Excursion Check) | None |
| FAA NAS Status (nasstatus.faa.gov) | Airport closures, ground stops and delays | None (proxied via Action) |
| NHC (nhc.noaa.gov) | Active tropical storms + 7-day formation chances | None (proxied via Action) |

The NWS API blocks no one but the FAA endpoint blocks browser CORS, so a
GitHub Action fetches it server-side (see below).

### Risk thresholds (hub forecasts)
For each airport and night, `HubRules` in `index.html` takes the **worst** of
OpenWeatherMap's 3-hour readings between 10pm and 4am, the National Weather
Service's written forecast for that night, its warnings that are in effect
during those hours, and FAA notices that run into them.

- **Do not ship (high):** tornado, hurricane, blizzard, freezing rain, sleet,
  heavy rain or snow, wind over 35 mph, visibility under 1/4 mile, rain or snow
  below 15°F, or rain, snow or fog together with wind over 22 mph and visibility
  under 3/4 mile. Severe wording in the written forecast (severe thunderstorms,
  damaging winds, large hail, flash flooding, an ice storm), a warning listed
  in `HOLD_ALERTS`, or a closed airport.
- **Use caution (medium):** thunderstorms, squalls, rain, snow, fog, wind over
  22 mph, or visibility under 3/4 mile; rain or snow the written forecast calls
  likely or certain ("a chance of rain" isn't enough); a watch or advisory
  listed in `CAUTION_ALERTS`; an FAA ground stop or delay program.
- **Monitor (borderline):** light rain or snow, wind over 18 mph, or colder than
  22°F.
- **Clear (low):** everything else. Clouds alone are clear.
- **Not checked (unknown):** neither forecast loaded, or the warnings didn't and
  everything else looked fine. A warning or a closed airport that stops a sort is
  still a hold when no forecast loaded.

Warnings that were cancelled or replaced can stay on the Weather Service's list
until they would have ended; those don't count, and neither do tests and drills.

The written forecast covers the whole evening and night in words:
- It gives one wind for all of it, so next to the 3-hour readings that wind
  counts only once it is a caution (over 22 mph). Gusts over 35 mph are named;
  the Weather Service's wind advisories and warnings decide whether they count.
- Dense or freezing fog is a caution (**Monitor** when it is patchy). Ordinary
  fog and blowing snow are named and stay clear.

**A hold in Houston holds everything**, because every box starts there. For the
same reason every box is a caution when Houston is, and no airport is called
clear while Houston isn't checked. A hold or a caution at another airport covers
the boxes that go through it, and the card says which airports are still clear.

> Thunderstorms are deliberately **medium**, not high — at MEM/SDF/IND in
> summer that's most nights, and treating every storm as a hard stop would
> block shipping all season. Formal NWS warnings are the source of truth for
> genuinely severe weather.

---

## How the automation works

GitHub Actions keeps data fresh and deploys the site; GitHub Pages serves the
static files from `main`.

**`faa-refresh.yml`** — scheduled every 10 minutes, though GitHub really runs it
every few hours. Fetches FAA airport events, keeps the few fields the page shows
(only airports with a closure, a ground stop or a delay), and commits
`data/faa-events.json` with `data/faa-events.timestamp`, the time of the check,
when something changed or the saved check is about an hour old. The page shows
that time, and points to the FAA's live page once it is over 90 minutes old.

**`nhc-refresh.yml`** — every 6 hours, fetches the National Hurricane Center's
active-storm list and Tropical Weather Outlook, slims them to what the dashboard
shows (storm name/class/winds + per-basin 7-day formation chances), and commits
`data/nhc-outlook.json` when the tropical picture changes.

**`deploy-pages.yml`** — on every push to `main`, publishes the site to GitHub
Pages so changes go live automatically.

> **Email automation was removed.** A daily reminder and a proactive
> weather-alert workflow used to send email via the Gmail API; both were turned
> off. The **Alert email** and **Team message** buttons on Hub Forecasts still
> work — they open copy-paste drafts, they don't send.

---

## Setup

### 1. GitHub Pages
Settings → Pages → **Deploy from a branch** → `main` / `/ (root)`. Pages
publishes the static files directly; no build step.

### 2. OpenWeatherMap key
Create a free key at openweathermap.org and set it in `index.html`:
```js
const WEATHER_API_KEY = 'your-key-here';
```
A new key can take up to an hour to activate. Without a working key the airports
run on the National Weather Service alone (the page says so), and the
delivery-ZIP check doesn't work.

> Note: because the dashboard is fully client-side, this key is visible in the
> page source. Use a free-tier key dedicated to this dashboard so it can be
> rotated without affecting anything else.

---

## Common edits

- **Add/remove an airport or city:** edit `HUBS` (part of the call; `code` is the
  airport's FAA id) or `OTHER_CITIES` (for information only) in `index.html`.
- **Tune risk thresholds:** see `readingReasons()`, `writtenReasons()` and the
  `HOLD_ALERTS` / `CAUTION_ALERTS` lists in the `HubRules` block of
  `index.html`, then run `node tests/hubs.js`.
- **Carrier holidays:** `NO_SERVICE_DATES` in `winter-core.js`, once a year.

## Troubleshooting
Hub Forecasts names what failed instead of guessing:

| What the page says | What it means | What to do |
|---|---|---|
| Can't clear tonight yet | A forecast or the storm warnings didn't load for an airport; the reason is underneath | Refresh in a minute. If it stays, check weather.gov before shipping |
| … didn't load for …, so … is used alone | One of the two forecasts is missing; the other one and the warnings still make the call | Nothing urgent; compare with weather.gov if in doubt |
| This is from 9:00 AM. The last refresh didn't go through | The last good copy is standing in | Press Refresh; look at the reason beside it |
| the OpenWeatherMap key was rejected | The key is new, mistyped or deactivated | Check it on openweathermap.org; a new key takes up to an hour |
| too many requests to … | Over the free tier's 60 calls a minute | Wait a minute; the key is public in the page, so consider rotating it |
| … is having trouble | The service answered with an error | Wait it out |
| no answer from … / no internet connection | Offline, or a blocked network | Check the connection |
| Page data didn't load | `winter-core.js` (ship days and holidays) didn't load | Reload the page |

Errors that can pass (408/429/5xx) are tried three times, a request that hangs is
cut off after 10 seconds, and after a failed load the page tries again every 3
minutes.

- **Airport delays are hours old** — GitHub is running the `faa-refresh` Action
  late; start it by hand from the Actions tab.
- **Pages not loading** — the repo must be public and Pages enabled.
