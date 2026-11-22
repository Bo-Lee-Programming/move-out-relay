// Diverted-weight interval and CO2e, auditable from the item list + spot weighings.
import { byId } from '../data/catalog.js';
import { WARM, avoidedPerShortTon, LBS_PER_SHORT_TON, round } from '../data/warm.js';

export const DIVERTED = new Set(['claimed', 'partner', 'swapped']);
export const IN_STORAGE = new Set(['received', 'reserved', 'stored', 'repair']);
export const MIN_SAMPLES = 2;

function meanSd(xs) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) : 0;
  return { mean, sd: Math.sqrt(variance) };
}

/**
 * Per-category weight model.
 * - table: no (or too few) spot weighings -> the catalog's [low, high] range per item.
 * - calibrated: >= MIN_SAMPLES weighings -> sample mean +/- 2*sd*sqrt(k) for k items,
 *   clamped to k x [min(table low, lightest reading), max(table high, heaviest reading)].
 */
export function categoryModel(categoryId, weighings = []) {
  const c = byId(categoryId);
  const xs = weighings.filter((w) => w.categoryId === categoryId).map((w) => Number(w.lbs));
  if (xs.length >= MIN_SAMPLES) {
    const { mean, sd } = meanSd(xs);
    // Per-item bounds: never tighter than what was actually weighed, never looser than table ∪ readings.
    return { method: 'calibrated', n: xs.length, mean, sd, low: Math.min(c.lbsLow, ...xs), high: Math.max(c.lbsHigh, ...xs) };
  }
  return { method: 'table', n: xs.length, low: c.lbsLow, high: c.lbsHigh, mean: (c.lbsLow + c.lbsHigh) / 2 };
}

function rangeFor(model, k) {
  if (model.method === 'calibrated') {
    const mid = k * model.mean;
    const half = 2 * model.sd * Math.sqrt(k);
    // With few readings sd is noisy; clamp to k × per-item bounds so calibration never widens the table range.
    return { low: Math.max(k * model.low, mid - half), mid, high: Math.min(k * model.high, mid + half) };
  }
  return { low: k * model.low, mid: k * model.mean, high: k * model.high };
}

function countBy(items) {
  const m = new Map();
  for (const it of items) m.set(it.categoryId, (m.get(it.categoryId) || 0) + 1);
  return m;
}

/** Weight interval for any set of items. */
export function weightRange(items, weighings = []) {
  const rows = [];
  let low = 0, mid = 0, high = 0;
  for (const [categoryId, count] of countBy(items)) {
    const model = categoryModel(categoryId, weighings);
    const r = rangeFor(model, count);
    rows.push({ categoryId, count, method: model.method, samples: model.n, ...r });
    low += r.low; mid += r.mid; high += r.high;
  }
  rows.sort((a, b) => b.mid - a.mid);
  return { low, mid, high, rows };
}

/**
 * Full impact report: diverted pounds (interval), CO2e avoided (interval, WARM v16),
 * pounds with no WARM material (counted as diverted, no CO2e claim), landfilled pounds.
 */
export function impactReport(items, weighings = []) {
  const diverted = items.filter((i) => DIVERTED.has(i.status));
  const landfilled = items.filter((i) => i.status === 'landfill');
  const w = weightRange(diverted, weighings);

  let co2Low = 0, co2Mid = 0, co2High = 0, noFactorLbs = 0;
  const rows = w.rows.map((r) => {
    const c = byId(r.categoryId);
    const factor = c.material ? avoidedPerShortTon(c.material) : null;
    let co2 = null;
    if (factor === null) {
      noFactorLbs += r.mid;
    } else {
      co2 = {
        low: (r.low / LBS_PER_SHORT_TON) * factor,
        mid: (r.mid / LBS_PER_SHORT_TON) * factor,
        high: (r.high / LBS_PER_SHORT_TON) * factor,
        factor,
        ref: WARM[c.material].ref,
      };
      co2Low += co2.low; co2Mid += co2.mid; co2High += co2.high;
    }
    return { ...r, name: c.name, material: c.material, co2 };
  });

  const total = items.length;
  const recycled = items.filter((i) => i.status === 'recycled');
  const resolved = diverted.length + landfilled.length + recycled.length;
  return {
    divertedCount: diverted.length,
    landfilledCount: landfilled.length,
    totalCount: total,
    reuseRate: resolved ? diverted.length / resolved : 0,
    lbs: { low: round(w.low, 1), mid: round(w.mid, 1), high: round(w.high, 1) },
    co2e: { low: round(co2Low, 3), mid: round(co2Mid, 3), high: round(co2High, 3) },
    noFactorLbs: round(noFactorLbs, 1),
    landfilledLbs: round(weightRange(landfilled, weighings).mid, 1),
    calibratedCategories: rows.filter((r) => r.method === 'calibrated').length,
    rows,
    byDestination: destinations(diverted, weighings),
    // Stored for the owner and handed back: kept in use, reported separately, no CO2e claim.
    keptInUse: (() => { const k = items.filter((i) => i.status === 'returned'); const w = weightRange(k, weighings); return { count: k.length, low: round(w.low, 1), mid: round(w.mid, 1), high: round(w.high, 1) }; })(),
    storedNow: items.filter((i) => i.status === 'stored').length,
    // Reused items that only became reusable at the repair bench (a subset of the reused pounds above).
    rescuedByRepair: summary(diverted.filter((i) => i.repair?.outcome === 'fixed'), weighings),
    // Taken apart for materials: not reuse, reported separately, no CO2e claim.
    recycled: summary(recycled, weighings),
    inRepair: items.filter((i) => i.status === 'repair').length,
    awaitingPartnerPickup: items.filter((i) => i.status === 'partner' && i.awaitingPickup).length,
  };
}

function summary(list, weighings) {
  const w = weightRange(list, weighings);
  return { count: list.length, low: round(w.low, 1), mid: round(w.mid, 1), high: round(w.high, 1) };
}

/** Storage volume currently needed vs configured capacity (partner batches occupy space until collected). */
export function storageUse(items, capacityCuft) {
  const used = items.filter((i) => IN_STORAGE.has(i.status) || (i.status === 'partner' && i.awaitingPickup)).reduce((a, i) => a + byId(i.categoryId).cuft, 0);
  const pct = capacityCuft > 0 ? used / capacityCuft : Infinity;
  return { usedCuft: round(used, 1), capacityCuft, pct, level: pct >= 1 ? 'over' : pct >= 0.85 ? 'warn' : 'ok' };
}

/** Same check for items still only pledged online, so organizers see overflow before drop-off. */
export function projectedStorage(items, capacityCuft) {
  const projected = items.filter((i) => i.status === 'listed' || IN_STORAGE.has(i.status));
  return storageUse(projected.map((i) => ({ ...i, status: 'received' })), capacityCuft);
}

/** Diverted weight per destination: incoming students, or each partner by id. */
export function destinations(diverted, weighings = []) {
  const groups = new Map();
  for (const i of diverted) {
    const key = i.status === 'claimed' ? 'students' : i.status === 'swapped' ? 'swaps' : i.partnerId || 'partner';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return [...groups].map(([key, list]) => {
    const w = weightRange(list, weighings);
    return { key, count: list.length, low: round(w.low, 1), mid: round(w.mid, 1), high: round(w.high, 1) };
  }).sort((a, b) => b.mid - a.mid);
}
