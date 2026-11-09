// EPA Waste Reduction Model (WARM) Version 16, December 2023.
// Units: metric tons CO2-equivalent per SHORT ton of material (MTCO2E / short ton).
// Negative = emissions avoided / carbon stored. Values copied from the exhibits cited per row.
//
// Avoided emissions for one reused item follow WARM's scenario comparison:
//   avoided = landfill factor (baseline: item would have been thrown away)
//           - source reduction factor (alternative: reuse displaces one new item)
// WARM's source-reduction factor assumes the reused item displaces new manufacture 1:1,
// so the result is an upper bound; the dashboard says so.

const CH_ELEC = 'WARM v16 Electronics chapter (EPA-530-R-23-022), Exhibit 1-5';
const CH_WOOD = 'WARM v16 Construction Materials, ch.12 Wood Products, Exhibit 12-3';
const CH_CARPET = 'WARM v16 Construction Materials, ch.3 Carpet, Exhibit 3-4';
const CH_PLASTIC = 'WARM v16 Containers, Packaging & Non-Durable Goods, ch.5 Plastics, Exhibit 5-3';
const CH_PAPER = 'WARM v16 Containers, Packaging & Non-Durable Goods, ch.3 Paper Products, Exhibit 3-7';

export const WARM_SOURCE_URL =
  'https://www.epa.gov/waste-reduction-model/documentation-chapters-emissions-energy-and-economic-factors-used-waste';

export const WARM = {
  portable_electronics: { label: 'Portable Electronic Devices', sourceReduction: -29.83, landfill: 0.02, ref: CH_ELEC },
  flat_panel: { label: 'Flat-Panel Displays', sourceReduction: -24.19, landfill: 0.02, ref: CH_ELEC },
  peripherals: { label: 'Electronic Peripherals', sourceReduction: -10.32, landfill: 0.02, ref: CH_ELEC },
  hard_copy: { label: 'Hard-Copy Devices', sourceReduction: -7.65, landfill: 0.02, ref: CH_ELEC },
  mdf: { label: 'Medium-Density Fiberboard', sourceReduction: -3.05, landfill: -0.85, ref: CH_WOOD },
  dimensional_lumber: { label: 'Dimensional Lumber', sourceReduction: -2.11, landfill: -0.92, ref: CH_WOOD },
  carpet: { label: 'Carpet', sourceReduction: -3.68, landfill: 0.02, ref: CH_CARPET },
  pp: { label: 'PP (polypropylene)', sourceReduction: -1.52, landfill: 0.02, ref: CH_PLASTIC },
  mixed_plastics: { label: 'Mixed Plastics', sourceReduction: -1.87, landfill: 0.02, ref: CH_PLASTIC },
  textbooks: { label: 'Textbooks', sourceReduction: -9.02, landfill: 1.13, ref: CH_PAPER },
};

export const LBS_PER_SHORT_TON = 2000;

/** MTCO2E avoided per short ton when an item of this material is reused instead of landfilled. */
export function avoidedPerShortTon(material) {
  const f = WARM[material];
  if (!f) return null;
  return round(f.landfill - f.sourceReduction, 4);
}

export function round(x, digits = 2) {
  const p = 10 ** digits;
  return Math.round(x * p) / p;
}
