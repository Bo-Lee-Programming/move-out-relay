// Simulated seasons for the four settings (clearly labelled as simulated in the UI).
// A demo starts right after pledging and intake; the season runner (season.js) plays the rest.
import { byId } from '../data/catalog.js';
import { mulberry32, seedFromString, shuffle } from './allocate.js';
import { makeSlots } from './slots.js';
import { partnerLoad, rejectReason } from './partners.js';
import { emptyState, addItem, setStatus, addWeighing, addStudent, proposeSwap, sendToPartner, isProtected } from './store.js';
import { sendToRepair, isRepairable } from './repair.js';
import { addVolunteer, addShift, signUp, checkIn } from './staffing.js';
import { addZone } from './warehouse.js';

/** PIN used for every protected item in the simulated demos, so a presenter can show a pickup. */
export const DEMO_PIN = '2468';
export const STAFF = 'Intake volunteer';
const NAMES = ['Alex K.', 'Bea M.', 'Chidi O.', 'Dana R.', 'Eun-ji P.', 'Farah S.', 'Gabe L.', 'Hiro T.', 'Ines V.', 'Jonah W.', 'Kavya N.', 'Liam B.', 'Mei C.', 'Nora D.', 'Omar F.', 'Pia G.', 'Quentin H.', 'Rosa J.', 'Sami A.', 'Tess E.', 'Uma I.', 'Vik Q.', 'Wren U.', 'Yara Z.'];
const ISSUES = {
  Appliances: ['does not power on', 'loose door seal', 'frayed cord', 'rattles when running'],
  Electronics: ['cracked case', 'no signal on one input', 'missing power adapter', 'sticky keys'],
  Furniture: ['wobbly leg', 'missing screws', 'drawer off its runner', 'loose armrest'],
  other: ['flat tire and loose chain', 'broken zipper', 'stuck wheel', 'needs a clean and tune-up'],
};

export function rngFor(seed) {
  const rng = mulberry32(seedFromString(seed));
  const weighted = (table, allowed = Object.keys(table)) => {
    const total = allowed.reduce((a, k) => a + (table[k] || 0), 0);
    let r = rng() * total;
    for (const k of allowed) { if ((r -= table[k] || 0) < 0) return k; }
    return allowed[allowed.length - 1];
  };
  return { rng, weighted, pick: (arr) => arr[Math.floor(rng() * arr.length)] };
}

function simulate(o) {
  const { rng, weighted, pick } = rngFor(o.seed);
  const t0 = `${o.dates.intake}T15:00:00.000Z`;
  let s = { ...emptyState(o.context), partners: o.partners, slots: o.slots };
  for (const z of o.zones) s = addZone(s, z);
  const cond = () => ['like new', 'good', 'good', 'good', 'worn', 'worn'][Math.floor(rng() * 6)];

  // Volunteers and shifts; sign-ups fill 60–100% of each shift so the staffing plan shows real gaps.
  const vols = [];
  for (const n of NAMES.slice(0, o.volunteers)) { const r = addVolunteer(s, n); s = r.state; vols.push(r.id); }
  for (const sh of o.shifts) s = addShift(s, sh);
  for (const sh of s.shifts) {
    const want = Math.max(1, Math.round(sh.need * (0.6 + rng() * 0.4)));
    const pool = shuffle(vols, rng);
    for (const v of pool.slice(0, want)) s = signUp(s, sh.id, v);
    if (sh.role === 'intake') for (const v of s.signups[sh.id]) if (rng() < 0.9) s = checkIn(s, sh.id, v); // intake already happened
  }

  // Givers pledge; some categories are often listed for swapping, some are flagged valuable.
  for (const g of o.givers) {
    for (let r = 0; r < g.count; r++) {
      if (rng() >= g.participation) continue;
      const n = g.fixed || 1 + Math.floor(rng() * g.perMax);
      for (let k = 0; k < n; k++) {
        const categoryId = weighted(g.mix);
        const mode = rng() < (o.swapShare?.[categoryId] || 0) ? 'swap' : 'give';
        const valuable = (o.valuable || []).includes(categoryId);
        s = addItem(s, { categoryId, condition: cond(), donor: g.donor(r), dropPoint: o.drops[r % o.drops.length], photo: `assets/items/${categoryId}.jpg`, mode, valuable, pin: valuable ? DEMO_PIN : '', wants: mode === 'swap' ? (o.wants?.[categoryId] || 'anything similar') : '' }, t0);
      }
    }
  }
  // Intake and triage: most arrive; broken-but-fixable items go to the repair bench; some are unusable.
  for (const it of s.items) {
    const r = rng();
    const by = isProtected(it) ? STAFF : '';
    if (r < o.arrive) {
      if (rng() < o.broken && isRepairable(it.categoryId) && it.mode === 'give') {
        const issues = ISSUES[byId(it.categoryId).group] || ISSUES.other;
        s = sendToRepair(s, it.id, pick(issues), t0, { by });
      } else s = setStatus(s, it.id, 'received', t0, { by });
    } else if (r < o.arrive + o.unusable && !it.valuable) s = setStatus(s, it.id, 'landfill', t0, { by });
  }
  // Spot-weigh up to 3 items per category (simulated readings inside the table range).
  const perCat = {};
  for (const it of s.items.filter((i) => ['received', 'repair'].includes(i.status))) {
    if ((perCat[it.categoryId] = (perCat[it.categoryId] || 0) + 1) > 3) continue;
    const c = byId(it.categoryId);
    s = addWeighing(s, it.id, Math.round((c.lbsLow + rng() * (c.lbsHigh - c.lbsLow)) * 10) / 10, t0);
  }
  // Bulky items that storage cannot hold go straight to a partner (an open handoff batch).
  if (o.early) {
    for (const it of s.items.filter((i) => i.status === 'received' && i.mode === 'give' && byId(i.categoryId).group === o.early.group)) {
      const p = s.partners[o.early.partner];
      if (rng() < o.early.share && !rejectReason(p, it, partnerLoad(s.items))) s = sendToPartner(s, it.id, p.id, t0, { by: isProtected(it) ? STAFF : '' });
    }
  }
  // Swap offers: someone else offers one of their own pledged items. Owners decide during swap week.
  for (const want of s.items.filter((i) => i.mode === 'swap' && i.status === 'received')) {
    if (rng() >= o.swapMatch) continue;
    const pool = s.items.filter((i) => i.status === 'received' && i.donor !== want.donor && i.id !== want.id && i.mode !== 'store'
      && (i.mode === 'swap' || byId(i.categoryId).group === byId(want.categoryId).group));
    if (pool.length) s = proposeSwap(s, pick(pool).id, want.id, t0);
  }
  // Short-term storage: owners leave things to collect later, protected by a PIN.
  if (o.store) {
    for (let k = 0; k < o.store.count; k++) {
      s = addItem(s, { categoryId: weighted(o.store.mix), condition: cond(), donor: o.store.owner(k), dropPoint: o.drops[k % o.drops.length], mode: 'store', returnBy: o.store.returnBy, pin: DEMO_PIN }, t0);
      s = setStatus(s, s.items.at(-1).id, 'stored', t0, { by: STAFF });
    }
  }
  // People who want things star 2–6 available items, weighted toward what they actually look for.
  for (let k = 0; k < o.receivers.count; k++) s = addStudent(s, o.receivers.name(k), t0);
  const byCat = {};
  for (const it of s.items.filter((i) => i.status === 'received' && i.mode === 'give')) (byCat[it.categoryId] = byCat[it.categoryId] || []).push(it.id);
  const cats = Object.keys(byCat);
  s = {
    ...s,
    students: s.students.map((st) => {
      const wishes = [];
      const want = 2 + Math.floor(rng() * 5);
      for (let t = 0; t < want * 3 && wishes.length < want && cats.length; t++) {
        const pick2 = byCat[weighted(o.receivers.demand, cats)];
        const id = pick2[Math.floor(rng() * pick2.length)];
        if (!wishes.includes(id)) wishes.push(id);
      }
      return { ...st, wishes };
    }),
  };
  return { ...s, season: { seed: o.seed, step: 1, dates: o.dates, contacts: o.contacts } };
}

const shiftsFor = (d, place, plan) => plan.flatMap(([role, day, times, need]) => times.map(([start, end]) => ({ date: d[day], start, end, role, place: place[role] || '', need })));

export function demoState({ seed = 'demo-hall-2027' } = {}) {
  const dates = { intake: '2027-05-10', repair: '2027-05-15', swap: '2027-05-20', draw: '2027-08-01', pickup: '2027-08-20', partners: '2027-08-23', report: '2027-08-31' };
  return simulate({
    seed, context: 'dorm', dates,
    zones: [{ name: 'Container A (16 ft)', cuft: 800, kind: 'relay' }, { name: 'Container B (8 ft)', cuft: 300, kind: 'relay' }, { name: 'Basement cage: summer storage', cuft: 150, kind: 'owner' }, { name: 'Repair bench corner', cuft: 80, kind: 'repair' }],
    partners: [
      { id: 'P1', name: 'Campus Free Store', accepts: ['textbook', 'kitchenware', 'small_plastics', 'storage_bin', 'desk_lamp', 'mirror', 'peripheral', 'fan', 'small_appliance'], minCondition: 'worn', capacity: 120 },
      { id: 'P2', name: 'Community Furniture Bank', accepts: ['bookshelf', 'side_table', 'wood_furniture', 'desk_chair', 'futon'], minCondition: 'good', capacity: 40 },
      { id: 'P3', name: 'Neighborhood Thrift (clothing & bedding)', accepts: ['clothing_bag', 'bedding', 'rug'], minCondition: 'good', capacity: 150 },
      { id: 'P4', name: 'Electronics Refurbisher', accepts: ['monitor_tv', 'laptop_tablet', 'printer', 'microwave', 'mini_fridge'], minCondition: 'worn', capacity: 60 },
    ],
    contacts: { P1: 'J. Ortiz (Free Store)', P2: 'M. Chen (Furniture Bank)', P3: 'R. Patel (Thrift)', P4: 'S. Kim (Refurbisher)' },
    slots: [...makeSlots({ date: dates.pickup, capacity: 8 }), ...makeSlots({ date: '2027-08-21', capacity: 8 })],
    drops: ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'],
    volunteers: 18,
    shifts: shiftsFor(dates, { intake: 'North Hall lobby', repair: 'Repair bench corner', sorting: 'Container A', pickup: 'Container A' }, [
      ['intake', 'intake', [['09:00', '13:00'], ['13:00', '17:00']], 4], ['repair', 'repair', [['10:00', '14:00']], 4],
      ['sorting', 'partners', [['09:00', '12:00']], 3], ['pickup', 'pickup', [['10:00', '13:00'], ['13:00', '16:00']], 5],
    ]),
    givers: [{
      count: 300, participation: 0.55, perMax: 4,
      donor: (r) => `Room ${['N', 'S'][r % 2]}-${100 + Math.floor(r / 2)}`,
      mix: { textbook: 10, clothing_bag: 9, bedding: 7, storage_bin: 7, small_plastics: 6, desk_lamp: 5, kitchenware: 5, small_appliance: 4, fan: 4, mini_fridge: 3, microwave: 3, rug: 3, peripheral: 3, side_table: 2, bookshelf: 2, desk_chair: 2, mirror: 2, mattress_topper: 2, monitor_tv: 1.5, futon: 1, laptop_tablet: 0.5, printer: 1, wood_furniture: 1 },
    }],
    swapShare: { monitor_tv: 0.3, mini_fridge: 0.15, rug: 0.15 },
    wants: { monitor_tv: 'a desk lamp or storage bins', mini_fridge: 'a microwave', rug: 'a fan or a lamp' },
    valuable: ['laptop_tablet'],
    arrive: 0.86, unusable: 0.05, broken: 0.12,
    early: { group: 'Furniture', partner: 1, share: 0.35 },
    swapMatch: 0.8,
    store: { count: 25, returnBy: '2027-08-25', owner: (k) => `Returning resident ${k + 1}`, mix: { mini_fridge: 4, storage_bin: 5, desk_lamp: 3, rug: 2, fan: 3, monitor_tv: 2, clothing_bag: 3 } },
    receivers: {
      count: 140, name: (k) => `Student ${k + 1}`,
      demand: { mini_fridge: 10, microwave: 8, desk_lamp: 6, storage_bin: 6, fan: 6, rug: 5, bookshelf: 5, side_table: 4, desk_chair: 5, mirror: 4, monitor_tv: 5, small_appliance: 4, kitchenware: 3, bedding: 2, textbook: 2, small_plastics: 3, futon: 3, laptop_tablet: 6, printer: 2, peripheral: 2, wood_furniture: 2, clothing_bag: 1, mattress_topper: 1 },
    },
  });
}

export function demoSchool({ seed = 'demo-school-2027' } = {}) {
  const dates = { intake: '2027-06-12', repair: '2027-06-16', swap: '2027-06-18', draw: '2027-08-20', pickup: '2027-08-28', partners: '2027-08-30', report: '2027-09-03' };
  return simulate({
    seed, context: 'school', dates,
    zones: [{ name: 'Room 114 storeroom', cuft: 300, kind: 'relay' }, { name: 'Music room lockers', cuft: 40, kind: 'owner' }, { name: 'Tech lab bench', cuft: 60, kind: 'repair' }],
    partners: [
      { id: 'P1', name: 'School clothing closet', accepts: ['uniform', 'backpack', 'clothing_bag'], minCondition: 'good', capacity: 200 },
      { id: 'P2', name: 'District surplus office', accepts: ['lab_equipment', 'filing_cabinet', 'desk_chair', 'bookshelf', 'side_table', 'monitor_tv', 'printer'], minCondition: 'worn', capacity: 60 },
      { id: 'P3', name: 'Library book sale', accepts: ['textbook', 'kids_books'], minCondition: 'worn', capacity: 300 },
    ],
    contacts: { P1: 'Ms. Alvarez (clothing closet)', P2: 'D. Brooks (district surplus)', P3: 'Friends of the Library' },
    slots: makeSlots({ date: dates.pickup, start: '15:00', end: '18:00', minutes: 20, capacity: 10 }),
    drops: ['Front office', 'Gym foyer', 'Science wing storeroom'],
    volunteers: 14,
    shifts: shiftsFor(dates, { intake: 'Gym foyer', repair: 'Tech lab', sorting: 'Room 114', pickup: 'Gym foyer' }, [
      ['intake', 'intake', [['14:30', '17:30']], 5], ['repair', 'repair', [['15:00', '18:00']], 3],
      ['sorting', 'partners', [['09:00', '11:00']], 2], ['pickup', 'pickup', [['15:00', '18:00']], 5],
    ]),
    givers: [
      { count: 220, participation: 0.6, perMax: 3, donor: (r) => `Senior ${r + 1}`, mix: { uniform: 10, textbook: 10, calculator: 5, backpack: 4, instrument: 1, laptop_tablet: 0.5, clothing_bag: 1 } },
      { count: 1, participation: 1, fixed: 28, donor: () => 'Science department', mix: { lab_equipment: 12, filing_cabinet: 4, desk_chair: 6, bookshelf: 3, monitor_tv: 2, printer: 1 } },
    ],
    swapShare: { uniform: 0.35, calculator: 0.15 },
    wants: { uniform: 'the same uniform one size up', calculator: 'a backpack' },
    valuable: ['instrument', 'laptop_tablet'],
    arrive: 0.9, unusable: 0.03, broken: 0.15,
    swapMatch: 0.75,
    store: { count: 12, returnBy: '2027-08-30', owner: (k) => `Band member ${k + 1}`, mix: { instrument: 1 } },
    receivers: { count: 160, name: (k) => `Grade 9 student ${k + 1}`, demand: { uniform: 10, calculator: 8, textbook: 7, backpack: 5, desk_chair: 1, lab_equipment: 1, bookshelf: 1, filing_cabinet: 0.5, instrument: 3, clothing_bag: 1, laptop_tablet: 3, monitor_tv: 1, printer: 0.5 } },
  });
}

export function demoHome({ seed = 'demo-street-2027' } = {}) {
  const dates = { intake: '2027-06-05', repair: '2027-06-12', swap: '2027-06-14', draw: '2027-06-17', pickup: '2027-06-19', partners: '2027-06-21', report: '2027-09-05' };
  return simulate({
    seed, context: 'home', dates,
    zones: [{ name: 'Garage at No. 14', cuft: 200, kind: 'relay' }, { name: 'Spare room at No. 22 (move storage)', cuft: 120, kind: 'owner' }, { name: 'Workbench at No. 31', cuft: 30, kind: 'repair' }],
    partners: [
      { id: 'P1', name: "Kids' clothing bank", accepts: ['kids_clothes', 'toys', 'stroller'], minCondition: 'good', capacity: 80 },
      { id: 'P2', name: 'Community reuse store', accepts: ['dining_set', 'bookshelf', 'side_table', 'tools', 'kitchenware', 'small_appliance', 'desk_lamp', 'bike', 'microwave', 'rug'], minCondition: 'worn', capacity: 60 },
      { id: 'P3', name: 'Neighborhood library', accepts: ['kids_books', 'textbook'], minCondition: 'worn', capacity: 100 },
    ],
    contacts: { P1: 'L. Moreau (clothing bank)', P2: 'T. Okafor (reuse store)', P3: 'Branch librarian' },
    slots: makeSlots({ date: dates.pickup, start: '09:00', end: '12:00', minutes: 30, capacity: 6 }),
    drops: ['Garage at No. 14', 'Pickup from your porch', 'Community center'],
    volunteers: 8,
    shifts: shiftsFor(dates, { intake: 'Garage at No. 14', repair: 'No. 31', sorting: 'Garage at No. 14', pickup: 'Garage at No. 14' }, [
      ['intake', 'intake', [['10:00', '13:00']], 3], ['repair', 'repair', [['10:00', '13:00']], 2],
      ['sorting', 'partners', [['10:00', '12:00']], 2], ['pickup', 'pickup', [['09:00', '12:00']], 3],
    ]),
    givers: [
      { count: 60, participation: 0.7, perMax: 5, donor: (r) => `House ${r + 1}`, mix: { kids_clothes: 10, toys: 8, kids_books: 6, stroller: 2, bike: 4, tools: 4, kitchenware: 5, small_appliance: 4, clothing_bag: 4, desk_lamp: 2, bookshelf: 1, laptop_tablet: 0.5 } },
      { count: 1, participation: 1, fixed: 14, donor: () => 'Family moving from No. 7', mix: { dining_set: 1, bookshelf: 2, side_table: 2, kitchenware: 3, desk_lamp: 2, microwave: 1, rug: 1, tools: 2 } },
    ],
    swapShare: { kids_clothes: 0.5, toys: 0.4, bike: 0.5, kids_books: 0.3 },
    wants: { kids_clothes: 'the next size up', toys: 'other toys or books', bike: 'a bigger bike', kids_books: 'books for an older reader' },
    valuable: ['bike', 'laptop_tablet'],
    arrive: 0.9, unusable: 0.04, broken: 0.15,
    swapMatch: 0.8,
    store: { count: 8, returnBy: '2027-08-31', owner: (k) => (k < 5 ? 'Family moving to No. 52 (between homes)' : `House ${k + 40} (away for summer)`), mix: { bike: 3, tools: 2, stroller: 1, dining_set: 1, bookshelf: 1 } },
    receivers: { count: 45, name: (k) => `Neighbor ${k + 1}`, demand: { kids_clothes: 8, toys: 6, kids_books: 6, bike: 6, stroller: 4, tools: 4, kitchenware: 3, small_appliance: 3, dining_set: 3, bookshelf: 3, side_table: 2, desk_lamp: 2, microwave: 2, rug: 2, clothing_bag: 1, laptop_tablet: 3 } },
  });
}

export function demoCommunity({ seed = 'demo-community-2027' } = {}) {
  const dates = { intake: '2027-04-17', repair: '2027-04-17', swap: '2027-04-17', draw: '2027-04-18', pickup: '2027-04-24', partners: '2027-04-26', report: '2027-04-30' };
  return simulate({
    seed, context: 'community', dates,
    zones: [{ name: 'Main hall', cuft: 500, kind: 'relay' }, { name: 'Locked closet', cuft: 60, kind: 'owner' }, { name: 'Repair café tables', cuft: 120, kind: 'repair' }],
    partners: [
      { id: 'P1', name: 'Family clothing bank', accepts: ['kids_clothes', 'clothing_bag', 'bedding', 'uniform', 'backpack'], minCondition: 'good', capacity: 150 },
      { id: 'P2', name: 'Furniture bank', accepts: ['dining_set', 'bookshelf', 'side_table', 'desk_chair', 'wood_furniture', 'rug'], minCondition: 'good', capacity: 40 },
      { id: 'P3', name: 'Public library', accepts: ['kids_books', 'textbook'], minCondition: 'worn', capacity: 200 },
      { id: 'P4', name: 'Bike & tool co-op', accepts: ['bike', 'tools', 'stroller'], minCondition: 'worn', capacity: 40 },
    ],
    contacts: { P1: 'A. Haddad (clothing bank)', P2: 'K. Brown (furniture bank)', P3: 'Library outreach', P4: 'Co-op shop lead' },
    slots: makeSlots({ date: dates.pickup, start: '10:00', end: '14:00', minutes: 30, capacity: 8 }),
    drops: ['Main hall', 'Repair café table', 'Loading bay'],
    volunteers: 20,
    shifts: shiftsFor(dates, { intake: 'Main hall', repair: 'Repair café', sorting: 'Loading bay', pickup: 'Main hall' }, [
      ['intake', 'intake', [['09:00', '12:00'], ['12:00', '15:00']], 5], ['repair', 'repair', [['10:00', '13:00'], ['13:00', '16:00']], 6],
      ['sorting', 'partners', [['09:00', '12:00']], 4], ['pickup', 'pickup', [['10:00', '14:00']], 5],
    ]),
    givers: [
      { count: 120, participation: 0.6, perMax: 3, donor: (r) => `Household ${r + 1}`, mix: { kids_clothes: 8, clothing_bag: 8, toys: 6, kids_books: 6, small_appliance: 5, desk_lamp: 4, kitchenware: 6, bike: 3, tools: 3, monitor_tv: 2, fan: 3, microwave: 2, bookshelf: 2, side_table: 2, dining_set: 1, rug: 2, stroller: 2, laptop_tablet: 0.5, uniform: 2, backpack: 2 } },
      { count: 1, participation: 1, fixed: 20, donor: () => 'Church rummage club', mix: { kitchenware: 4, bedding: 3, clothing_bag: 4, desk_lamp: 2, small_appliance: 3, bookshelf: 1 } },
    ],
    swapShare: { kids_clothes: 0.4, toys: 0.4, bike: 0.3, kids_books: 0.3, uniform: 0.5 },
    wants: { kids_clothes: 'the next size up', toys: 'other toys', bike: 'a bigger bike', kids_books: 'books for an older reader', uniform: 'one size up' },
    valuable: ['bike', 'laptop_tablet'],
    arrive: 0.92, unusable: 0.04, broken: 0.25,
    swapMatch: 0.7,
    store: { count: 5, returnBy: '2027-04-30', owner: (k) => `Household ${200 + k} (moving apartments)`, mix: { bike: 2, tools: 1, desk_lamp: 1, monitor_tv: 1 } },
    receivers: { count: 80, name: (k) => `Resident ${k + 1}`, demand: { kids_clothes: 6, toys: 5, kids_books: 5, small_appliance: 5, desk_lamp: 4, kitchenware: 5, bike: 6, tools: 4, monitor_tv: 3, fan: 4, microwave: 4, bookshelf: 3, side_table: 3, dining_set: 3, rug: 2, stroller: 3, clothing_bag: 2, laptop_tablet: 4, uniform: 2, backpack: 2, bedding: 1 } },
  });
}

export const DEMOS = { dorm: demoState, school: demoSchool, home: demoHome, community: demoCommunity };
