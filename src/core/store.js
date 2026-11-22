// App state and pure transitions. The UI persists the state object to localStorage.
import { byId, CATALOG } from '../data/catalog.js';
import { runLottery, mulberry32, seedFromString } from './allocate.js';
import { makeSlots } from './slots.js';
import { partnerLoad, rejectReason, suggestPartner, demoPartners } from './partners.js';
import { sha256 } from './sha256.js';
import { weightRange } from './impact.js';

export const STATUSES = ['listed', 'received', 'reserved', 'claimed', 'partner', 'swapped', 'stored', 'returned', 'landfill'];
export const CONDITIONS = ['like new', 'good', 'worn'];
export const MODES = ['give', 'swap', 'store'];
export const SCHEMA = 3;

export function emptyState(context = 'dorm') {
  return {
    schema: SCHEMA,
    items: [],
    students: [],      // people who want items: { id, name, wishes: [itemId] }
    weighings: [],     // spot weighings at intake: { itemId, categoryId, lbs, at }
    slots: makeSlots({ date: '2027-08-20' }),
    bookings: {},      // personId -> slotId
    lottery: null,     // last published draw
    partners: [],      // rulebook: { id, name, accepts: [categoryId], minCondition, capacity }
    swaps: [],         // { id, offerItemId, forItemId, status: open|accepted|declined, at }
    ledger: [],        // hash-chained custody records for protected items
    settings: { capacityCuft: 1600, cap: 3, seed: '', context },
    log: [],
    nextNo: 1,
  };
}

function stamp(state, msg, now) {
  return [...state.log, { at: now, msg }].slice(-200);
}

/** Protected = valuable, or stored for its owner. These need a PIN to leave and leave a custody trail. */
export const isProtected = (it) => !!it.valuable || it.mode === 'store';
const pinHash = (code, pin) => sha256(`${code}:${String(pin).trim()}`);

function custody(state, it, from, to, by, now) {
  const prev = state.ledger.length ? state.ledger[state.ledger.length - 1].hash : 'genesis';
  const body = { seq: state.ledger.length + 1, at: now, itemId: it.id, from, to, by: String(by || '').trim(), prev };
  return [...state.ledger, { ...body, hash: sha256(JSON.stringify(body)) }];
}

/** Recompute every hash; any edited, removed or reordered record breaks the chain from that point on. */
export function verifyLedger(ledger) {
  let prev = 'genesis';
  for (let i = 0; i < ledger.length; i++) {
    const { hash, ...body } = ledger[i];
    if (body.prev !== prev || body.seq !== i + 1 || sha256(JSON.stringify(body)) !== hash) return { ok: false, count: ledger.length, brokenAt: i + 1 };
    prev = hash;
  }
  return { ok: true, count: ledger.length, brokenAt: null };
}

export function addItem(state, { categoryId, condition = 'good', donor = '', dropPoint = '', photo = null, mode = 'give', valuable = false, pin = '', wants = '', returnBy = '' }, now = new Date().toISOString()) {
  byId(categoryId); // validates
  if (!CONDITIONS.includes(condition)) throw new Error('Bad condition');
  if (!MODES.includes(mode)) throw new Error('Bad mode');
  const code = `MR-${String(state.nextNo).padStart(4, '0')}`;
  const item = { id: code, categoryId, condition, donor: String(donor || '').trim(), dropPoint, photo, mode, status: 'listed', createdAt: now, history: [{ at: now, status: 'listed' }] };
  if (mode === 'swap') item.wants = String(wants || '').trim();
  if (mode === 'store') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(returnBy)) throw new Error('Pick the date you will collect it');
    item.returnBy = returnBy;
  }
  if (valuable) item.valuable = true;
  if (isProtected(item)) {
    if (!/^\d{4}$/.test(String(pin).trim())) throw new Error('Set a 4-digit PIN to protect this item');
    if (!item.donor) throw new Error("Protected items need the owner's name");
    item.pinHash = pinHash(code, pin);
  }
  let s = { ...state, items: [...state.items, item], nextNo: state.nextNo + 1, log: stamp(state, `${code} listed (${mode}${valuable ? ', valuable' : ''})`, now) };
  if (isProtected(item)) s = { ...s, ledger: custody(s, item, null, 'listed', item.donor, now) };
  return s;
}

const ALLOWED = {
  listed: ['received', 'stored', 'landfill'],
  received: ['reserved', 'partner', 'landfill'],
  reserved: ['claimed', 'received', 'partner'],
  stored: ['returned', 'received'],
  claimed: [], partner: [], swapped: [], returned: [], landfill: [],
};

/**
 * Move an item along the chain. Protected items need the handler's name (`by`) for every handoff,
 * and the owner PIN to leave custody (claimed by a recipient, or returned to the owner).
 */
export function setStatus(state, itemId, status, now = new Date().toISOString(), { by = '', pin = '' } = {}) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it) throw new Error(`No item ${itemId}`);
  if (!ALLOWED[it.status].includes(status)) throw new Error(`${itemId}: ${it.status} -> ${status} not allowed`);
  const storeDropOff = it.mode === 'store' && it.status === 'listed';
  if (status === 'stored' && !storeDropOff) throw new Error(`${itemId}: only items left for storage can be stored`);
  if (storeDropOff && status === 'received') throw new Error(`${itemId} is left for storage: use "Store"`);
  if (isProtected(it)) {
    if (!String(by).trim()) throw new Error(`${itemId} is protected: enter who is handling it`);
    if ((status === 'claimed' || status === 'returned') && pinHash(it.id, pin) !== it.pinHash) throw new Error(`${itemId}: wrong PIN`);
  }
  const items = state.items.map((i) => {
    if (i.id !== itemId) return i;
    const next = { ...i, status, history: [...i.history, { at: now, status, ...(String(by).trim() ? { by: String(by).trim() } : {}) }] };
    if (status === 'received' || status === 'partner') delete next.reservedFor;
    if (it.status === 'stored' && status === 'received') next.mode = 'give'; // owner released it to the relay
    return next;
  });
  let s = { ...state, items, log: stamp(state, `${itemId} ${it.status} → ${status}`, now) };
  if (isProtected(it)) s = { ...s, ledger: custody(s, it, it.status, status, by, now) };
  return s;
}

/** Offer one of your pledged items in exchange for an item listed as "swap". */
export function proposeSwap(state, offerItemId, forItemId, now = new Date().toISOString()) {
  const offer = state.items.find((i) => i.id === offerItemId);
  const want = state.items.find((i) => i.id === forItemId);
  if (!offer) throw new Error(`No item ${offerItemId}`);
  if (!want) throw new Error(`No item ${forItemId}`);
  if (offer.id === want.id) throw new Error('Pick a different item to offer');
  if (want.mode !== 'swap') throw new Error(`${forItemId} is not listed for swapping`);
  for (const i of [offer, want]) if (!['listed', 'received'].includes(i.status) || i.mode === 'store') throw new Error(`${i.id} is not available`);
  if (state.swaps.some((x) => x.status === 'open' && x.offerItemId === offerItemId && x.forItemId === forItemId)) throw new Error('Already offered');
  const id = `X-${String(state.swaps.length + 1).padStart(3, '0')}`;
  return { ...state, swaps: [...state.swaps, { id, offerItemId, forItemId, status: 'open', at: now }], log: stamp(state, `${id}: ${offerItemId} offered for ${forItemId}`, now) };
}

/** Owner of the swap item accepts: both items count as reused; other open offers on either close. */
export function acceptSwap(state, swapId, now = new Date().toISOString(), { by = '' } = {}) {
  const x = state.swaps.find((w) => w.id === swapId);
  if (!x || x.status !== 'open') throw new Error('No open offer');
  const pair = [x.offerItemId, x.forItemId];
  for (const id of pair) {
    const it = state.items.find((i) => i.id === id);
    if (!['listed', 'received'].includes(it.status)) throw new Error(`${id} is no longer available`);
    if (isProtected(it) && !String(by).trim()) throw new Error(`${id} is protected: enter who is handling the exchange`);
  }
  let s = state;
  for (const id of pair) {
    const it = s.items.find((i) => i.id === id);
    const other = pair.find((p) => p !== id);
    s = { ...s, items: s.items.map((i) => (i.id === id ? { ...i, status: 'swapped', swappedWith: other, history: [...i.history, { at: now, status: 'swapped' }] } : i)) };
    if (isProtected(it)) s = { ...s, ledger: custody(s, it, it.status, 'swapped', by, now) };
  }
  const swaps = s.swaps.map((w) => (w.id === swapId ? { ...w, status: 'accepted' } : w.status === 'open' && (pair.includes(w.offerItemId) || pair.includes(w.forItemId)) ? { ...w, status: 'declined' } : w));
  return { ...s, swaps, log: stamp(s, `${swapId} accepted: ${pair.join(' ⇄ ')}`, now) };
}

export function declineSwap(state, swapId) {
  return { ...state, swaps: state.swaps.map((w) => (w.id === swapId && w.status === 'open' ? { ...w, status: 'declined' } : w)) };
}

/** A swap item nobody matched can still be given away. */
export function makeGive(state, itemId) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it || it.mode !== 'swap' || !['listed', 'received'].includes(it.status)) throw new Error('Only an unswapped swap item can switch to give');
  return {
    ...state,
    items: state.items.map((i) => (i.id === itemId ? { ...i, mode: 'give' } : i)),
    swaps: state.swaps.map((w) => (w.status === 'open' && w.forItemId === itemId ? { ...w, status: 'declined' } : w)),
  };
}

/** "Where did my things go?" for one giver, with their own diverted-pound interval. */
export function donorReport(state, name) {
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  const mine = state.items.filter((i) => i.donor && i.donor.toLowerCase() === q);
  const reused = mine.filter((i) => ['claimed', 'partner', 'swapped'].includes(i.status));
  const w = weightRange(reused, state.weighings);
  return { name: String(name).trim(), items: mine, reusedCount: reused.length, lbs: { low: w.low, mid: w.mid, high: w.high } };
}

export function addWeighing(state, itemId, lbs, now = new Date().toISOString()) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it) throw new Error(`No item ${itemId}`);
  const v = Number(lbs);
  if (!(v > 0 && v < 1000)) throw new Error('Weight must be between 0 and 1000 lb');
  const weighings = [...state.weighings.filter((w) => w.itemId !== itemId), { itemId, categoryId: it.categoryId, lbs: v, at: now }];
  return { ...state, weighings, log: stamp(state, `${itemId} weighed ${v} lb`, now) };
}

export function addStudent(state, name, now = new Date().toISOString()) {
  const clean = String(name).trim();
  if (!clean) throw new Error('Name required');
  const id = `S-${String(state.students.length + 1).padStart(3, '0')}`;
  return { ...state, students: [...state.students, { id, name: clean, wishes: [] }], log: stamp(state, `${id} joined`, now) };
}

export function toggleWish(state, studentId, itemId) {
  const students = state.students.map((s) => {
    if (s.id !== studentId) return s;
    const has = s.wishes.includes(itemId);
    return { ...s, wishes: has ? s.wishes.filter((x) => x !== itemId) : [...s.wishes, itemId] };
  });
  return { ...state, students };
}

export function moveWish(state, studentId, itemId, delta) {
  const students = state.students.map((s) => {
    if (s.id !== studentId) return s;
    const w = s.wishes.slice();
    const i = w.indexOf(itemId), j = i + delta;
    if (i < 0 || j < 0 || j >= w.length) return s;
    [w[i], w[j]] = [w[j], w[i]];
    return { ...s, wishes: w };
  });
  return { ...state, students };
}

/** Run the published-seed lottery over items currently in storage and mark winners reserved. */
export function applyLottery(state, seed, now = new Date().toISOString()) {
  if (!String(seed).trim()) throw new Error('Publish a seed first (e.g. today\'s date)');
  const availableItemIds = state.items.filter((i) => i.status === 'received' && i.mode !== 'swap').map((i) => i.id);
  const already = {};
  for (const i of state.items) if (i.reservedFor && (i.status === 'reserved' || i.status === 'claimed')) already[i.reservedFor] = (already[i.reservedFor] || 0) + 1;
  const result = runLottery({ students: state.students, availableItemIds, cap: state.settings.cap, seed, already });
  let s = { ...state, lottery: { ...result, at: now }, settings: { ...state.settings, seed: String(seed) } };
  for (const a of result.assignments) {
    s = setStatus(s, a.itemId, 'reserved', now, { by: `lottery (seed "${seed}")` });
    s = { ...s, items: s.items.map((i) => (i.id === a.itemId ? { ...i, reservedFor: a.studentId } : i)) };
  }
  return { ...s, log: stamp(s, `Lottery seed "${seed}": ${result.assignments.length} items to ${new Set(result.assignments.map((a) => a.studentId)).size} students`, now) };
}

export function sendToPartner(state, itemId, partnerId, now = new Date().toISOString(), { by = '' } = {}) {
  const it = state.items.find((i) => i.id === itemId);
  const p = state.partners.find((x) => x.id === partnerId);
  if (!it) throw new Error(`No item ${itemId}`);
  if (!p) throw new Error(`No partner ${partnerId}`);
  const why = rejectReason(p, it, partnerLoad(state.items));
  if (why) throw new Error(why);
  const s = setStatus(state, itemId, 'partner', now, { by: by || (isProtected(it) ? `handed to ${p.name}` : '') });
  return { ...s, items: s.items.map((i) => (i.id === itemId ? { ...i, partnerId } : i)), log: stamp(s, `${itemId} → ${p.name}`, now) };
}

/** After move-in: everything still in storage and unreserved goes to the first partner that accepts it. */
export function routeLeftovers(state, now = new Date().toISOString()) {
  let s = state;
  const unrouted = [];
  for (const it of state.items.filter((i) => i.status === 'received')) {
    const p = suggestPartner(s.partners, it, s.items);
    if (p) s = sendToPartner(s, it.id, p.id, now);
    else unrouted.push(it.id);
  }
  return { state: { ...s, log: stamp(s, `Leftovers routed; ${unrouted.length} items have no partner`, now) }, unrouted };
}

export function addPartner(state, { name, accepts, minCondition = 'worn', capacity = 50 }) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Partner name required');
  if (!accepts || !accepts.length) throw new Error('Pick at least one category');
  accepts.forEach(byId);
  if (!CONDITIONS.includes(minCondition)) throw new Error('Bad condition');
  const cap = Number(capacity);
  if (!(cap > 0)) throw new Error('Capacity must be positive');
  const id = `P${state.partners.reduce((m, p) => Math.max(m, Number(p.id.slice(1)) || 0), 0) + 1}`;
  return { ...state, partners: [...state.partners, { id, name: clean, accepts: [...accepts], minCondition, capacity: cap }] };
}

export function removePartner(state, partnerId) {
  if (state.items.some((i) => i.partnerId === partnerId)) throw new Error('Partner already received items; keep it for the record');
  return { ...state, partners: state.partners.filter((p) => p.id !== partnerId) };
}

/// ---------- simulated demos (clearly labelled as simulated in the UI) ----------

/** PIN used for every protected item in the simulated demos, so a presenter can show a return. */
export const DEMO_PIN = '2468';
const STAFF = 'Intake volunteer';

function simulate(o) {
  const rng = mulberry32(seedFromString(o.seed));
  const weighted = (table, allowed = Object.keys(table)) => {
    const total = allowed.reduce((a, k) => a + (table[k] || 0), 0);
    let r = rng() * total;
    for (const k of allowed) { if ((r -= table[k] || 0) < 0) return k; }
    return allowed[allowed.length - 1];
  };
  const t0 = o.t0;
  let s = { ...emptyState(o.context), partners: o.partners, slots: o.slots };
  const cond = () => ['like new', 'good', 'good', 'good', 'worn', 'worn'][Math.floor(rng() * 6)];

  // Givers pledge items; some categories are often listed for swapping, some are flagged valuable.
  for (const g of o.givers) {
    for (let r = 0; r < g.count; r++) {
      if (rng() >= g.participation) continue;
      const n = g.fixed || 1 + Math.floor(rng() * g.perMax);
      for (let k = 0; k < n; k++) {
        const categoryId = weighted(g.mix);
        const mode = rng() < (o.swapShare?.[categoryId] || 0) ? 'swap' : 'give';
        const valuable = (o.valuable || []).includes(categoryId);
        s = addItem(s, { categoryId, condition: cond(), donor: g.donor(r), dropPoint: o.drops[r % o.drops.length], mode, valuable, pin: valuable ? DEMO_PIN : '', wants: mode === 'swap' ? (o.wants?.[categoryId] || 'anything similar') : '' }, t0);
      }
    }
  }
  // Intake: most pledges arrive; some are unusable; a few never show up (stay "listed").
  for (const it of s.items) {
    const r = rng();
    const by = isProtected(it) ? STAFF : '';
    if (r < o.arrive) s = setStatus(s, it.id, 'received', t0, { by });
    else if (r < o.arrive + o.unusable && !it.valuable) s = setStatus(s, it.id, 'landfill', t0, { by });
  }
  // Spot-weigh up to 3 items per category (simulated scale readings inside the table range).
  const perCat = {};
  for (const it of s.items.filter((i) => i.status === 'received')) {
    if ((perCat[it.categoryId] = (perCat[it.categoryId] || 0) + 1) > 3) continue;
    const c = byId(it.categoryId);
    s = addWeighing(s, it.id, Math.round((c.lbsLow + rng() * (c.lbsHigh - c.lbsLow)) * 10) / 10, t0);
  }
  // Bulky items that storage cannot hold go straight to a partner during the event.
  if (o.early) {
    for (const it of s.items.filter((i) => i.status === 'received' && i.mode === 'give' && byId(i.categoryId).group === o.early.group)) {
      const p = s.partners[o.early.partner];
      if (rng() < o.early.share && !rejectReason(p, it, partnerLoad(s.items))) s = sendToPartner(s, it.id, p.id, t0);
    }
  }
  // Swaps: someone else offers one of their own pledged items; most offers are accepted.
  for (const want of s.items.filter((i) => i.mode === 'swap' && i.status === 'received')) {
    if (rng() >= o.swapMatch) continue;
    const cur = s.items.find((i) => i.id === want.id);
    if (cur.status !== 'received') continue;
    const pool = s.items.filter((i) => i.status === 'received' && i.donor !== want.donor && i.id !== want.id && i.mode !== 'store'
      && (i.mode === 'swap' ? true : byId(i.categoryId).group === byId(want.categoryId).group));
    if (!pool.length) continue;
    const offer = pool[Math.floor(rng() * pool.length)];
    s = proposeSwap(s, offer.id, want.id, t0);
    if (rng() < 0.8) s = acceptSwap(s, s.swaps.at(-1).id, t0, { by: STAFF });
  }
  // Short-term storage: owners leave things to collect later, protected by a PIN.
  if (o.store) {
    for (let k = 0; k < o.store.count; k++) {
      s = addItem(s, { categoryId: weighted(o.store.mix), condition: cond(), donor: o.store.owner(k), dropPoint: o.drops[k % o.drops.length], mode: 'store', returnBy: o.store.returnBy, pin: DEMO_PIN }, t0);
      s = setStatus(s, s.items.at(-1).id, 'stored', t0, { by: STAFF });
    }
  }
  // People who want things star 2–6 given items, weighted toward what they actually look for.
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
        const pool = byCat[weighted(o.receivers.demand, cats)];
        const pick = pool[Math.floor(rng() * pool.length)];
        if (!wishes.includes(pick)) wishes.push(pick);
      }
      return { ...st, wishes };
    }),
  };
  return { ...s, settings: { ...s.settings, capacityCuft: o.capacityCuft } };
}

/**
 * Residence hall: 300 residents, 55% pledge 1–4 items; 25 returning residents store things for the summer;
 * 140 incoming students sign up.
 */
export function demoState({ seed = 'demo-hall-2027' } = {}) {
  return simulate({
    seed, context: 'dorm', t0: '2027-05-10T12:00:00.000Z',
    partners: demoPartners(),
    slots: [...makeSlots({ date: '2027-08-20', capacity: 8 }), ...makeSlots({ date: '2027-08-21', capacity: 8 })],
    drops: ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'],
    givers: [{
      count: 300, participation: 0.55, perMax: 4,
      donor: (r) => `Room ${['N', 'S'][r % 2]}-${100 + Math.floor(r / 2)}`,
      mix: { textbook: 10, clothing_bag: 9, bedding: 7, storage_bin: 7, small_plastics: 6, desk_lamp: 5, kitchenware: 5, small_appliance: 4, fan: 4, mini_fridge: 3, microwave: 3, rug: 3, peripheral: 3, side_table: 2, bookshelf: 2, desk_chair: 2, mirror: 2, mattress_topper: 2, monitor_tv: 1.5, futon: 1, laptop_tablet: 0.5, printer: 1, wood_furniture: 1 },
    }],
    swapShare: { monitor_tv: 0.3, mini_fridge: 0.15, rug: 0.15 },
    wants: { monitor_tv: 'a desk lamp or storage bins', mini_fridge: 'a microwave', rug: 'a fan or a lamp' },
    valuable: ['laptop_tablet'],
    arrive: 0.86, unusable: 0.06,
    early: { group: 'Furniture', partner: 1, share: 0.35 },
    swapMatch: 0.7,
    store: { count: 25, returnBy: '2027-08-25', owner: (k) => `Returning resident ${k + 1}`, mix: { mini_fridge: 4, storage_bin: 5, desk_lamp: 3, rug: 2, fan: 3, monitor_tv: 2, clothing_bag: 3 } },
    receivers: {
      count: 140, name: (k) => `Student ${k + 1}`,
      demand: { mini_fridge: 10, microwave: 8, desk_lamp: 6, storage_bin: 6, fan: 6, rug: 5, bookshelf: 5, side_table: 4, desk_chair: 5, mirror: 4, monitor_tv: 5, small_appliance: 4, kitchenware: 3, bedding: 2, textbook: 2, small_plastics: 3, futon: 3, laptop_tablet: 6, printer: 2, peripheral: 2, wood_furniture: 2, clothing_bag: 1, mattress_topper: 1 },
    },
    capacityCuft: 1200, // one 16-ft + one 8-ft container booked
  });
}

/** School: a graduating class of 220, one science-lab move, band instruments stored over summer, 160 next-year students. */
export function demoSchool({ seed = 'demo-school-2027' } = {}) {
  return simulate({
    seed, context: 'school', t0: '2027-06-12T15:00:00.000Z',
    partners: [
      { id: 'P1', name: 'School clothing closet', accepts: ['uniform', 'backpack', 'clothing_bag'], minCondition: 'good', capacity: 200 },
      { id: 'P2', name: 'District surplus office', accepts: ['lab_equipment', 'filing_cabinet', 'desk_chair', 'bookshelf', 'side_table', 'monitor_tv', 'printer'], minCondition: 'worn', capacity: 60 },
      { id: 'P3', name: 'Library book sale', accepts: ['textbook', 'kids_books'], minCondition: 'worn', capacity: 300 },
    ],
    slots: [...makeSlots({ date: '2027-08-28', start: '15:00', end: '18:00', minutes: 20, capacity: 10 })],
    drops: ['Front office', 'Gym foyer', 'Science wing storeroom'],
    givers: [
      { count: 220, participation: 0.6, perMax: 3, donor: (r) => `Senior ${r + 1}`, mix: { uniform: 10, textbook: 10, calculator: 5, backpack: 4, instrument: 1, laptop_tablet: 0.5, clothing_bag: 1 } },
      { count: 1, participation: 1, fixed: 28, donor: () => 'Science department', mix: { lab_equipment: 12, filing_cabinet: 4, desk_chair: 6, bookshelf: 3, monitor_tv: 2, printer: 1 } },
    ],
    swapShare: { uniform: 0.35, calculator: 0.15 },
    wants: { uniform: 'the same uniform one size up', calculator: 'a backpack' },
    valuable: ['instrument', 'laptop_tablet'],
    arrive: 0.9, unusable: 0.04,
    swapMatch: 0.65,
    store: { count: 12, returnBy: '2027-08-30', owner: (k) => `Band member ${k + 1}`, mix: { instrument: 1 } },
    receivers: { count: 160, name: (k) => `Grade 9 student ${k + 1}`, demand: { uniform: 10, calculator: 8, textbook: 7, backpack: 5, desk_chair: 1, lab_equipment: 1, bookshelf: 1, filing_cabinet: 0.5, instrument: 3, clothing_bag: 1, laptop_tablet: 3, monitor_tv: 1, printer: 0.5 } },
    capacityCuft: 400, // one classroom storeroom
  });
}

/** Neighborhood: 60 households clearing out (one is moving house), neighbors swapping kids' things, a few storing over summer. */
export function demoHome({ seed = 'demo-street-2027' } = {}) {
  return simulate({
    seed, context: 'home', t0: '2027-06-05T16:00:00.000Z',
    partners: [
      { id: 'P1', name: "Kids' clothing bank", accepts: ['kids_clothes', 'toys', 'stroller'], minCondition: 'good', capacity: 80 },
      { id: 'P2', name: 'Community reuse store', accepts: ['dining_set', 'bookshelf', 'side_table', 'tools', 'kitchenware', 'small_appliance', 'desk_lamp', 'bike', 'microwave'], minCondition: 'worn', capacity: 60 },
      { id: 'P3', name: 'Neighborhood library', accepts: ['kids_books', 'textbook'], minCondition: 'worn', capacity: 100 },
    ],
    slots: [...makeSlots({ date: '2027-06-19', start: '09:00', end: '12:00', minutes: 30, capacity: 6 })],
    drops: ['Community center', 'Garage at No. 14', 'Pickup from your porch'],
    givers: [
      { count: 60, participation: 0.7, perMax: 5, donor: (r) => `House ${r + 1}`, mix: { kids_clothes: 10, toys: 8, kids_books: 6, stroller: 2, bike: 4, tools: 4, kitchenware: 5, small_appliance: 4, clothing_bag: 4, desk_lamp: 2, bookshelf: 1, laptop_tablet: 0.5 } },
      { count: 1, participation: 1, fixed: 14, donor: () => 'Family moving from No. 7', mix: { dining_set: 1, bookshelf: 2, side_table: 2, kitchenware: 3, desk_lamp: 2, microwave: 1, rug: 1, tools: 2 } },
    ],
    swapShare: { kids_clothes: 0.5, toys: 0.4, bike: 0.5, kids_books: 0.3 },
    wants: { kids_clothes: 'the next size up', toys: 'other toys or books', bike: 'a bigger bike', kids_books: 'books for an older reader' },
    valuable: ['bike', 'laptop_tablet'],
    arrive: 0.9, unusable: 0.05,
    swapMatch: 0.7,
    store: { count: 6, returnBy: '2027-08-31', owner: (k) => `House ${k + 40} (away for summer)`, mix: { bike: 3, tools: 2, stroller: 1 } },
    receivers: { count: 45, name: (k) => `Neighbor ${k + 1}`, demand: { kids_clothes: 8, toys: 6, kids_books: 6, bike: 6, stroller: 4, tools: 4, kitchenware: 3, small_appliance: 3, dining_set: 3, bookshelf: 3, side_table: 2, desk_lamp: 2, microwave: 2, rug: 2, clothing_bag: 1, laptop_tablet: 3 } },
    capacityCuft: 300, // one community-center room
  });
}

export const DEMOS = { dorm: demoState, school: demoSchool, home: demoHome };

export function catalogGroups(groups = null) {
  const g = new Map((groups || []).map((name) => [name, []])); // keep the setting's own group order
  for (const c of CATALOG) {
    if (groups && !groups.includes(c.group)) continue;
    if (!g.has(c.group)) g.set(c.group, []);
    g.get(c.group).push(c);
  }
  return g;
}
