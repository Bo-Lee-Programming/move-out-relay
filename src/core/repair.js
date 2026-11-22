// Repair and refurbish: broken-but-fixable items go to a repair bench instead of the bin.
// Outcomes: fixed (back to stock, condition "good"), parts (recycled for materials), scrap (landfill).
import { byId } from '../data/catalog.js';
import { setStatus, stamp } from './store.js';

const REPAIRABLE_GROUPS = new Set(['Appliances', 'Electronics', 'Furniture']);
const REPAIRABLE_IDS = new Set(['bike', 'stroller', 'toys', 'instrument', 'tools', 'lab_equipment', 'dining_set', 'backpack', 'calculator']);
export const isRepairable = (categoryId) => REPAIRABLE_GROUPS.has(byId(categoryId).group) || REPAIRABLE_IDS.has(categoryId);

/** Typical bench minutes per category, used for staffing estimates (replaced by logged minutes once fixed). */
export function benchMinutes(categoryId) {
  const g = byId(categoryId).group;
  if (categoryId === 'bike') return 45;
  if (g === 'Electronics') return 40;
  if (g === 'Appliances') return 30;
  if (g === 'Furniture') return 25;
  return 20;
}

export const OUTCOMES = { fixed: 'received', parts: 'recycled', scrap: 'landfill' };

export function sendToRepair(state, itemId, issue, now = new Date().toISOString(), { by = '' } = {}) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it) throw new Error(`No item ${itemId}`);
  if (!isRepairable(it.categoryId)) throw new Error(`${byId(it.categoryId).name} is not something the repair bench takes`);
  if (it.mode === 'store') throw new Error('Stored items belong to their owner');
  const text = String(issue || '').trim();
  if (!text) throw new Error('Describe what is wrong');
  let s = setStatus(state, itemId, 'repair', now, { by });
  s = { ...s, items: s.items.map((i) => (i.id === itemId ? { ...i, repair: { issue: text, queuedAt: now } } : i)) };
  return { ...s, log: stamp(s, `${itemId} to repair: ${text}`, now) };
}

export function finishRepair(state, itemId, outcome, { minutes = 0, fixer = '', by = '' } = {}, now = new Date().toISOString()) {
  const it = state.items.find((i) => i.id === itemId);
  if (!it || it.status !== 'repair') throw new Error(`${itemId} is not on the repair bench`);
  if (!OUTCOMES[outcome]) throw new Error('Outcome must be fixed, parts or scrap');
  const who = String(fixer || '').trim();
  if (!who) throw new Error('Enter who did the repair');
  const m = Number(minutes);
  if (!(m >= 0 && m <= 600)) throw new Error('Minutes must be between 0 and 600');
  let s = setStatus(state, itemId, OUTCOMES[outcome], now, { by: by || who });
  s = {
    ...s,
    items: s.items.map((i) => (i.id === itemId
      ? { ...i, condition: outcome === 'fixed' ? 'good' : i.condition, repair: { ...i.repair, outcome, minutes: m, fixer: who, doneAt: now } }
      : i)),
  };
  return { ...s, log: stamp(s, `${itemId} repair ${outcome} by ${who} (${m} min)`, now) };
}

export function repairStats(items) {
  const done = items.filter((i) => i.repair?.outcome);
  const minutes = done.reduce((a, i) => a + (i.repair.minutes || 0), 0);
  return {
    queued: items.filter((i) => i.status === 'repair').length,
    fixed: done.filter((i) => i.repair.outcome === 'fixed').length,
    parts: done.filter((i) => i.repair.outcome === 'parts').length,
    scrap: done.filter((i) => i.repair.outcome === 'scrap').length,
    hours: Math.round((minutes / 60) * 10) / 10,
  };
}
