// App state and pure transitions. The UI persists the state object to localStorage.
import { byId, CATALOG } from '../data/catalog.js';
import { runLottery, mulberry32, seedFromString } from './allocate.js';
import { makeSlots } from './slots.js';
import { partnerLoad, rejectReason, suggestPartner, demoPartners } from './partners.js';

export const STATUSES = ['listed', 'received', 'reserved', 'claimed', 'partner', 'landfill'];
export const CONDITIONS = ['like new', 'good', 'worn'];
export const SCHEMA = 2;

export function emptyState() {
  return {
    schema: SCHEMA,
    items: [],
    students: [],      // incoming students: { id, name, wishes: [itemId] }
    weighings: [],     // spot weighings at intake: { itemId, categoryId, lbs, at }
    slots: makeSlots({ date: '2027-08-20' }),
    bookings: {},      // studentId -> slotId
    lottery: null,     // last published draw
    partners: [],      // rulebook: { id, name, accepts: [categoryId], minCondition, capacity }
    settings: { capacityCuft: 1600, cap: 3, seed: '' },
    log: [],
    nextNo: 1,
  };
}

function stamp(state, msg, now) {
  return [...state.log, { at: now, msg }].slice(-200);
}

export function addItem(state, { categoryId, condition = 'good', donor = '', dropPoint = '', photo = null }, now = new Date().toISOString()) {
  byId(categoryId); // validates
  if (!CONDITIONS.includes(condition)) throw new Error('Bad condition');
  const code = `MR-${String(state.nextNo).padStart(4, '0')}`;
  const item = { id: code, categoryId, condition, donor, dropPoint, photo, status: 'listed', createdAt: now, history: [{ at: now, status: 'listed' }] };
  return { ...state, items: [...state.items, item], nextNo: state.nextNo + 1, log: stamp(state, `${code} listed`, now) };
}

const ALLOWED = {
  listed: ['received', 'landfill'],
  received: ['reserved', 'partner', 'landfill'],
  reserved: ['claimed', 'received', 'partner'],
  claimed: [],
  partner: [],
  landfill: [],
};

export function setStatus(state, itemId, status, now = new Date().toISOString()) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it) throw new Error(`No item ${itemId}`);
  if (!ALLOWED[it.status].includes(status)) throw new Error(`${itemId}: ${it.status} -> ${status} not allowed`);
  const items = state.items.map((i) => {
    if (i.id !== itemId) return i;
    const next = { ...i, status, history: [...i.history, { at: now, status }] };
    if (status === 'received' || status === 'partner') delete next.reservedFor; // released back to stock / partner
    return next;
  });
  return { ...state, items, log: stamp(state, `${itemId} ${it.status} → ${status}`, now) };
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
  const availableItemIds = state.items.filter((i) => i.status === 'received').map((i) => i.id);
  const already = {};
  for (const i of state.items) if (i.reservedFor && (i.status === 'reserved' || i.status === 'claimed')) already[i.reservedFor] = (already[i.reservedFor] || 0) + 1;
  const result = runLottery({ students: state.students, availableItemIds, cap: state.settings.cap, seed, already });
  let s = { ...state, lottery: { ...result, at: now }, settings: { ...state.settings, seed: String(seed) } };
  for (const a of result.assignments) {
    s = setStatus(s, a.itemId, 'reserved', now);
    s = { ...s, items: s.items.map((i) => (i.id === a.itemId ? { ...i, reservedFor: a.studentId } : i)) };
  }
  return { ...s, log: stamp(s, `Lottery seed "${seed}": ${result.assignments.length} items to ${new Set(result.assignments.map((a) => a.studentId)).size} students`, now) };
}

export function sendToPartner(state, itemId, partnerId, now = new Date().toISOString()) {
  const it = state.items.find((i) => i.id === itemId);
  const p = state.partners.find((x) => x.id === partnerId);
  if (!it) throw new Error(`No item ${itemId}`);
  if (!p) throw new Error(`No partner ${partnerId}`);
  const why = rejectReason(p, it, partnerLoad(state.items));
  if (why) throw new Error(why);
  const s = setStatus(state, itemId, 'partner', now);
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

// Simulation weights: relative frequency of categories in a move-out, and how much incoming students want each.
const MOVEOUT_MIX = { textbook: 10, clothing_bag: 9, bedding: 7, storage_bin: 7, small_plastics: 6, desk_lamp: 5, kitchenware: 5, small_appliance: 4, fan: 4, mini_fridge: 3, microwave: 3, rug: 3, peripheral: 3, side_table: 2, bookshelf: 2, desk_chair: 2, mirror: 2, mattress_topper: 2, monitor_tv: 1.5, futon: 1, laptop_tablet: 0.5, printer: 1, wood_furniture: 1 };
const DEMAND = { mini_fridge: 10, microwave: 8, desk_lamp: 6, storage_bin: 6, fan: 6, rug: 5, bookshelf: 5, side_table: 4, desk_chair: 5, mirror: 4, monitor_tv: 5, small_appliance: 4, kitchenware: 3, bedding: 2, textbook: 2, small_plastics: 3, futon: 3, laptop_tablet: 6, printer: 2, peripheral: 2, wood_furniture: 2, clothing_bag: 1, mattress_topper: 1 };

/**
 * Simulated move-out of one residence hall (clearly labelled as simulated in the UI).
 * Defaults: 300 residents, 55% pledge something, 1–4 items each; 140 incoming students sign up.
 */
export function demoState({ seed = 'demo-hall-2027', residents = 300, participation = 0.55, incoming = 140 } = {}) {
  const rng = mulberry32(seedFromString(seed));
  const weighted = (table, allowed = Object.keys(table)) => {
    const total = allowed.reduce((a, k) => a + (table[k] || 0), 0);
    let r = rng() * total;
    for (const k of allowed) { if ((r -= table[k] || 0) < 0) return k; }
    return allowed[allowed.length - 1];
  };
  const t0 = '2027-05-10T12:00:00.000Z';
  let s = { ...emptyState(), partners: demoPartners(), slots: [...makeSlots({ date: '2027-08-20', capacity: 8 }), ...makeSlots({ date: '2027-08-21', capacity: 8 })] };
  const drops = ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'];
  for (let r = 0; r < residents; r++) {
    if (rng() >= participation) continue;
    const n = 1 + Math.floor(rng() * 4);
    for (let k = 0; k < n; k++) {
      s = addItem(s, { categoryId: weighted(MOVEOUT_MIX), condition: ['like new', 'good', 'good', 'good', 'worn', 'worn'][Math.floor(rng() * 6)], donor: `Room ${['N', 'S'][r % 2]}-${100 + Math.floor(r / 2)}`, dropPoint: drops[r % 3] }, t0);
    }
  }
  // Intake: most pledges arrive; some are unusable; a few never show up (stay "listed").
  for (const it of s.items) {
    const r = rng();
    if (r < 0.86) s = setStatus(s, it.id, 'received', t0);
    else if (r < 0.92) s = setStatus(s, it.id, 'landfill', t0);
  }
  // Spot-weigh up to 3 items per category (simulated scale readings inside the table range).
  const perCat = {};
  for (const it of s.items.filter((i) => i.status === 'received')) {
    if ((perCat[it.categoryId] = (perCat[it.categoryId] || 0) + 1) > 3) continue;
    const c = byId(it.categoryId);
    s = addWeighing(s, it.id, Math.round((c.lbsLow + rng() * (c.lbsHigh - c.lbsLow)) * 10) / 10, t0);
  }
  // Move-out week: storage is tight, so about a third of the bulky furniture goes straight to the furniture bank.
  for (const it of s.items.filter((i) => i.status === 'received' && byId(i.categoryId).group === 'Furniture')) {
    if (rng() < 0.35 && !rejectReason(s.partners[1], it, partnerLoad(s.items))) s = sendToPartner(s, it.id, 'P2', t0);
  }
  // Incoming students star 2–6 items, weighted toward what new residents actually look for.
  for (let k = 0; k < incoming; k++) s = addStudent(s, `Student ${k + 1}`, t0);
  const byCat = {};
  for (const it of s.items.filter((i) => i.status === 'received')) (byCat[it.categoryId] = byCat[it.categoryId] || []).push(it.id);
  const cats = Object.keys(byCat);
  s = {
    ...s,
    students: s.students.map((st) => {
      const wishes = [];
      const want = 2 + Math.floor(rng() * 5);
      for (let t = 0; t < want * 3 && wishes.length < want; t++) {
        const pool = byCat[weighted(DEMAND, cats)];
        const pick = pool[Math.floor(rng() * pool.length)];
        if (!wishes.includes(pick)) wishes.push(pick);
      }
      return { ...st, wishes };
    }),
  };
  // Booked storage is a little short of the projection, so the organizer sees the warning early.
  return { ...s, settings: { ...s.settings, capacityCuft: 1200 } }; // one 16-ft + one 8-ft container booked
}

export function catalogGroups() {
  const g = new Map();
  for (const c of CATALOG) { if (!g.has(c.group)) g.set(c.group, []); g.get(c.group).push(c); }
  return g;
}
