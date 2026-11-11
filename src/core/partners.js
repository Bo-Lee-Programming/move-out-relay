// Partner rulebook: who accepts what, in which condition, and how many.
// Reports on campus programs note that what can be diverted depends on what partners accept
// and how much they can take in a short window (UW SCRAM 2025), so routing checks all three.
import { byId } from '../data/catalog.js';

export const CONDITION_RANK = { 'like new': 0, good: 1, worn: 2 };

export function partnerLoad(items) {
  const load = {};
  for (const i of items) if (i.status === 'partner' && i.partnerId) load[i.partnerId] = (load[i.partnerId] || 0) + 1;
  return load;
}

/** Why a partner can or cannot take an item; null = it can. */
export function rejectReason(partner, item, load = {}) {
  if (!partner.accepts.includes(item.categoryId)) return `${partner.name} does not take ${byId(item.categoryId).name}`;
  if (CONDITION_RANK[item.condition] > CONDITION_RANK[partner.minCondition]) return `${partner.name} needs "${partner.minCondition}" or better`;
  if ((load[partner.id] || 0) >= partner.capacity) return `${partner.name} is full (${partner.capacity})`;
  return null;
}

/** First partner in rulebook order that accepts the item and still has room. */
export function suggestPartner(partners, item, items) {
  const load = partnerLoad(items);
  return partners.find((p) => rejectReason(p, item, load) === null) || null;
}

export function demoPartners() {
  // Fictional partner types modelled on the kinds of organizations campus programs work with.
  return [
    { id: 'P1', name: 'Campus Free Store', accepts: ['textbook', 'kitchenware', 'small_plastics', 'storage_bin', 'desk_lamp', 'mirror', 'peripheral', 'fan', 'small_appliance'], minCondition: 'worn', capacity: 120 },
    { id: 'P2', name: 'Community Furniture Bank', accepts: ['bookshelf', 'side_table', 'wood_furniture', 'desk_chair', 'futon'], minCondition: 'good', capacity: 40 },
    { id: 'P3', name: 'Neighborhood Thrift (clothing & bedding)', accepts: ['clothing_bag', 'bedding', 'rug'], minCondition: 'good', capacity: 150 },
    { id: 'P4', name: 'Electronics Refurbisher', accepts: ['monitor_tv', 'laptop_tablet', 'printer', 'microwave', 'mini_fridge'], minCondition: 'worn', capacity: 60 },
  ];
}
