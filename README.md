# Move-Out Relay

**A reuse platform for the moments when many people move at once — residence halls, schools, households and community centers. Things people no longer need are given, swapped, stored, repaired or handed to charities instead of thrown out; organizers run storage, volunteers and fairness from one offline web app, and finish the season with a waste and CO₂e report anyone can check line by line.**

"Waste" here means discarded objects and resources.

Built for **Arbiter Hacks V1 — Theme Track "Rethinking Waste"**. This is a new project created during the submission period (the hackathon opened 2026-10-20; the first commit in this repository is from 2026-11-09).


## The waste problem

Every May, residence halls throw out furniture, mini fridges, bedding and textbooks that next year's students will buy new in August. Schools see the same with uniforms, textbooks, calculators and instruments each June; labs and offices that relocate dump furniture and equipment; families moving house or with growing kids discard strollers, bikes, toys and clothes long before they wear out.
Campus programs already move large volumes:

| Program | Reported volume | Source |
|---|---|---|
| University of Arizona move-out sale, spring 2026 | ~421,000 lb (≈300,000 lb furniture + 120,000 lb smaller items), 60 shipping containers | [UA News, 2026-06-02](https://news.arizona.edu/employee-news/record-breaking-dorm-move-out-rummage-sale-diverts-thousands-pounds-landfills) |
| University of Washington SCRAM, June 2025 | 59,718 lb; +85% vs 2024; warehouse filled up; 80+ tons from residential facilities still landfilled that week | [UW Sustainability](https://sustainability.uw.edu/blog/30-tons-material-reused-scram) |
| University of San Diego EcoExit | 4.3 tons year one, 8.5+ tons year two; storage grew from 3 to 6 pods | [Inside Higher Ed, 2026-05-29](https://www.insidehighered.com/news/student-success/college-experience/2026/05/29/students-rethink-campus-move-out-waste) |
| UIUC Dump and Run | ~10,000 lb *estimated from average pallet weights* (150–250 lb/pallet) | [UIUC iCAP](https://icap.sustainability.illinois.edu/project-updates/2610) |

Organizers keep hitting the same problems: **storage overflows**, **not enough hands on the busy days**, **weights are estimated from pallet averages**, and the good items go to whoever refreshes fastest. Participants have their own reasons to throw things out: giving feels like a loss when they need something too, there is nowhere to keep things over a summer or between homes, broken things look like trash, and nobody wants to hand a laptop or a bike to a stranger without a record.

## What it does

One offline-first web app, nine stations, four settings (residence hall, school, households, community center). Same flow everywhere; the setting changes wording, item categories, drop points and how givers are grouped.

| Station | Who | What they do |
|---|---|---|
| **Organizer** | Program lead | Season timeline; storage now vs projected; **warehouse zones** (relay stock / stored for owners / repair bench) filled first-fit; published-seed **lottery**; **partner rulebook**; **charity handoff batches** with signed, printable receipts; tamper-evident custody ledger; QR labels; JSON/CSV export |
| **Pledge** | Anyone moving | **Give**, **Swap** ("I'd trade it for…"), or **Store** ("keep it until…", PIN); tick **Valuable**; get a code + QR label; look up **"Where did my things go?"** with your points and badges |
| **Intake** | Volunteers | Scan a label with the phone camera (works without signal); receive, store, weigh, **send to repair**, route to a partner; protected items record the handler and need the owner PIN to leave |
| **Repair** | Repair café volunteers | Queue with the reported problem; **Fixed** (back to stock as "good"), **Parts only** (recycled for materials), **Scrap**; minutes logged |
| **Swaps** | Participants | Offer one of your own items for a swap listing; owner accepts → both items reused; unmatched swaps can switch to give |
| **Move-in / Next class / Residents** | People who need things | Star items in ranked order; a lottery with a public seed decides; book a capped pickup slot |
| **Volunteers** | Everyone helping | Sign up for shifts, check in; a **staffing plan** turns the item count into hours needed per role and shows gaps |
| **Impact** | Organizer, school, judges | Pounds kept out of the landfill (interval), CO₂e (EPA WARM v16), reuse rate, rescued by repair, recycled, kept in use via storage, where every pound went, **honors board** |
| **Why Relay** | Judges | Comparison with existing projects |

## What's different (vs. existing projects)

| | Move-Out Relay | [dorm-reuse](https://github.com/jej41837/dorm-reuse) (mockup) | [MoveGood](https://github.com/im-pita/move-good) | Neighborhood giving groups (Buy Nothing / Freecycle style) |
|---|---|---|---|---|
| Settings | Residence halls, schools, households, community centers | Residence hall | Campus → local orgs | Neighborhood |
| Allocation rule | **Seeded lottery, serpentine rounds, public seed** | First-come-first-served, max 5 | Routes items to local orgs | Poster picks |
| Swaps | **Offer / accept, both items counted** | — | — | Via chat |
| Short-term storage | **Return date + owner PIN, own warehouse zone** | — | — | — |
| Repair bench | **Fixed / parts / scrap, minutes logged** | — | — | — |
| Valuables | **Tamper-evident handoff record, PIN at pickup** | — | — | — |
| Warehouse zones + volunteer staffing plan | **✓** | — | — | — |
| Charity handoffs | **Batches with signed receipts** | — | Drop-off suggestions | — |
| Points, badges, group board | **✓ (never affects allocation)** | — | — | — |
| Pounds kept out of landfill | **Interval, calibrated by scale readings** | — | — | — |
| CO₂e | **EPA WARM v16, per material, cited** | — | — | — |
| Works offline at the intake desk | **PWA, local-first** | — | — | — |
| Needs a cloud AI API key | — | — | Gemini | — |

Marketplace apps (CampusSwap, MoveOut Market, Penn Furniture Exchange, Buzz Bazaar) do person-to-person selling. Giving groups suit one person passing on one thing; Move-Out Relay is for a group of people moving in the same window, where someone has to manage storage, people, fairness, repairs, handoffs and a report.

## How the numbers work

**Weight.** Each category in [`src/data/catalog.js`](src/data/catalog.js) has a per-item weight *range* and a storage volume.
- Fewer than 2 scale readings in a category → `k × table low … k × table high`.
- 2+ readings → `k × mean ± 2 × sd × √k`, clamped to `k ×` the per-item bounds (table range widened by any reading outside it). Calibration narrows the interval; it never widens it beyond what was observed.

**CO₂e.** For each category mapped to a WARM material, avoided emissions per short ton = **WARM landfilling factor − WARM source-reduction factor** (baseline: the dumpster; alternative: reuse replaces buying new). Factors from EPA WARM Version 16 (December 2023):

| WARM material | Source reduction | Landfilling | Avoided (t CO₂e / short ton) | Exhibit |
|---|---|---|---|---|
| Portable electronic devices | −29.83 | 0.02 | 29.85 | Electronics, 1-5 |
| Flat-panel displays | −24.19 | 0.02 | 24.21 | Electronics, 1-5 |
| Electronic peripherals | −10.32 | 0.02 | 10.34 | Electronics, 1-5 |
| Hard-copy devices | −7.65 | 0.02 | 7.67 | Electronics, 1-5 |
| Medium-density fiberboard | −3.05 | −0.85 | 2.20 | Wood Products, 12-3 |
| Dimensional lumber | −2.11 | −0.92 | 1.19 | Wood Products, 12-3 |
| Carpet | −3.68 | 0.02 | 3.70 | Carpet, 3-4 |
| PP | −1.52 | 0.02 | 1.54 | Plastics, 5-3 |
| Mixed plastics | −1.87 | 0.02 | 1.89 | Plastics, 5-3 |
| Textbooks | −9.02 | 1.13 | 10.15 | Paper Products, 3-7 |

Source: [EPA WARM documentation chapters](https://www.epa.gov/waste-reduction-model/documentation-chapters-emissions-energy-and-economic-factors-used-waste).

**Honest limits.**
- WARM source reduction assumes one-for-one displacement of a new purchase, so CO₂e is an upper bound.
- Categories WARM v16 does not model (textiles, small appliances, mixed-material furniture, mirrors) count toward pounds but get **no** CO₂e claim; the report shows how many pounds that is.
- Flat-pack furniture uses the WARM MDF factor as a proxy; this is labelled in the catalog.
- Per-item weight ranges are typical retail specs for dorm-sized products and are meant to be replaced by intake scale readings.
- Swaps count **both** items as reused. Items stored for their owner and handed back are reported as "kept in use"; items taken apart at the repair bench are "recycled for materials". Neither is added to reused pounds or CO₂e.
- Partner items count as reused when routed; until the partner signs for the batch they still take up storage, and the report shows how many are waiting.
- PINs are stored only as SHA-256 hashes (salted with the item code); the custody ledger detects records edited, removed or reordered after the fact. This is a single-device offline tool: it does not stop someone with the device from wiping it.
- Points are derived from the record every time and never change anyone's place in the lottery.
- Not accepted, for safety: child car seats, cribs and bassinets, helmets, mattresses (shown in the app).
- Staffing estimates use fixed minutes per item (intake 3, pickup 2, sorting 1) and per-category bench minutes; they are planning figures, not measurements.
- All four demos are **simulated**, including scale readings, repair outcomes and volunteer sign-ups (see below).
- The QR encoder is our own dependency-free implementation (byte mode, versions 1–5). Its Reed–Solomon output is tested against the published "HELLO WORLD" 1-M example and its format bits against the standard table; a scan with a real phone camera is still to be done.

## The simulated seasons

**Organizer → Load simulated …** builds a season up to the end of pledging and intake (fixed seed, `src/core/demo.js`). The **Season timeline** then plays the rest one phase per click — Repair day → Swap week → Draw day → Pickup day → Charity handoff → Season report (`src/core/season.js`). Every protected item in the demos uses PIN `2468`. Results after the full season:

| Demo | Setup | Season result |
|---|---|---|
| **Residence hall** | 300 residents (55% pledge 1–4 items), 25 returning residents store things for the summer, 140 incoming students, 18 volunteers, 4 zones (two containers, a basement cage for summer storage, a repair corner) | **4,043–4,937 lb** kept out of the landfill · **3.69–5.21 t CO₂e** · 94% reuse rate · 13 items fixed at the repair bench · 22 stored items handed back · 4 partner batches signed for |
| **School** | Graduating class of 220 (uniforms, textbooks, calculators, backpacks), a 28-item science-lab move, 12 band instruments stored over summer, 160 grade-9 students, 14 volunteers (intake shift short-staffed by ~2.6 h in the plan) | **1,073–1,334 lb** · **1.46–1.76 t CO₂e** · 95% · 10 fixed · 8 instruments returned |
| **Households** | 60 houses plus a family moving house (5 items stored between homes), half of kids' clothes and bikes listed for swaps, 45 neighbors, 8 volunteers, a garage that overflows | **1,148–1,574 lb** · **0.73–1.07 t CO₂e** · 92% · 8 fixed · 6 stored items returned |
| **Community center** | 120 households and a church rummage club at a reuse day with a repair café (a quarter of items arrive broken), 80 residents, 20 volunteers, 4 partner charities | **1,381–1,986 lb** · **1.86–3.21 t CO₂e** · 90% · 19 fixed (11.3 bench hours) |

These seasons run in the unit tests (`all four demos play a full season with an intact custody ledger`), and one runs in the browser with the network cut (offline check).

## Running a season (residence hall example)

No server, no accounts, no budget beyond tape and a bathroom scale.

| When | Who | What they do in the app |
|---|---|---|
| March | Organizer | Host the app (GitHub Pages is free). **Organizer**: add warehouse zones (e.g. one 16-ft container ≈ 800 cu ft, a cage for summer storage, a repair corner), enter partner organizations with the categories, minimum condition and quantity each will accept. **Volunteers**: add shifts. |
| April | Residents | Open the link (poster QR in each hall), **Pledge**: give, swap or store items, write the code on tape. The organizer watches the *projected* storage meter and the staffing plan, and books space or recruits while items are still only pledged. |
| Move-out week | Volunteers | **Intake** on their phones, offline: scan or type the code, receive or store, weigh 2–3 items per category, send broken-but-fixable items to **Repair**, bulky items straight to a partner if storage is tight. Check in on **Volunteers**. |
| Repair day | Repair café | **Repair**: fixed / parts only / scrap, minutes logged. |
| Swap week | Residents | **Swaps**: accept or decline offers; switch unmatched items to give. |
| Summer | Organizer | Print **QR labels** for anything without a code. Announce the lottery seed (e.g. the draw date). |
| Early August | Incoming students | **Move-in**: star wanted items in order, pick a pickup slot. |
| Draw day | Organizer | **Run lottery**, auto-assign slots, publish the draw order. |
| Pickup day | Volunteers | **Intake**: *Picked up* (owner PIN for valuables), *Return to owner* for stored items. |
| After pickup | Organizer | **Send leftover stock to partners**; when each partner collects, *Partner collected* + signature → printable receipt. |
| September | Organizer | **Impact → Download report CSV** for the sustainability office; honors board for the halls. |

A school runs the same table on a shorter clock (June drop-off, late-August pickup by grade 9); a household or community center usually skips the lottery for small items and leans on **Swaps**, **Repair** and one pickup morning.

Known limits for a real pilot: data lives on one device at a time (import replaces, it does not merge), so a program runs on one shared intake device or one per drop point with separate reports; merging and live sync are on the roadmap.

## How we measure success

For a real program the app produces these directly:
- **Pounds kept out of the landfill (interval)** and **CO₂e avoided**, with the method and every factor shown.
- **Reuse rate** = reused ÷ (reused + recycled for materials + unusable), where reused = claimed + swapped + handed to a partner.
- **Rescued by repair**: items and pounds that only became reusable at the repair bench.
- **Kept in use**: pounds stored and handed back to their owners (reported separately).
- **Interval width before vs after spot-weighing**; **storage forecast error** (projected vs used cu ft); **staffing gap** (hours needed vs signed up).
- **Allocation fairness**: share of people who asked and got at least one item; nobody gets a second item before everyone who asked got a first.

## Run it

No build step, no dependencies.

```bash
node tools/serve.mjs 5178        # then open http://127.0.0.1:5178/
node --test test/*.test.js       # 41 unit tests: weights, CO2e, lottery, slots, partners, QR, SHA-256,
                                 # swaps, storage, custody ledger, repair, zones, batches, staffing,
                                 # points, season runner, all four seasons end to end
node tools/offline-check.mjs "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
                                 # headless browser: installs the service worker, cuts the network,
                                 # reloads, pledges offline (incl. PIN-protected storage), QR deep link,
                                 # plays a whole simulated season offline, label sheet (11 checks)
```

Any static host works (GitHub Pages included). Data lives in the browser's `localStorage`; use **Organizer → Export JSON / Import JSON** to move it between devices.

## Layout

```
index.html, styles.css, sw.js, manifest.webmanifest, icon.svg
src/data/catalog.js    item categories: weight range, volume, WARM material, note; not-accepted list
src/data/contexts.js   residence hall / school / households / community center settings
src/data/warm.js       EPA WARM v16 factors with exhibit references
src/core/store.js      item lifecycle, swaps, storage, custody ledger, partner batches
src/core/repair.js     repair bench: queue, outcomes, bench minutes
src/core/warehouse.js  zones and first-fit placement
src/core/staffing.js   volunteers, shifts, sign-ups, staffing plan
src/core/points.js     points, badges, group board
src/core/impact.js     weight interval, CO2e, storage use, report
src/core/allocate.js   seeded lottery with serpentine rounds
src/core/slots.js      pickup slots with capacity
src/core/partners.js   partner rulebook and routing
src/core/qr.js         dependency-free QR encoder (SVG)
src/core/sha256.js     dependency-free SHA-256 for PINs and the custody hash chain
src/core/demo.js       four simulated programs
src/core/season.js     season runner (one phase per click)
src/app.js             UI
test/                  node:test unit tests
tools/                 local server, offline end-to-end check
```

## Roadmap

- Scan-test printed labels with real phones (iOS + Android camera apps)
- Multi-device merge and sync without a paid backend
- A small real weighing experiment to replace simulated readings

## License

MIT
