# Move-Out Relay

**When many people move at once, usable things get thrown out. Move-Out Relay passes them on: give it, swap it, or store it until you need it again — offline, with a tamper-evident record for valuables and pound/CO₂e numbers anyone can audit.**

Works for **residence halls** (end-of-year move-out), **schools** (graduating classes, end-of-term uniforms and textbooks, lab and office moves) and **neighborhoods** (moving house, outgrown kids' things, garage clear-outs). "Waste" here means discarded objects and resources.

Built for **Arbiter Hacks V1 — Theme Track "Rethinking Waste"**. This is a new project created during the submission period (the hackathon opened 2026-10-20; the first commit in this repository is from 2026-11-09).

## The waste problem

Every May, residence halls throw out furniture, mini fridges, bedding and textbooks that next year's students will buy new in August. Schools see the same with uniforms, textbooks and calculators each June, and families with kids' clothes, toys, strollers and bikes that are outgrown long before they wear out.
Campus programs already move large volumes:

| Program | Reported volume | Source |
|---|---|---|
| University of Arizona move-out sale, spring 2026 | ~421,000 lb (≈300,000 lb furniture + 120,000 lb smaller items), 60 shipping containers | [UA News, 2026-06-02](https://news.arizona.edu/employee-news/record-breaking-dorm-move-out-rummage-sale-diverts-thousands-pounds-landfills) |
| University of Washington SCRAM, June 2025 | 59,718 lb; +85% vs 2024; warehouse filled up; 80+ tons from residential facilities still landfilled that week | [UW Sustainability](https://sustainability.uw.edu/blog/30-tons-material-reused-scram) |
| University of San Diego EcoExit | 4.3 tons year one, 8.5+ tons year two; storage grew from 3 to 6 pods | [Inside Higher Ed, 2026-05-29](https://www.insidehighered.com/news/student-success/college-experience/2026/05/29/students-rethink-campus-move-out-waste) |
| UIUC Dump and Run | ~10,000 lb *estimated from average pallet weights* (150–250 lb/pallet) | [UIUC iCAP](https://icap.sustainability.illinois.edu/project-updates/2610) |

Organizers keep hitting the same problems: **storage overflows**, **weights are estimated from pallet averages**, and the good items go to whoever refreshes fastest. Participants have their own reasons to throw things out instead: giving feels like a loss when they need something too, there is nowhere to keep things over a summer or a move, and nobody wants to hand a laptop or a bike to a stranger without a record.

## What it does

One offline-first web app. Same flow in every setting; the setting changes wording, item categories and drop points.

1. **Pledge** — pick **Give**, **Swap** ("I'd trade it for…") or **Store** ("keep it until…, PIN-protected"); tick **Valuable** for laptops, bikes, instruments. Get a code like `MR-0042` and a QR label. Any giver can look up **"Where did my things go?"** by name or room.
2. **Intake** — volunteers in basements and loading docks (often without signal) scan a label with the phone's own camera, receive or store the item, **spot-weigh** a few per category, hand bulky items to the partner the rulebook suggests. Protected items (valuables and stored things) record the volunteer's name at every handoff and need the owner's PIN to leave.
3. **Swaps** — a board of items open for trade. Offer one of your own pledged items; when the owner accepts, both items count as reused. Unmatched swap items can switch to Give.
4. **Move-in / Next class / Neighbors** — people who need things star them, *ranked*, and book a pickup slot. A **published-seed lottery** decides; no refresh-racing.
5. **Organizer** — load a setting, storage volume vs capacity (now and projected, including stored items and overdue collections), the lottery, a **tamper-evident custody ledger** (SHA-256 hash chain, verified on screen and on import), a **partner rulebook** (category, minimum condition, capacity) that routes leftovers, printable QR labels, JSON/CSV export.
6. **Impact** — pounds kept out of the landfill as an interval, CO₂e avoided with EPA WARM v16 factors, reuse rate, where every pound went (lottery, swaps, each partner), and storage reported **separately** as "kept in use" with no CO₂e claim.

## What's different (vs. existing projects)

| | Move-Out Relay | [dorm-reuse](https://github.com/jej41837/dorm-reuse) (mockup) | [MoveGood](https://github.com/im-pita/move-good) | Neighborhood giving groups (Buy Nothing / Freecycle style) |
|---|---|---|---|---|
| Settings | Residence halls, schools, neighborhoods | Residence hall | Campus → local orgs | Neighborhood |
| Allocation rule | **Seeded lottery, serpentine rounds, public seed** | First-come-first-served, max 5 | Routes items to local orgs | Poster picks |
| Swaps | **Offer / accept, both items counted** | — | — | Via chat |
| Short-term storage | **Return date + owner PIN, counted in capacity** | — | — | — |
| Valuables | **Tamper-evident handoff record, PIN at pickup** | — | — | — |
| Pickup time slots with capacity | **✓** | — | — | — |
| Pounds kept out of landfill | **Interval, calibrated by scale readings** | — | — | — |
| CO₂e | **EPA WARM v16, per material, cited** | — | — | — |
| Storage overflow warning (cu ft) | **✓** | — | — | — |
| "Where did my things go?" | **✓** | — | — | — |
| QR labels, scanned with any phone camera | **✓** | — | — | — |
| Works offline at the intake desk | **PWA, local-first** | — | — | — |
| Needs a cloud AI API key | — | — | Gemini | — |

Marketplace apps (CampusSwap, MoveOut Market, Penn Furniture Exchange, Buzz Bazaar) do person-to-person selling. Giving groups suit one person passing on one thing; Move-Out Relay is for a group of people moving in the same window, where someone has to manage storage, fairness, handoffs and a report. The same table is in the app under **Why Relay**.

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
- Swaps count **both** items as reused. Items stored for their owner and handed back are reported as "kept in use", never added to reused pounds or CO₂e.
- PINs are stored only as SHA-256 hashes (salted with the item code); the custody ledger detects records edited, removed or reordered after the fact. This is a single-device offline tool: it does not stop someone with the device from wiping it.
- Not accepted, for safety: child car seats, cribs and bassinets, helmets, mattresses (shown in the app).
- All three demos are **simulated**, including their scale readings (see below).
- The QR encoder is our own dependency-free implementation (byte mode, versions 1–5). Its Reed–Solomon output is tested against the published "HELLO WORLD" 1-M example and its format bits against the standard table; a scan with a real phone camera is still to be done.

## The simulated demos

**Organizer → Load simulated …** builds one season from a fixed seed (`src/core/store.js`). Every protected item in the demos uses PIN `2468`. Running each season end to end (lottery seed `2027-08-01`, cap 3, every reservation picked up, every stored item returned, leftovers routed to partners) gives:

| Demo | Setup | Season result |
|---|---|---|
| **Residence hall** | 300 residents, 55% pledge 1–4 items (452 items; ~18 lb per resident at table midpoints, vs 6.8 lb per resident at UW SCRAM 2025); some monitors, fridges and rugs listed for swaps; laptops flagged valuable; 25 returning residents store things for the summer; 140 incoming students; 1,200 cu ft booked (projection flags 90%) | 202 items to 126 students (14 unmet) · 12 items swapped · **3,998–5,252 lb** kept out of the landfill · **4.10–5.67 t CO₂e** · 92% reuse rate · 25 stored items (248–428 lb) kept in use · 87 custody records, chain intact |
| **School** | Graduating class of 220 (uniforms, textbooks, calculators, backpacks), a science-lab move of 28 items, a third of uniforms listed for size swaps, 12 band instruments stored over summer (valuable), 160 grade-9 students, one 400 cu ft storeroom | 186 items to 142 students · 44 items swapped · **1,093–1,460 lb** · **1.79–2.31 t CO₂e** · 96% reuse rate · 12 instruments returned · 64 custody records, chain intact |
| **Neighborhood** | 60 households (kids' clothes, toys, books, bikes, tools) plus one family moving house; half of kids' clothes and bikes listed for swaps; bikes and laptops valuable; 6 households store bikes/tools while away; 45 neighbors; one 300 cu ft community-center room | 57 items to 40 neighbors · 38 items swapped · **1,012–1,466 lb** · **0.75–1.13 t CO₂e** · 89% reuse rate · 6 stored items returned · 41 custody records, chain intact |

These runs are unit tests (`all three demos run a full season with an intact custody ledger`).

## How we measure success

For a real program the app produces these directly:
- **Diverted pounds (interval)** and **CO₂e avoided**, with the method and every factor shown.
- **Reuse rate** = reused ÷ (reused + unusable), where reused = claimed + swapped + handed to a partner.
- **Kept in use** = pounds stored and handed back to their owners (reported separately).
- **Swap rate**: share of swap listings that found a match; how many participants gave *and* received.
- **Interval width before vs after spot-weighing**: how much more certain the reported number is than a pallet-average estimate.
- **Storage forecast error**: projected cu ft at pledge time vs. cu ft actually used.
- **Allocation fairness**: share of incoming students who got at least one item; nobody gets a second item before everyone who asked got a first.

## Running a season (residence hall example)

No server, no accounts, no budget beyond tape and a bathroom scale.

| When | Who | What they do in the app |
|---|---|---|
| March | Organizer | Host the app (GitHub Pages is free). **Organizer**: set storage capacity (e.g. one 16-ft container ≈ 800 cu ft), enter partner organizations with the categories, minimum condition and quantity each will accept. |
| April | Residents | Open the link (poster QR in each hall), **Pledge**: give, swap or store items, write the code on tape. The organizer watches the *projected* storage meter and books extra space or warns partners while items are still only pledged. |
| Move-out week | 2–4 volunteers per drop point | **Intake** on their phones, offline: scan or type the code, *Receive*, weigh 2–3 items per category on a bathroom scale, send bulky items straight to the suggested partner if storage is tight. Each shift hands the same intake phone to the next, and saves **Organizer → Export JSON** as a backup. |
| Summer | Organizer | Print **QR labels** for anything without a code. Announce the lottery seed (e.g. the draw date). |
| Early August | Incoming students | **Move-in**: star wanted items in order, pick a pickup slot. |
| Draw day | Organizer | **Run lottery**, auto-assign slots, publish the draw order. |
| Move-in | Volunteers | **Intake**: *Picked up* (owner PIN for valuables), *Return to owner* for stored items. Afterwards **Organizer → send unreserved stock to partners**. |
| September | Organizer | **Impact report → Download report CSV** for the sustainability office: diverted pounds as an interval, CO₂e with every factor cited, what went where, and what had no taker. |

A school runs the same table on a shorter clock (June drop-off, late-August pickup by grade 9); a neighborhood usually skips the lottery for small items and uses **Swaps** plus one pickup morning.

Known limits for a real pilot: data lives on one device at a time (import replaces, it does not merge), so a program runs on one shared intake device or one per drop point with separate reports; merging and live sync are on the roadmap.

## Run it

No build step, no dependencies.

```bash
node tools/serve.mjs 5178        # then open http://127.0.0.1:5178/
node --test test/*.test.js       # 35 unit tests: weights, CO2e, lottery, slots, partners, QR, SHA-256,
                                 # swaps, storage, custody ledger, all three demo seasons
node tools/offline-check.mjs "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
                                 # headless browser: installs the service worker, cuts the network,
                                 # reloads, pledges an item offline, checks the impact report,
                                 # PIN-protected storage pledge, QR deep link and label sheet (10 checks)
```

Any static host works (GitHub Pages included). Data lives in the browser's `localStorage`; use **Organizer → Export JSON / Import JSON** to move it between devices.

## Layout

```
index.html, styles.css, sw.js, manifest.webmanifest, icon.svg
src/data/catalog.js   item categories: weight range, volume, WARM material, note; not-accepted list
src/data/contexts.js  residence hall / school / neighborhood wording, categories, drop points
src/data/warm.js      EPA WARM v16 factors with exhibit references
src/core/impact.js    weight interval, CO2e, storage use
src/core/allocate.js  seeded lottery with serpentine rounds
src/core/slots.js     pickup slots with capacity
src/core/partners.js  partner rulebook and routing
src/core/qr.js        dependency-free QR encoder (SVG)
src/core/sha256.js    dependency-free SHA-256 for PINs and the custody hash chain
src/core/store.js     state transitions, swaps, storage, custody ledger, three simulated demos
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
