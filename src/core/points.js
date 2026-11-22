// Points and honors. Derived from the record every time (nothing to edit by hand), and recognition only:
// points never change anyone's place in the lottery.
import { weightRange } from './impact.js';
import { hoursByVolunteer } from './staffing.js';

export const RULES = {
  reused: { pts: 10, label: 'item you gave was reused' },
  fixed: { pts: 20, label: 'item you repaired' },
  hour: { pts: 10, label: 'hour volunteered' },
  onTime: { pts: 3, label: 'stored item collected on time' },
};
const REUSED = new Set(['claimed', 'partner', 'swapped']);

export const BADGES = [
  { id: 'first', name: 'First relay', test: (p) => p.reused >= 1 },
  { id: 'regular', name: 'Relay regular', test: (p) => p.reused >= 5 },
  { id: 'swapper', name: 'Swapper', test: (p) => p.swaps >= 2 },
  { id: 'fixer', name: 'Fixer', test: (p) => p.fixed >= 3 },
  { id: 'hero', name: 'Shift hero', test: (p) => p.hours >= 6 },
  { id: 'hundred', name: '100-lb club', test: (p) => p.lbs >= 100 },
];

export function computePoints(state) {
  const people = new Map();
  const get = (name) => {
    const key = String(name || '').trim();
    if (!key) return null;
    if (!people.has(key)) people.set(key, { name: key, points: 0, reused: 0, swaps: 0, fixed: 0, hours: 0, onTime: 0, lbs: 0, items: [] });
    return people.get(key);
  };
  for (const i of state.items) {
    const giver = get(i.donor);
    if (giver && REUSED.has(i.status)) { giver.reused++; giver.items.push(i); if (i.status === 'swapped') giver.swaps++; }
    if (giver && i.status === 'returned') {
      const back = i.history.find((h) => h.status === 'returned');
      if (back && back.at.slice(0, 10) <= i.returnBy) giver.onTime++;
    }
    if (i.repair?.outcome === 'fixed') { const f = get(i.repair.fixer); if (f) f.fixed++; }
  }
  for (const [name, h] of Object.entries(hoursByVolunteer(state))) get(name).hours += h;
  const list = [...people.values()].map((p) => {
    p.lbs = Math.round(weightRange(p.items, state.weighings).mid);
    p.points = p.reused * RULES.reused.pts + p.fixed * RULES.fixed.pts + Math.round(p.hours * RULES.hour.pts) + p.onTime * RULES.onTime.pts;
    p.badges = BADGES.filter((b) => b.test(p)).map((b) => b.name);
    delete p.items;
    return p;
  });
  return list.filter((p) => p.points > 0).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

/** Reused pounds and participation by group (floor, hall, class, street), using the setting's grouping rule. */
export function groupBoard(state, groupOf) {
  const groups = new Map();
  for (const i of state.items) {
    const g = groupOf(i.donor || '');
    if (!g) continue;
    if (!groups.has(g)) groups.set(g, { group: g, givers: new Set(), reusedItems: [] });
    const row = groups.get(g);
    row.givers.add(i.donor);
    if (REUSED.has(i.status)) row.reusedItems.push(i);
  }
  return [...groups.values()].map((r) => {
    const w = weightRange(r.reusedItems, state.weighings);
    return { group: r.group, givers: r.givers.size, reused: r.reusedItems.length, lbs: Math.round(w.mid) };
  }).sort((a, b) => b.lbs - a.lbs);
}
