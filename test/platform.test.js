import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, addItem, setStatus, sendToPartner, handOverBatch, verifyLedger, applyLottery, addStudent, toggleWish } from '../src/core/store.js';
import { sendToRepair, finishRepair, isRepairable, repairStats } from '../src/core/repair.js';
import { addZone, removeZone, zoneUse } from '../src/core/warehouse.js';
import { addVolunteer, addShift, signUp, cancelSignUp, checkIn, staffingPlan, hoursByVolunteer } from '../src/core/staffing.js';
import { computePoints, groupBoard } from '../src/core/points.js';
import { impactReport, storageUse } from '../src/core/impact.js';
import { DEMOS } from '../src/core/demo.js';
import { PHASES, runNextPhase, seasonStatus } from '../src/core/season.js';
import { CONTEXTS } from '../src/data/contexts.js';

const T = '2027-06-01T00:00:00.000Z';
const P = [{ id: 'P1', name: 'Furniture bank', accepts: ['bookshelf', 'laptop_tablet'], minCondition: 'worn', capacity: 9 }];

test('repair: fixed items return to stock as "good"; parts are recycled, not reused', () => {
  let s = emptyState();
  for (const c of ['microwave', 'bike', 'monitor_tv']) s = addItem(s, { categoryId: c, condition: 'worn', donor: 'A' }, T);
  s = addItem(s, { categoryId: 'clothing_bag', donor: 'A' }, T);
  assert.ok(isRepairable('bike') && !isRepairable('clothing_bag'));
  assert.throws(() => sendToRepair(s, 'MR-0004', 'torn'), /not something the repair bench takes/);
  assert.throws(() => sendToRepair(s, 'MR-0001', ' '), /Describe/);
  s = sendToRepair(s, 'MR-0001', 'no power', T);
  s = sendToRepair(s, 'MR-0002', 'flat tire', T);
  s = sendToRepair(s, 'MR-0003', 'cracked', T);
  assert.throws(() => finishRepair(s, 'MR-0001', 'fixed', { minutes: 20 }), /who did/);
  s = finishRepair(s, 'MR-0001', 'fixed', { minutes: 25, fixer: 'Kim' }, T);
  s = finishRepair(s, 'MR-0002', 'parts', { minutes: 10, fixer: 'Kim' }, T);
  s = finishRepair(s, 'MR-0003', 'scrap', { minutes: 5, fixer: 'Lee' }, T);
  assert.deepEqual(s.items.slice(0, 3).map((i) => i.status), ['received', 'recycled', 'landfill']);
  assert.equal(s.items[0].condition, 'good');
  assert.deepEqual(repairStats(s.items), { queued: 0, fixed: 1, parts: 1, scrap: 1, hours: 0.7 });
  s = addStudent(s, 'Ava', T); s = toggleWish(s, 'S-001', 'MR-0001'); s = applyLottery(s, 'x');
  s = setStatus(s, 'MR-0001', 'claimed', T);
  const r = impactReport(s.items);
  assert.equal(r.rescuedByRepair.count, 1);
  assert.equal(r.recycled.count, 1);
  assert.equal(r.reuseRate, 1 / 3, 'recycled and scrapped both count as not reused');
});

test('warehouse: items land in a zone of the right kind, first fit; overflow stays unplaced', () => {
  let s = emptyState();
  s = addZone(s, { name: 'Small', cuft: 10, kind: 'relay' });
  s = addZone(s, { name: 'Big', cuft: 100, kind: 'relay' });
  s = addZone(s, { name: 'Owners', cuft: 10, kind: 'owner' });
  assert.equal(s.settings.capacityCuft, 120);
  assert.throws(() => addZone(s, { name: 'X', cuft: 0 }), /positive/);
  s = addItem(s, { categoryId: 'bookshelf', donor: 'A' }, T); // 8 cu ft
  s = addItem(s, { categoryId: 'bookshelf', donor: 'A' }, T);
  s = addItem(s, { categoryId: 'mini_fridge', donor: 'B', mode: 'store', returnBy: '2027-08-01', pin: '1111' }, T); // 6 cu ft
  s = setStatus(s, 'MR-0001', 'received', T);
  s = setStatus(s, 'MR-0002', 'received', T);
  s = setStatus(s, 'MR-0003', 'stored', T, { by: 'V' });
  assert.deepEqual(s.items.map((i) => i.zone), ['Z1', 'Z2', 'Z3']);
  const u = zoneUse(s);
  assert.deepEqual(u.zones.map((z) => z.usedCuft), [8, 8, 6]);
  assert.throws(() => removeZone(s, 'Z1'), /still holds/);
  s = setStatus(s, 'MR-0003', 'received', T, { by: 'V' }); // owner releases it: moves to relay stock
  assert.equal(s.items[2].zone, 'Z2');
});

test('partner batches: routed items wait in storage until the partner signs; valuables get a custody record', () => {
  let s = { ...emptyState(), partners: P };
  s = addItem(s, { categoryId: 'bookshelf', donor: 'A' }, T);
  s = addItem(s, { categoryId: 'laptop_tablet', donor: 'B', valuable: true, pin: '2222' }, T);
  s = setStatus(s, 'MR-0001', 'received', T);
  s = setStatus(s, 'MR-0002', 'received', T, { by: 'V' });
  s = sendToPartner(s, 'MR-0001', 'P1', T);
  s = sendToPartner(s, 'MR-0002', 'P1', T, { by: 'V' });
  assert.equal(s.batches.length, 1);
  assert.equal(storageUse(s.items, 100).usedCuft, 8.2, 'still occupying space');
  assert.equal(impactReport(s.items).awaitingPartnerPickup, 2);
  assert.throws(() => handOverBatch(s, 'B-01', ''), /Name/);
  s = handOverBatch(s, 'B-01', 'M. Chen', T, { by: 'Organizer' });
  assert.equal(s.batches[0].status, 'handed');
  assert.equal(storageUse(s.items, 100).usedCuft, 0);
  assert.equal(s.ledger.at(-1).to, 'handed');
  assert.ok(verifyLedger(s.ledger).ok);
  s = addItem(s, { categoryId: 'bookshelf', donor: 'A' }, T);
  s = setStatus(s, 'MR-0003', 'received', T);
  s = sendToPartner(s, 'MR-0003', 'P1', T);
  assert.equal(s.batches.length, 2, 'a new batch opens after one is handed over');
});

test('staffing: sign-ups respect the need; plan compares workload with signed-up hours', () => {
  let s = emptyState();
  let r = addVolunteer(s, 'Kim'); s = r.state; const kim = r.id;
  r = addVolunteer(s, 'kim'); assert.equal(r.id, kim, 'same person, same id');
  r = addVolunteer(s, 'Lee'); s = r.state; const lee = r.id;
  assert.throws(() => addShift(s, { date: '2027-05-10', start: '13:00', end: '09:00', role: 'intake' }), /after start/);
  s = addShift(s, { date: '2027-05-10', start: '09:00', end: '13:00', role: 'intake', need: 1 });
  s = signUp(s, 'SH-01', kim);
  assert.throws(() => signUp(s, 'SH-01', lee), /full/);
  assert.throws(() => checkIn(s, 'SH-01', lee), /Sign up/);
  s = checkIn(s, 'SH-01', kim);
  assert.deepEqual(hoursByVolunteer(s), { Kim: 4 });
  for (let k = 0; k < 100; k++) s = addItem(s, { categoryId: 'textbook' }, T);
  const intake = staffingPlan(s).find((x) => x.role === 'intake');
  assert.deepEqual([intake.neededHours, intake.staffedHours, intake.gapHours], [5, 4, 1]);
  s = cancelSignUp(s, 'SH-01', kim);
  assert.deepEqual(hoursByVolunteer(s), {});
});

test('points: derived from the record; badges; group board; no effect on the lottery', () => {
  let s = { ...emptyState(), partners: P };
  for (let k = 0; k < 5; k++) s = addItem(s, { categoryId: 'bookshelf', donor: 'Room N-101' }, T);
  for (const it of s.items) s = setStatus(s, it.id, 'received', T);
  for (const it of s.items) s = sendToPartner(s, it.id, 'P1', T);
  let r = addVolunteer(s, 'Kim'); s = r.state;
  s = addShift(s, { date: '2027-05-10', start: '09:00', end: '15:00', role: 'repair', need: 2 });
  s = checkIn(signUp(s, 'SH-01', r.id), 'SH-01', r.id);
  const pts = computePoints(s);
  const giver = pts.find((p) => p.name === 'Room N-101');
  assert.equal(giver.points, 50);
  assert.deepEqual(giver.badges, ['First relay', 'Relay regular', '100-lb club']);
  assert.equal(pts.find((p) => p.name === 'Kim').points, 60);
  assert.ok(pts.find((p) => p.name === 'Kim').badges.includes('Shift hero'));
  assert.deepEqual(groupBoard(s, CONTEXTS.dorm.groupOf).map((g) => g.group), ['North Hall floor 1']);
});

test('season runner: phases run in order, deterministically, and stop at the end', () => {
  let a = DEMOS.home(), b = DEMOS.home();
  assert.equal(seasonStatus(a).next.id, 'repair');
  for (let k = 1; k < PHASES.length; k++) { a = runNextPhase(a); b = runNextPhase(b); }
  assert.ok(seasonStatus(a).done);
  assert.throws(() => runNextPhase(a), /complete/);
  assert.deepEqual(a.items.map((i) => i.status), b.items.map((i) => i.status));
  assert.throws(() => runNextPhase(emptyState()), /simulated demo/);
});
