// Standard item table: weight range (lb), storage volume (cu ft), WARM material.
// Weight ranges are typical retail spec ranges for dorm-sized products, written as a
// range on purpose: the dashboard reports diverted pounds as an interval, and spot
// weighings at the intake desk replace the table range with measured data.
// material = null means EPA WARM v16 has no matching material (e.g. textiles, small
// appliances); those pounds are counted as diverted but get no CO2e claim.

const SPEC = 'Typical retail spec range, dorm-sized models (to be replaced by spot weighings)';
const EPA_VW =
  'EPA Volume-to-Weight Conversion Factors (2016) lists full-size units heavier; dorm models are smaller';

export const CATALOG = [
  { id: 'mini_fridge', name: 'Mini fridge', group: 'Appliances', lbsLow: 35, lbsHigh: 65, cuft: 6, material: null, note: EPA_VW },
  { id: 'microwave', name: 'Microwave', group: 'Appliances', lbsLow: 20, lbsHigh: 35, cuft: 2, material: null, note: EPA_VW },
  { id: 'small_appliance', name: 'Kettle / rice cooker / hair dryer', group: 'Appliances', lbsLow: 2, lbsHigh: 8, cuft: 1, material: null, note: SPEC },
  { id: 'fan', name: 'Fan', group: 'Appliances', lbsLow: 5, lbsHigh: 12, cuft: 2, material: null, note: SPEC },
  { id: 'desk_lamp', name: 'Desk / floor lamp', group: 'Appliances', lbsLow: 2, lbsHigh: 8, cuft: 1.5, material: null, note: SPEC },
  { id: 'monitor_tv', name: 'Monitor / small TV', group: 'Electronics', lbsLow: 8, lbsHigh: 30, cuft: 3, material: 'flat_panel', note: SPEC },
  { id: 'laptop_tablet', name: 'Laptop / tablet', group: 'Electronics', lbsLow: 1, lbsHigh: 6, cuft: 0.2, material: 'portable_electronics', note: SPEC },
  { id: 'printer', name: 'Printer', group: 'Electronics', lbsLow: 10, lbsHigh: 25, cuft: 2, material: 'hard_copy', note: SPEC },
  { id: 'peripheral', name: 'Keyboard / mouse / speakers', group: 'Electronics', lbsLow: 1, lbsHigh: 5, cuft: 0.5, material: 'peripherals', note: SPEC },
  { id: 'bookshelf', name: 'Bookshelf (particleboard/MDF)', group: 'Furniture', lbsLow: 20, lbsHigh: 60, cuft: 8, material: 'mdf', note: SPEC + '; WARM MDF used as proxy for flat-pack furniture' },
  { id: 'side_table', name: 'Nightstand / side table (MDF)', group: 'Furniture', lbsLow: 15, lbsHigh: 35, cuft: 4, material: 'mdf', note: SPEC + '; WARM MDF proxy' },
  { id: 'wood_furniture', name: 'Solid wood furniture (small)', group: 'Furniture', lbsLow: 15, lbsHigh: 50, cuft: 6, material: 'dimensional_lumber', note: SPEC + '; WARM dimensional lumber proxy' },
  { id: 'desk_chair', name: 'Desk chair', group: 'Furniture', lbsLow: 20, lbsHigh: 45, cuft: 8, material: null, note: SPEC + '; mixed steel/plastic/foam, no WARM material' },
  { id: 'futon', name: 'Futon / small couch', group: 'Furniture', lbsLow: 50, lbsHigh: 120, cuft: 30, material: null, note: SPEC + '; mixed materials, no WARM material' },
  { id: 'storage_bin', name: 'Plastic drawers / storage bins', group: 'Storage', lbsLow: 3, lbsHigh: 12, cuft: 3, material: 'pp', note: SPEC + '; WARM PP' },
  { id: 'small_plastics', name: 'Hangers / caddies / organizers', group: 'Storage', lbsLow: 1, lbsHigh: 4, cuft: 1, material: 'mixed_plastics', note: SPEC },
  { id: 'rug', name: 'Area rug', group: 'Textiles', lbsLow: 5, lbsHigh: 25, cuft: 2, material: 'carpet', note: SPEC + '; WARM carpet' },
  { id: 'bedding', name: 'Bedding set / comforter', group: 'Textiles', lbsLow: 3, lbsHigh: 8, cuft: 2, material: null, note: SPEC + '; textiles not modeled in WARM v16' },
  { id: 'clothing_bag', name: 'Bag of clothing', group: 'Textiles', lbsLow: 8, lbsHigh: 15, cuft: 3, material: null, note: SPEC + '; textiles not modeled in WARM v16' },
  { id: 'mattress_topper', name: 'Foam mattress topper', group: 'Textiles', lbsLow: 5, lbsHigh: 20, cuft: 4, material: null, note: SPEC + '; UW SCRAM 2025 reported no end market for these' },
  { id: 'textbook', name: 'Textbook', group: 'Books & misc', lbsLow: 2, lbsHigh: 5, cuft: 0.1, material: 'textbooks', note: SPEC + '; WARM textbooks' },
  { id: 'kitchenware', name: 'Box of kitchenware', group: 'Books & misc', lbsLow: 5, lbsHigh: 15, cuft: 1.5, material: null, note: SPEC + '; mixed materials' },
  { id: 'mirror', name: 'Mirror', group: 'Books & misc', lbsLow: 5, lbsHigh: 15, cuft: 2, material: null, note: SPEC + '; WARM glass covers containers only' },
  // School: graduating classes, end-of-term textbooks and uniforms, lab and office moves.
  { id: 'uniform', name: 'School uniform set', group: 'School', lbsLow: 1, lbsHigh: 3, cuft: 0.5, material: null, note: SPEC + '; textiles not modeled in WARM v16' },
  { id: 'backpack', name: 'Backpack', group: 'School', lbsLow: 1, lbsHigh: 3, cuft: 0.8, material: null, note: SPEC + '; mixed materials' },
  { id: 'calculator', name: 'Graphing calculator', group: 'School', lbsLow: 0.4, lbsHigh: 0.8, cuft: 0.05, material: null, note: SPEC + '; not one of the WARM v16 electronics types' },
  { id: 'instrument', name: 'Musical instrument (small)', group: 'School', lbsLow: 2, lbsHigh: 12, cuft: 1.5, material: null, note: SPEC + '; mixed materials' },
  { id: 'lab_equipment', name: 'Lab / office equipment (small)', group: 'School', lbsLow: 5, lbsHigh: 30, cuft: 2, material: null, note: SPEC + '; mixed materials' },
  { id: 'filing_cabinet', name: 'Filing cabinet (steel)', group: 'School', lbsLow: 30, lbsHigh: 70, cuft: 6, material: null, note: SPEC + '; WARM v16 steel covers cans only' },
  // Home and neighborhood: moving house, outgrown kids' things, garage clear-outs.
  { id: 'kids_clothes', name: "Bag of kids' clothes", group: 'Kids & home', lbsLow: 5, lbsHigh: 12, cuft: 2, material: null, note: SPEC + '; textiles not modeled in WARM v16' },
  { id: 'toys', name: 'Box of toys', group: 'Kids & home', lbsLow: 5, lbsHigh: 15, cuft: 2, material: null, note: SPEC + '; mixed materials, no WARM claim' },
  { id: 'kids_books', name: "Box of children's books", group: 'Kids & home', lbsLow: 8, lbsHigh: 20, cuft: 1, material: 'textbooks', note: SPEC + '; WARM textbooks used as proxy for books' },
  { id: 'stroller', name: 'Stroller', group: 'Kids & home', lbsLow: 15, lbsHigh: 30, cuft: 6, material: null, note: SPEC + '; mixed materials' },
  { id: 'bike', name: 'Bicycle', group: 'Kids & home', lbsLow: 20, lbsHigh: 35, cuft: 10, material: null, note: SPEC + '; mixed metals, no WARM material' },
  { id: 'tools', name: 'Tools / hardware', group: 'Kids & home', lbsLow: 3, lbsHigh: 15, cuft: 1, material: null, note: SPEC + '; mixed metals' },
  { id: 'dining_set', name: 'Small table + chairs (wood)', group: 'Kids & home', lbsLow: 40, lbsHigh: 90, cuft: 25, material: 'dimensional_lumber', note: SPEC + '; WARM dimensional lumber proxy' },
];

/** Things relay programs commonly refuse for safety or hygiene; shown as a warning, never accepted. */
export const NOT_ACCEPTED = [
  'Child car seats (expiry dates and crash history cannot be checked)',
  'Cribs and bassinets (recalls and changing safety standards)',
  'Bike and sports helmets (hidden impact damage)',
  'Mattresses (hygiene, bed bugs)',
];

const BY_ID = new Map(CATALOG.map((c) => [c.id, c]));

export function byId(id) {
  const c = BY_ID.get(id);
  if (!c) throw new Error(`Unknown category: ${id}`);
  return c;
}
