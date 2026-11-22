import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CATALOG, byId } from '../src/data/catalog.js';
import { WARM, avoidedPerShortTon } from '../src/data/warm.js';
import { categoryModel, weightRange, impactReport, storageUse, projectedStorage } from '../src/core/impact.js';
import { runLottery, mulberry32, shuffle } from '../src/core/allocate.js';
import { makeSlots, bookSlot, slotLoad, autoAssign, cancelSlot } from '../src/core/slots.js';
import { emptyState, addItem, setStatus, addWeighing, addStudent, toggleWish, moveWish, applyLottery, sendToPartner, routeLeftovers, addPartner, removePartner } from '../src/core/store.js';
import { demoState } from '../src/core/demo.js';
import { suggestPartner, rejectReason, demoPartners } from '../src/core/partners.js';

const item = (id, categoryId, status) => ({ id, categoryId, status });

test('catalog: every row is well-formed and every material has a WARM factor', () => {
  const ids = new Set();
  for (const c of CATALOG) {
    assert.ok(!ids.has(c.id), `duplicate ${c.id}`); ids.add(c.id);
    assert.ok(c.lbsLow > 0 && c.lbsHigh >= c.lbsLow, c.id);
    assert.ok(c.cuft > 0, c.id);
    if (c.material) assert.ok(WARM[c.material], `${c.id} -> ${c.material}`);
  }
  assert.throws(() => byId('nope'));
});

test('WARM: avoided factor = landfill - source reduction (values from WARM v16 exhibits)', () => {
  assert.equal(avoidedPerShortTon('textbooks'), 10.15);          // 1.13 - (-9.02)
  assert.equal(avoidedPerShortTon('mdf'), 2.2);                  // -0.85 - (-3.05)
  assert.equal(avoidedPerShortTon('portable_electronics'), 29.85);
  assert.equal(avoidedPerShortTon('carpet'), 3.7);
  assert.equal(avoidedPerShortTon('unknown'), null);
});

test('weight model: table range until 2 spot weighings, then calibrated', () => {
  assert.equal(categoryModel('mini_fridge', []).method, 'table');
  assert.equal(categoryModel('mini_fridge', [{ categoryId: 'mini_fridge', lbs: 40 }]).method, 'table');
  const m = categoryModel('mini_fridge', [{ categoryId: 'mini_fridge', lbs: 40 }, { categoryId: 'mini_fridge', lbs: 50 }]);
  assert.equal(m.method, 'calibrated');
  assert.equal(m.mean, 45);
});

test('weight range: table bounds multiply by count', () => {
  const r = weightRange([item('a', 'textbook', 'claimed'), item('b', 'textbook', 'claimed'), item('c', 'mini_fridge', 'claimed')]);
  assert.equal(r.low, 2 * 2 + 35);
  assert.equal(r.high, 2 * 5 + 65);
  assert.equal(r.mid, 2 * 3.5 + 50);
});

test('weight range: calibration narrows the interval', () => {
  const items = Array.from({ length: 10 }, (_, i) => item(`f${i}`, 'mini_fridge', 'claimed'));
  const table = weightRange(items);
  const w = [41, 43, 45, 47, 49].map((lbs) => ({ categoryId: 'mini_fridge', lbs }));
  const cal = weightRange(items, w);
  assert.ok(cal.high - cal.low < table.high - table.low);
  assert.equal(cal.mid, 450);
});

test('impact: only claimed/partner count; no-factor pounds are excluded from CO2e', () => {
  const items = [
    item('t1', 'textbook', 'claimed'),
    item('t2', 'textbook', 'partner'),
    item('t3', 'textbook', 'received'),   // still in storage: not diverted yet
    item('c1', 'clothing_bag', 'claimed'),// no WARM material
    item('x1', 'futon', 'landfill'),
  ];
  const r = impactReport(items);
  assert.equal(r.divertedCount, 3);
  assert.equal(r.landfilledCount, 1);
  assert.equal(r.reuseRate, 3 / 4);
  assert.equal(r.lbs.mid, 2 * 3.5 + 11.5);
  assert.equal(r.noFactorLbs, 11.5);
  // 7 lb of textbooks = 0.0035 short ton * 10.15
  assert.equal(r.co2e.mid, Math.round(0.0035 * 10.15 * 1000) / 1000);
  assert.ok(r.co2e.low <= r.co2e.mid && r.co2e.mid <= r.co2e.high);
});

test('storage: counts received + reserved, warns at 85%, projected includes pledges', () => {
  const items = [item('a', 'futon', 'received'), item('b', 'futon', 'reserved'), item('c', 'futon', 'claimed'), item('d', 'futon', 'listed')];
  assert.equal(storageUse(items, 100).usedCuft, 60);
  assert.equal(storageUse(items, 100).level, 'ok');
  assert.equal(storageUse(items, 70).level, 'warn');
  assert.equal(projectedStorage(items, 80).usedCuft, 90);
  assert.equal(projectedStorage(items, 80).level, 'over');
});

test('rng + shuffle are deterministic for a seed', () => {
  const a = shuffle([1, 2, 3, 4, 5, 6], mulberry32(7));
  const b = shuffle([1, 2, 3, 4, 5, 6], mulberry32(7));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6]);
});

test('lottery: same seed -> same result; respects cap; no item given twice', () => {
  const students = [
    { id: 'S1', wishes: ['i1', 'i2', 'i3', 'i4'] },
    { id: 'S2', wishes: ['i1', 'i2', 'i3', 'i4'] },
    { id: 'S3', wishes: ['i1', 'i5'] },
  ];
  const args = { students, availableItemIds: ['i1', 'i2', 'i3', 'i4', 'i5'], cap: 2, seed: '2027-08-01' };
  const r1 = runLottery(args), r2 = runLottery(args);
  assert.deepEqual(r1, r2);
  const items = r1.assignments.map((a) => a.itemId);
  assert.equal(new Set(items).size, items.length);
  for (const s of students) assert.ok(r1.assignments.filter((a) => a.studentId === s.id).length <= 2);
});

test('lottery: everyone gets a first pick before anyone gets a second (serpentine)', () => {
  const students = ['A', 'B', 'C', 'D'].map((id) => ({ id, wishes: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'] }));
  const r = runLottery({ students, availableItemIds: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'], cap: 3, seed: 's' });
  const round1 = r.assignments.filter((a) => a.round === 1);
  assert.equal(round1.length, 4);
  assert.equal(new Set(round1.map((a) => a.studentId)).size, 4);
  // round 2 runs in reverse order: the last pick of round 1 picks first in round 2
  const round2 = r.assignments.filter((a) => a.round === 2);
  assert.equal(round2[0].studentId, round1[3].studentId);
  assert.equal(r.unmet.length, 0);
});

test('lottery: unavailable wishes are skipped and unmet students reported', () => {
  const r = runLottery({ students: [{ id: 'A', wishes: ['gone'] }, { id: 'B', wishes: ['y'] }], availableItemIds: ['y'], cap: 3, seed: 1 });
  assert.deepEqual(r.assignments.map((a) => a.studentId), ['B']);
  assert.deepEqual(r.unmet, ['A']);
});

test('slots: generation, capacity, re-booking, auto-assign', () => {
  const slots = makeSlots({ date: '2027-08-20', start: '10:00', end: '11:00', minutes: 30, capacity: 2 });
  assert.deepEqual(slots.map((s) => s.start), ['10:00', '10:30']);
  let b = {};
  b = bookSlot(slots, b, 'A', slots[0].id);
  b = bookSlot(slots, b, 'B', slots[0].id);
  assert.throws(() => bookSlot(slots, b, 'C', slots[0].id), /full/);
  b = bookSlot(slots, b, 'A', slots[1].id); // A moves; frees a seat
  assert.equal(slotLoad(slots, b)[slots[0].id], 1);
  b = bookSlot(slots, b, 'C', slots[0].id);
  const r = autoAssign(slots, cancelSlot(b, 'C'), ['C', 'D', 'E', 'F']);
  assert.equal(r.bookings.C, slots[0].id);
  assert.equal(r.bookings.D, slots[1].id);
  assert.deepEqual(r.unplaced, ['E', 'F']);
});

test('store: item lifecycle enforces allowed transitions and keeps history', () => {
  let s = addItem(emptyState(), { categoryId: 'microwave', condition: 'good' }, 't0');
  const id = s.items[0].id;
  assert.equal(id, 'MR-0001');
  assert.throws(() => setStatus(s, id, 'claimed'), /not allowed/);
  s = setStatus(s, id, 'received', 't1');
  s = addWeighing(s, id, 27.5, 't2');
  assert.throws(() => addWeighing(s, id, -1));
  s = addWeighing(s, id, 28, 't3'); // re-weigh replaces
  assert.equal(s.weighings.length, 1);
  assert.deepEqual(s.items[0].history.map((h) => h.status), ['listed', 'received']);
  assert.throws(() => addItem(s, { categoryId: 'microwave', condition: 'broken' }));
});

test('store: wishes, lottery marks reserved, claim counts as diverted', () => {
  let s = emptyState();
  for (const c of ['textbook', 'rug', 'fan']) s = addItem(s, { categoryId: c });
  for (const it of s.items) s = setStatus(s, it.id, 'received');
  s = addStudent(s, 'Ava');
  s = addStudent(s, 'Ben');
  s = toggleWish(s, 'S-001', 'MR-0002');
  s = toggleWish(s, 'S-001', 'MR-0001');
  s = moveWish(s, 'S-001', 'MR-0001', -1);
  assert.deepEqual(s.students[0].wishes, ['MR-0001', 'MR-0002']);
  s = toggleWish(s, 'S-002', 'MR-0001');
  assert.throws(() => applyLottery(s, ' '));
  s = applyLottery(s, '2027-08-01');
  const reserved = s.items.filter((i) => i.status === 'reserved');
  assert.ok(reserved.length >= 2);
  for (const it of reserved) {
    assert.ok(it.reservedFor);
    s = setStatus(s, it.id, 'claimed');
  }
  assert.equal(impactReport(s.items, s.weighings).divertedCount, reserved.length);
});

test('demo state is deterministic and internally consistent', () => {
  const a = demoState(), b = demoState();
  assert.deepEqual(a.items.map((i) => i.categoryId), b.items.map((i) => i.categoryId));
  assert.ok(a.items.length > 350 && a.items.length < 520, String(a.items.length)); // ~300 residents
  assert.ok(a.weighings.length > 0);
  assert.ok(a.students.every((s) => s.wishes.every((w) => a.items.find((i) => i.id === w).status === 'received')));
});

test('lottery: items held from an earlier draw count toward the cap', () => {
  const students = [{ id: 'A', wishes: ['n1', 'n2', 'n3'] }, { id: 'B', wishes: ['n1'] }];
  const r = runLottery({ students, availableItemIds: ['n1', 'n2', 'n3'], cap: 3, seed: 'x', already: { A: 2 } });
  assert.equal(r.assignments.filter((a) => a.studentId === 'A').length, 1);
  assert.ok(!r.unmet.includes('A'));
});

test('store: second draw does not exceed the cap for earlier winners', () => {
  let s = emptyState();
  for (let k = 0; k < 6; k++) s = addItem(s, { categoryId: 'textbook' });
  for (const it of s.items) s = setStatus(s, it.id, 'received');
  s = addStudent(s, 'Ava');
  for (const it of s.items) s = toggleWish(s, 'S-001', it.id);
  s = { ...s, settings: { ...s.settings, cap: 2 } };
  s = applyLottery(s, 'first');
  s = applyLottery(s, 'second');
  assert.equal(s.items.filter((i) => i.reservedFor === 'S-001').length, 2);
});

test('calibration never widens the table range, but respects readings outside it', () => {
  const chairs = [item('c1', 'desk_chair', 'claimed'), item('c2', 'desk_chair', 'claimed')];
  const noisy = [{ categoryId: 'desk_chair', lbs: 21 }, { categoryId: 'desk_chair', lbs: 44 }];
  const r = weightRange(chairs, noisy);
  assert.ok(r.low >= 2 * 20 && r.high <= 2 * 45, `${r.low}-${r.high}`);
  const heavy = [{ categoryId: 'desk_chair', lbs: 60 }, { categoryId: 'desk_chair', lbs: 62 }];
  const h = weightRange(chairs, heavy);
  assert.ok(h.mid === 122 && h.high <= 2 * 62 && h.high > 2 * 45);
});

test('partners: rulebook checks category, condition and capacity', () => {
  const [freeStore, furniture] = demoPartners();
  const chairGood = { id: 'a', categoryId: 'desk_chair', condition: 'good' };
  const chairWorn = { id: 'b', categoryId: 'desk_chair', condition: 'worn' };
  assert.equal(rejectReason(furniture, chairGood), null);
  assert.match(rejectReason(furniture, chairWorn), /needs "good"/);
  assert.match(rejectReason(freeStore, chairGood), /does not take/);
  assert.match(rejectReason({ ...furniture, capacity: 1 }, chairGood, { P2: 1 }), /full/);
  assert.equal(suggestPartner(demoPartners(), { categoryId: 'mattress_topper', condition: 'good' }, []), null);
});

test('partners: sendToPartner records the partner; leftovers route after move-in', () => {
  let s = { ...emptyState(), partners: demoPartners() };
  for (const c of ['bookshelf', 'textbook', 'mattress_topper']) s = addItem(s, { categoryId: c });
  for (const it of s.items) s = setStatus(s, it.id, 'received');
  assert.throws(() => sendToPartner(s, 'MR-0002', 'P2'), /does not take/);
  s = sendToPartner(s, 'MR-0001', 'P2');
  assert.equal(s.items[0].partnerId, 'P2');
  const r = routeLeftovers(s);
  assert.equal(r.state.items[1].partnerId, 'P1');
  assert.deepEqual(r.unrouted, ['MR-0003']);
  const rep = impactReport(r.state.items, []);
  assert.deepEqual(rep.byDestination.map((d) => d.key).sort(), ['P1', 'P2']);
  assert.throws(() => removePartner(r.state, 'P2'), /keep it/);
});

test('partners: addPartner validates and assigns the next id', () => {
  let s = { ...emptyState(), partners: demoPartners() };
  assert.throws(() => addPartner(s, { name: 'X', accepts: [] }), /at least one/);
  s = addPartner(s, { name: 'Bike co-op', accepts: ['fan'], capacity: 5 });
  assert.equal(s.partners.at(-1).id, 'P5');
  s = removePartner(s, 'P5');
  assert.equal(s.partners.length, 4);
});

test('demo: full season runs end to end at hall scale', () => {
  let s = demoState();
  s = applyLottery(s, '2027-08-01');
  assert.ok(s.lottery.assignments.length > 150);
  for (const it of s.items.filter((i) => i.status === 'reserved')) s = setStatus(s, it.id, 'claimed', undefined, it.valuable ? { by: 'Volunteer', pin: '2468' } : {});
  s = routeLeftovers(s).state;
  const rep = impactReport(s.items, s.weighings);
  assert.ok(rep.lbs.low > 2000 && rep.lbs.low < rep.lbs.high);
  assert.ok(rep.byDestination.some((d) => d.key === 'students'));
});
