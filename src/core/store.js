// App state and pure transitions. The UI persists the state object to localStorage.
import { byId, CATALOG } from '../data/catalog.js';
import { runLottery, mulberry32, seedFromString } from './allocate.js';
import { makeSlots } from './slots.js';

export const STATUSES = ['listed', 'received', 'reserved', 'claimed', 'partner', 'landfill'];
export const CONDITIONS = ['like new', 'good', 'worn'];
export const SCHEMA = 1;

export function emptyState() {
  return {
    schema: SCHEMA,
    items: [],
    students: [],      // incoming students: { id, name, wishes: [itemId] }
    weighings: [],     // spot weighings at intake: { itemId, categoryId, lbs, at }
    slots: makeSlots({ date: '2027-08-20' }),
    bookings: {},      // studentId -> slotId
    lottery: null,     // last published draw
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

/** Simulated demo: one residence hall's move-out. Clearly labelled as simulated in the UI. */
export function demoState(seed = 'demo-hall-2027') {
  const rng = mulberry32(seedFromString(seed));
  const pickCat = () => {
    const weights = { textbook: 6, bedding: 4, clothing_bag: 4, storage_bin: 4, small_plastics: 3, desk_lamp: 3, mini_fridge: 2, microwave: 2, fan: 2, rug: 2, bookshelf: 2, side_table: 2, desk_chair: 2, monitor_tv: 1, peripheral: 2, small_appliance: 2, kitchenware: 2, mirror: 1, mattress_topper: 1, futon: 1, laptop_tablet: 1, printer: 1, wood_furniture: 1 };
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    let r = rng() * total;
    for (const [k, w] of Object.entries(weights)) { if ((r -= w) < 0) return k; }
    return 'textbook';
  };
  const t0 = '2027-05-10T12:00:00.000Z';
  let s = emptyState();
  const drops = ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'];
  for (let i = 0; i < 90; i++) {
    s = addItem(s, { categoryId: pickCat(), condition: ['like new', 'good', 'good', 'worn'][Math.floor(rng() * 4)], donor: `Resident ${100 + i}`, dropPoint: drops[i % 3] }, t0);
  }
  // Most pledged items reach the intake desk; a few are unusable.
  for (const it of s.items) {
    const r = rng();
    if (r < 0.85) s = setStatus(s, it.id, 'received', t0);
    else if (r < 0.9) s = setStatus(s, it.id, 'landfill', t0);
  }
  // Spot-weigh a sample at intake (simulated scale readings inside the table range).
  for (const it of s.items.filter((i) => i.status === 'received').slice(0, 30)) {
    const c = byId(it.categoryId);
    s = addWeighing(s, it.id, Math.round((c.lbsLow + rng() * (c.lbsHigh - c.lbsLow)) * 10) / 10, t0);
  }
  // Bulky or surplus items already handed to partner organizations during move-out week.
  for (const it of s.items.filter((i) => i.status === 'received').slice(-14)) s = setStatus(s, it.id, 'partner', t0);
  const names = ['Ava', 'Ben', 'Chen', 'Dara', 'Eli', 'Fatima', 'Gus', 'Hana', 'Ivan', 'Jun', 'Kofi', 'Lena', 'Mateo', 'Nia', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tariq'];
  for (const n of names) s = addStudent(s, n, t0);
  const stock = s.items.filter((i) => i.status === 'received').map((i) => i.id);
  s = {
    ...s,
    students: s.students.map((st) => ({ ...st, wishes: Array.from({ length: 4 }, () => stock[Math.floor(rng() * stock.length)]).filter((v, i, a) => a.indexOf(v) === i) })),
  };
  // Demo hall rents fewer pods than it needs, so the overflow warning is visible.
  return { ...s, settings: { ...s.settings, capacityCuft: 250 } };
}

export function catalogGroups() {
  const g = new Map();
  for (const c of CATALOG) { if (!g.has(c.group)) g.set(c.group, []); g.get(c.group).push(c); }
  return g;
}
