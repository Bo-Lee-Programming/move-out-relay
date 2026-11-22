# Move-Out Relay

**Relay dorm move-out items to next year's move-in, offline, with diverted-pound and CO₂e numbers anyone can audit.**

Built for **Arbiter Hacks V1 — Theme Track "Rethinking Waste"**. This is a new project created during the submission period (the hackathon opened 2026-10-20; the first commit in this repository is from 2026-11-09).

## The waste problem

Every May, residence halls throw out furniture, mini fridges, bedding and textbooks that next year's students will buy new in August.
Campus programs already move large volumes:

| Program | Reported volume | Source |
|---|---|---|
| University of Arizona move-out sale, spring 2026 | ~421,000 lb (≈300,000 lb furniture + 120,000 lb smaller items), 60 shipping containers | [UA News, 2026-06-02](https://news.arizona.edu/employee-news/record-breaking-dorm-move-out-rummage-sale-diverts-thousands-pounds-landfills) |
| University of Washington SCRAM, June 2025 | 59,718 lb; +85% vs 2024; warehouse filled up; 80+ tons from residential facilities still landfilled that week | [UW Sustainability](https://sustainability.uw.edu/blog/30-tons-material-reused-scram) |
| University of San Diego EcoExit | 4.3 tons year one, 8.5+ tons year two; storage grew from 3 to 6 pods | [Inside Higher Ed, 2026-05-29](https://www.insidehighered.com/news/student-success/college-experience/2026/05/29/students-rethink-campus-move-out-waste) |
| UIUC Dump and Run | ~10,000 lb *estimated from average pallet weights* (150–250 lb/pallet) | [UIUC iCAP](https://icap.sustainability.illinois.edu/project-updates/2610) |

The same pain points repeat in these reports: **storage overflows**, **weights are estimated from pallet averages**, and there is a **three-month gap** between move-out and move-in where items sit in storage and the incoming students don't know what exists.

## What it does

One offline-first web app with four stations along the chain:

1. **Move-out** — a resident pledges an item (category, condition, optional photo) and gets a code like `MR-0042` plus a QR label to tape on it.
2. **Intake desk** — volunteers in basements and loading docks (often without signal) scan a label with the phone's own camera to open that item, receive it, mark it unusable, **spot-weigh** a few per category, or hand it to the partner the rulebook suggests.
3. **Move-in** — incoming students star the items they want, *ranked*, and book a pickup slot. No refresh-racing.
4. **Organizer** — storage volume vs capacity (now and projected from pledges), a **published-seed lottery**, slot auto-assignment, a **partner rulebook** (category, minimum condition, capacity) that routes leftovers after move-in, printable QR label sheets, JSON/CSV export.

Plus an **Impact report**: diverted pounds as an interval, CO₂e avoided with EPA WARM v16 factors, reuse rate, where every pound went (students vs each partner), line-by-line basis.

## What's different (vs. existing projects)

| | Move-Out Relay | [dorm-reuse](https://github.com/jej41837/dorm-reuse) (mockup) | [MoveGood](https://github.com/im-pita/move-good) |
|---|---|---|---|
| Move-out pledge with photo + category | ✓ | ✓ | ✓ |
| Incoming students reserve items | ✓ | ✓ | — |
| Allocation rule | **Seeded lottery, serpentine rounds, public seed** | First-come-first-served, max 5 | Routes items to local orgs |
| Pickup time slots with capacity | **✓** | — | — |
| Diverted pounds | **Interval, calibrated by scale readings** | — | — |
| CO₂e | **EPA WARM v16, per material, cited** | — | — |
| Storage overflow warning (cu ft) | **✓** | — | — |
| Works offline at the intake desk | **PWA, local-first** | — | — |
| QR labels, scanned with any phone camera | **✓** | — | — |
| Partner rules: category, condition, capacity | **✓** | — | Category rules per org |
| Needs a cloud AI API key | — | — | Gemini |

Marketplace apps (CampusSwap, MoveOut Market, Penn Furniture Exchange, Buzz Bazaar) do student-to-student selling; Move-Out Relay is for the program that runs the collection. The same table is in the app under **Why Relay**.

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
- The demo hall is **simulated**, including its scale readings (see below).
- The QR encoder is our own dependency-free implementation (byte mode, versions 1–5). Its Reed–Solomon output is tested against the published "HELLO WORLD" 1-M example and its format bits against the standard table; a scan with a real phone camera is still to be done.

## The simulated demo hall

**Organizer → Load simulated demo hall** builds one residence hall's season from a fixed seed (`src/core/store.js`, `demoState`):
- 300 residents, 55% pledge something, 1–4 items each → **436 pledged items** (~5,500 lb at table midpoints, ~18 lb per resident). For scale: UW SCRAM 2025 diverted 59,718 lb from 8,800 residents, about 6.8 lb per resident.
- At intake 86% arrive, 6% are unusable, the rest never show up; up to 3 items per category are spot-weighed (68 readings).
- About a third of bulky furniture goes straight to the furniture bank during move-out week.
- 140 incoming students wish for 2–6 items each, weighted toward what new residents look for (mini fridges, microwaves, lamps, storage).
- Booked storage: 1,200 cu ft, which the projection flags at 92%.

Running the season end to end (lottery seed `2027-08-01`, cap 3, all reserved items picked up, leftovers routed) gives: 207 items to 131 students, 9 students unmet; 337 items diverted, **3,990–5,083 lb** (best 4,537 lb), **3.63–4.81 t CO₂e**, 91% reuse rate; 30 items (mostly foam mattress toppers) have no partner. This run is a unit test (`demo: full season runs end to end at hall scale`).

## How we measure success

For a real program the app produces these directly:
- **Diverted pounds (interval)** and **CO₂e avoided**, with the method and every factor shown.
- **Reuse rate** = reused ÷ (reused + unusable).
- **Interval width before vs after spot-weighing**: how much more certain the reported number is than a pallet-average estimate.
- **Storage forecast error**: projected cu ft at pledge time vs. cu ft actually used.
- **Allocation fairness**: share of incoming students who got at least one item; nobody gets a second item before everyone who asked got a first.

## Running a season with a student club

No server, no accounts, no budget beyond tape and a bathroom scale.

| When | Who | What they do in the app |
|---|---|---|
| March | Organizer | Host the app (GitHub Pages is free). **Organizer**: set storage capacity (e.g. one 16-ft container ≈ 800 cu ft), enter partner organizations with the categories, minimum condition and quantity each will accept. |
| April | Residents | Open the link (poster QR in each hall), **Move-out**: pledge items, write the code on tape. The organizer watches the *projected* storage meter and books extra space or warns partners while items are still only pledged. |
| Move-out week | 2–4 volunteers per drop point | **Intake desk** on their phones, offline: scan or type the code, *Receive*, weigh 2–3 items per category on a bathroom scale, send bulky items straight to the suggested partner if storage is tight. Each shift hands the same intake phone to the next, and saves **Organizer → Export JSON** as a backup. |
| Summer | Organizer | Print **QR labels** for anything without a code. Announce the lottery seed (e.g. the draw date). |
| Early August | Incoming students | **Move-in**: star wanted items in order, pick a pickup slot. |
| Draw day | Organizer | **Run lottery**, auto-assign slots, publish the draw order. |
| Move-in | Volunteers | **Intake desk**: *Picked up*. Afterwards **Organizer → send unreserved stock to partners**. |
| September | Organizer | **Impact report → Download report CSV** for the sustainability office: diverted pounds as an interval, CO₂e with every factor cited, what went where, and what had no taker. |

Known limits for a real pilot: data lives on one device at a time (import replaces, it does not merge), so a program runs on one shared intake device or one per drop point with separate reports; merging and live sync are on the roadmap.

## Run it

No build step, no dependencies.

```bash
node tools/serve.mjs 5178        # then open http://127.0.0.1:5178/
node --test test/*.test.js       # 26 unit tests: weights, CO2e, lottery, slots, partners, QR encoder, state
node tools/offline-check.mjs "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
                                 # headless browser: installs the service worker, cuts the network,
                                 # reloads, pledges an item offline, checks the impact report,
                                 # QR deep link and label sheet (9 checks)
```

Any static host works (GitHub Pages included). Data lives in the browser's `localStorage`; use **Organizer → Export JSON / Import JSON** to move it between devices.

## Layout

```
index.html, styles.css, sw.js, manifest.webmanifest, icon.svg
src/data/catalog.js   item categories: weight range, volume, WARM material, note
src/data/warm.js      EPA WARM v16 factors with exhibit references
src/core/impact.js    weight interval, CO2e, storage use
src/core/allocate.js  seeded lottery with serpentine rounds
src/core/slots.js     pickup slots with capacity
src/core/partners.js  partner rulebook and routing
src/core/qr.js        dependency-free QR encoder (SVG)
src/core/store.js     state transitions, simulated demo hall
src/app.js            UI
test/                 node:test unit tests
tools/                local server, offline end-to-end check
```

## Roadmap

- Scan-test printed labels with real phones (iOS + Android camera apps)
- Multi-device sync without a paid backend
- A small real weighing experiment to replace simulated readings

## License

MIT
