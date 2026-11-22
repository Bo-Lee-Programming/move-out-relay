// Warehouse zones: general relay stock, owner storage, and the repair bench each get their own space.
// Items are placed first-fit by volume when they arrive; the organizer sees use per zone.
import { byId } from '../data/catalog.js';

export const ZONE_KINDS = { relay: 'Relay stock', owner: 'Stored for owners', repair: 'Repair bench' };
// Statuses that occupy physical space (partner items occupy space until the partner picks them up).
const OCCUPYING = new Set(['received', 'reserved', 'stored', 'repair']);
export const occupies = (i) => OCCUPYING.has(i.status) || (i.status === 'partner' && i.awaitingPickup);

export const kindFor = (status) => (status === 'stored' ? 'owner' : status === 'repair' ? 'repair' : 'relay');

export function zoneUse(state) {
  const used = Object.fromEntries(state.zones.map((z) => [z.id, 0]));
  let unplaced = 0;
  for (const i of state.items) {
    if (!occupies(i)) continue;
    const v = byId(i.categoryId).cuft;
    if (i.zone && i.zone in used) used[i.zone] += v;
    else unplaced += v;
  }
  return {
    zones: state.zones.map((z) => ({ ...z, usedCuft: Math.round(used[z.id] * 10) / 10, pct: z.cuft ? used[z.id] / z.cuft : 0 })),
    unplacedCuft: Math.round(unplaced * 10) / 10,
  };
}

/** First zone of the right kind with room for the item; falls back to any zone with room; null = overflow. */
export function pickZone(state, item, status) {
  if (!state.zones?.length) return null;
  const kind = kindFor(status);
  const v = byId(item.categoryId).cuft;
  const { zones } = zoneUse({ ...state, items: state.items.filter((i) => i.id !== item.id) });
  const fits = (z) => z.cuft - z.usedCuft >= v;
  const same = zones.find((z) => z.kind === kind && fits(z));
  if (same) return same.id;
  const any = zones.find((z) => z.kind === 'relay' && fits(z));
  return any ? any.id : null;
}

export function addZone(state, { name, cuft, kind = 'relay' }) {
  const n = String(name || '').trim();
  const v = Number(cuft);
  if (!n) throw new Error('Zone name required');
  if (!(v > 0)) throw new Error('Zone size must be positive');
  if (!ZONE_KINDS[kind]) throw new Error('Bad zone kind');
  const id = `Z${state.zones.reduce((m, z) => Math.max(m, Number(z.id.slice(1)) || 0), 0) + 1}`;
  const zones = [...state.zones, { id, name: n, cuft: v, kind }];
  return { ...state, zones, settings: { ...state.settings, capacityCuft: zones.reduce((a, z) => a + z.cuft, 0) } };
}

export function removeZone(state, zoneId) {
  if (state.items.some((i) => i.zone === zoneId && occupies(i))) throw new Error('Zone still holds items');
  const zones = state.zones.filter((z) => z.id !== zoneId);
  return { ...state, zones, settings: { ...state.settings, capacityCuft: zones.reduce((a, z) => a + z.cuft, 0) || state.settings.capacityCuft } };
}
