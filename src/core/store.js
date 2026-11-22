// App state and pure transitions. The UI persists the state object to localStorage.
import { byId, CATALOG } from '../data/catalog.js';
import { runLottery } from './allocate.js';
import { makeSlots } from './slots.js';
import { partnerLoad, rejectReason, suggestPartner } from './partners.js';
import { sha256 } from './sha256.js';
import { weightRange } from './impact.js';
import { pickZone } from './warehouse.js';

export const STATUSES = ['listed', 'received', 'repair', 'reserved', 'claimed', 'partner', 'swapped', 'stored', 'returned', 'recycled', 'landfill'];
export const CONDITIONS = ['like new', 'good', 'worn'];
export const MODES = ['give', 'swap', 'store'];
export const SCHEMA = 4;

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
    zones: [],         // warehouse zones: { id, name, cuft, kind: relay|owner|repair }
    volunteers: [],    // { id, name }
    shifts: [],        // { id, date, start, end, role, place, need }
    signups: {},       // shiftId -> [volunteerId]
    attended: {},      // shiftId -> [volunteerId]
    batches: [],       // partner handoff batches: { id, partnerId, status: open|handed, handedAt, signedBy }
    season: null,      // simulated season runner position
    settings: { capacityCuft: 1600, cap: 3, seed: '', context },
    log: [],
    nextNo: 1,
  };
}

export function stamp(state, msg, now) {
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
  listed: ['received', 'stored', 'repair', 'landfill'],
  received: ['reserved', 'partner', 'repair', 'landfill'],
  repair: ['received', 'recycled', 'landfill'],
  reserved: ['claimed', 'received', 'partner'],
  stored: ['returned', 'received'],
  claimed: [], partner: [], swapped: [], returned: [], recycled: [], landfill: [],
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
    if (['received', 'stored', 'repair'].includes(status)) {
      const kind = status === 'stored' ? 'owner' : status === 'repair' ? 'repair' : 'relay';
      const cur = state.zones?.find((z) => z.id === i.zone);
      if (!cur || cur.kind !== kind || it.status === 'listed') next.zone = pickZone(state, i, status);
    }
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
  let s = setStatus(state, itemId, 'partner', now, { by: by || (isProtected(it) ? `routed to ${p.name}` : '') });
  let batch = s.batches.find((b) => b.partnerId === partnerId && b.status === 'open');
  if (!batch) {
    batch = { id: `B-${String(s.batches.length + 1).padStart(2, '0')}`, partnerId, status: 'open', openedAt: now };
    s = { ...s, batches: [...s.batches, batch] };
  }
  return { ...s, items: s.items.map((i) => (i.id === itemId ? { ...i, partnerId, batchId: batch.id, awaitingPickup: true } : i)), log: stamp(s, `${itemId} → ${p.name} (batch ${batch.id})`, now) };
}

/** The partner collects a batch: someone from the partner signs, protected items get a custody record. */
export function handOverBatch(state, batchId, signedBy, now = new Date().toISOString(), { by = '' } = {}) {
  const b = state.batches.find((x) => x.id === batchId);
  if (!b || b.status !== 'open') throw new Error('No open batch');
  const who = String(signedBy || '').trim();
  if (!who) throw new Error('Name of the person collecting for the partner');
  let s = state;
  for (const it of state.items.filter((i) => i.batchId === batchId)) {
    if (isProtected(it)) s = { ...s, ledger: custody(s, it, 'partner', 'handed', `${by || 'organizer'} → ${who}`, now) };
  }
  s = {
    ...s,
    items: s.items.map((i) => (i.batchId === batchId ? { ...i, awaitingPickup: false } : i)),
    batches: s.batches.map((x) => (x.id === batchId ? { ...x, status: 'handed', handedAt: now, signedBy: who, handedBy: String(by || '').trim() } : x)),
  };
  return { ...s, log: stamp(s, `Batch ${batchId} collected by ${who}`, now) };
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

export function catalogGroups(groups = null) {
  const g = new Map((groups || []).map((name) => [name, []])); // keep the setting's own group order
  for (const c of CATALOG) {
    if (groups && !groups.includes(c.group)) continue;
    if (!g.has(c.group)) g.set(c.group, []);
    g.get(c.group).push(c);
  }
  return g;
}
