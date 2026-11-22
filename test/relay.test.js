import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../src/core/sha256.js';
import {
  emptyState, addItem, setStatus, proposeSwap, acceptSwap, declineSwap, makeGive, verifyLedger, donorReport,
  applyLottery, addStudent, toggleWish, routeLeftovers,
} from '../src/core/store.js';
import { impactReport, storageUse } from '../src/core/impact.js';
import { DEMOS } from '../src/core/demo.js';
import { runWholeSeason } from '../src/core/season.js';
import { CATALOG, byId } from '../src/data/catalog.js';
import { CONTEXTS } from '../src/data/contexts.js';
import { WARM } from '../src/data/warm.js';

const T = '2027-06-01T00:00:00.000Z';

test('sha256 matches the FIPS 180-4 test vectors', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

test('contexts: every visible group exists in the catalog; new categories are well formed', () => {
  const groups = new Set(CATALOG.map((c) => c.group));
  for (const c of Object.values(CONTEXTS)) for (const g of c.groups) assert.ok(groups.has(g), g);
  for (const c of CATALOG) if (c.material) assert.ok(WARM[c.material], c.id);
  assert.equal(byId('kids_books').material, 'textbooks');
  assert.equal(byId('bike').material, null);
});

test('swap: offer, accept, both count as reused; competing offers close', () => {
  let s = emptyState('home');
  s = addItem(s, { categoryId: 'kids_clothes', donor: 'A', mode: 'swap', wants: 'size up' }, T); // MR-0001
  s = addItem(s, { categoryId: 'kids_clothes', donor: 'B' }, T); // MR-0002
  s = addItem(s, { categoryId: 'toys', donor: 'C' }, T); // MR-0003
  assert.throws(() => proposeSwap(s, 'MR-0001', 'MR-0002'), /not listed for swapping/);
  s = proposeSwap(s, 'MR-0002', 'MR-0001', T);
  s = proposeSwap(s, 'MR-0003', 'MR-0001', T);
  assert.throws(() => proposeSwap(s, 'MR-0002', 'MR-0001'), /Already/);
  s = acceptSwap(s, 'X-001', T);
  assert.deepEqual(s.items.map((i) => i.status), ['swapped', 'swapped', 'listed']);
  assert.equal(s.items[0].swappedWith, 'MR-0002');
  assert.equal(s.swaps[1].status, 'declined');
  const r = impactReport(s.items);
  assert.equal(r.divertedCount, 2);
  assert.ok(r.byDestination.some((d) => d.key === 'swaps' && d.count === 2));
  assert.throws(() => acceptSwap(s, 'X-002'), /No open offer/);
});

test('swap: unmatched swap item can switch to give and then enters the lottery', () => {
  let s = addItem(emptyState(), { categoryId: 'rug', donor: 'A', mode: 'swap' }, T);
  s = addItem(s, { categoryId: 'fan', donor: 'B' }, T);
  s = proposeSwap(s, 'MR-0002', 'MR-0001', T);
  s = declineSwap(s, 'X-001');
  for (const it of s.items) s = setStatus(s, it.id, 'received', T);
  s = addStudent(s, 'Ava', T);
  s = toggleWish(s, 'S-001', 'MR-0001');
  assert.equal(applyLottery(s, 'x').lottery.assignments.length, 0, 'swap items are not in the draw');
  s = makeGive(s, 'MR-0001');
  assert.equal(applyLottery(s, 'x').lottery.assignments.length, 1);
});

test('storage: needs a return date and PIN; counts toward capacity; returned is "kept in use", not diverted', () => {
  let s = emptyState();
  assert.throws(() => addItem(s, { categoryId: 'mini_fridge', donor: 'A', mode: 'store', pin: '1234' }), /date/);
  assert.throws(() => addItem(s, { categoryId: 'mini_fridge', donor: 'A', mode: 'store', returnBy: '2027-08-25', pin: '12' }), /PIN/);
  s = addItem(s, { categoryId: 'mini_fridge', donor: 'A', mode: 'store', returnBy: '2027-08-25', pin: '1234' }, T);
  assert.throws(() => setStatus(s, 'MR-0001', 'received', T, { by: 'V' }), /Store/);
  assert.throws(() => setStatus(s, 'MR-0001', 'stored', T), /who is handling/);
  s = setStatus(s, 'MR-0001', 'stored', T, { by: 'Volunteer Kim' });
  assert.equal(storageUse(s.items, 100).usedCuft, 6);
  assert.throws(() => setStatus(s, 'MR-0001', 'returned', T, { by: 'Volunteer Kim', pin: '0000' }), /wrong PIN/);
  s = setStatus(s, 'MR-0001', 'returned', T, { by: 'Volunteer Kim', pin: '1234' });
  const r = impactReport(s.items);
  assert.equal(r.divertedCount, 0);
  assert.equal(r.keptInUse.count, 1);
  assert.ok(r.keptInUse.low >= 35 && r.keptInUse.high <= 65);
  assert.equal(r.co2e.mid, 0);
});

test('storage: owner can release a stored item to the relay instead of collecting it', () => {
  let s = addItem(emptyState(), { categoryId: 'fan', donor: 'A', mode: 'store', returnBy: '2027-08-25', pin: '1234' }, T);
  s = setStatus(s, 'MR-0001', 'stored', T, { by: 'V' });
  s = setStatus(s, 'MR-0001', 'received', T, { by: 'V' });
  assert.equal(s.items[0].mode, 'give');
});

test('protection: valuable items need handler names and the PIN at pickup; ledger detects tampering', () => {
  let s = addItem(emptyState(), { categoryId: 'laptop_tablet', donor: 'Ava', valuable: true, pin: '4321' }, T);
  assert.throws(() => addItem(s, { categoryId: 'bike', valuable: true, pin: '1111' }), /owner/);
  assert.throws(() => setStatus(s, 'MR-0001', 'received', T), /who is handling/);
  s = setStatus(s, 'MR-0001', 'received', T, { by: 'Volunteer Kim' });
  s = addStudent(s, 'Ben', T);
  s = toggleWish(s, 'S-001', 'MR-0001');
  s = applyLottery(s, 'seed');
  assert.throws(() => setStatus(s, 'MR-0001', 'claimed', T, { by: 'Volunteer Kim', pin: '9999' }), /wrong PIN/);
  s = setStatus(s, 'MR-0001', 'claimed', T, { by: 'Volunteer Kim', pin: '4321' });
  assert.deepEqual(s.ledger.map((e) => e.to), ['listed', 'received', 'reserved', 'claimed']);
  assert.ok(s.ledger[2].by.startsWith('lottery'));
  assert.deepEqual(verifyLedger(s.ledger), { ok: true, count: 4, brokenAt: null });
  const edited = s.ledger.map((e, i) => (i === 1 ? { ...e, by: 'Someone else' } : e));
  assert.equal(verifyLedger(edited).brokenAt, 2);
  assert.equal(verifyLedger(s.ledger.filter((_, i) => i !== 1)).ok, false);
  assert.ok(!JSON.stringify(s).includes('4321'), 'PIN is never stored in clear');
});

test('donor report: "where did my things go"', () => {
  let s = emptyState();
  s = addItem(s, { categoryId: 'textbook', donor: 'Room N-101' }, T);
  s = addItem(s, { categoryId: 'textbook', donor: 'room n-101' }, T);
  s = addItem(s, { categoryId: 'textbook', donor: 'Room S-200' }, T);
  for (const it of s.items) s = setStatus(s, it.id, 'received', T);
  s = { ...s, partners: [{ id: 'P1', name: 'Library', accepts: ['textbook'], minCondition: 'worn', capacity: 9 }] };
  s = routeLeftovers(s, T).state;
  const r = donorReport(s, 'ROOM N-101');
  assert.equal(r.items.length, 2);
  assert.equal(r.reusedCount, 2);
  assert.deepEqual([r.lbs.low, r.lbs.high], [4, 10]);
  assert.equal(donorReport(s, ''), null);
});

test('all four demos play a full season with an intact custody ledger', () => {
  for (const [name, make] of Object.entries(DEMOS)) {
    let s = make();
    assert.equal(s.settings.context, name);
    assert.ok(s.items.some((i) => i.status === 'stored'), name);
    assert.ok(s.items.some((i) => i.status === 'repair'), name);
    s = runWholeSeason(s);
    assert.ok(s.swaps.some((x) => x.status === 'accepted'), name);
    const r = impactReport(s.items, s.weighings);
    assert.ok(r.lbs.low > 500 && r.lbs.low < r.lbs.high, name);
    assert.ok(r.keptInUse.count > 0 && r.rescuedByRepair.count > 0, name);
    assert.equal(s.items.filter((i) => ['repair', 'reserved', 'stored'].includes(i.status)).length, 0, name);
    assert.ok(s.batches.length && s.batches.every((b) => b.status === 'handed'), name);
    assert.ok(verifyLedger(s.ledger).ok, name);
  }
});
