// One flow, four settings. A setting changes wording, visible categories, drop points and how
// givers are grouped on the honors board (floor, class, street...).
export const CONTEXTS = {
  dorm: {
    label: 'Residence hall',
    event: 'move-out',
    receivers: 'incoming students',
    tabs: { movein: 'Move-in' },
    groups: ['Appliances', 'Electronics', 'Furniture', 'Storage', 'Textiles', 'Books & misc'],
    drops: ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'],
    blurb: 'Residents moving out give, swap or store; incoming students claim by lottery in August.',
    groupOf: (name) => (/^Room N-(\d)/.exec(name) ? `North Hall floor ${/^Room N-(\d)/.exec(name)[1]}` : /^Room S-(\d)/.exec(name) ? `South Hall floor ${/^Room S-(\d)/.exec(name)[1]}` : /^Returning/.test(name) ? 'Returning residents' : ''),
  },
  school: {
    label: 'School',
    event: 'end of year',
    receivers: "next year's students",
    tabs: { movein: 'Next class' },
    groups: ['School', 'Books & misc', 'Electronics', 'Furniture', 'Storage', 'Textiles'],
    drops: ['Front office', 'Gym foyer', 'Science wing storeroom'],
    blurb: 'Graduating classes pass on uniforms, textbooks and calculators; labs and offices that move pass on furniture and equipment.',
    groupOf: (name) => (/^Senior (\d+)/.exec(name) ? `Homeroom 12-${String.fromCharCode(65 + (Number(/^Senior (\d+)/.exec(name)[1]) % 8))}` : /department/i.test(name) ? 'Staff & departments' : /^Band/.test(name) ? 'Band' : ''),
  },
  home: {
    label: 'Households',
    event: 'move',
    receivers: 'neighbors',
    tabs: { movein: 'Neighbors' },
    groups: ['Kids & home', 'Furniture', 'Appliances', 'Electronics', 'Storage', 'Textiles', 'Books & misc'],
    drops: ['Garage at No. 14', 'Pickup from your porch', 'Community center'],
    blurb: "Families moving house store things through the gap between homes, and pass outgrown kids' things to neighbors.",
    groupOf: (name) => (/^House (\d+)/.exec(name) ? (Number(/^House (\d+)/.exec(name)[1]) <= 30 ? 'Maple Street' : 'Oak Street') : /moving/i.test(name) ? 'Moving families' : ''),
  },
  community: {
    label: 'Community center',
    event: 'reuse day',
    receivers: 'residents',
    tabs: { movein: 'Residents' },
    groups: ['Kids & home', 'Furniture', 'Appliances', 'Electronics', 'Storage', 'Textiles', 'Books & misc', 'School'],
    drops: ['Main hall', 'Repair café table', 'Loading bay'],
    blurb: 'A seasonal reuse day: residents bring things, the repair café fixes what it can, residents and charities take the rest.',
    groupOf: (name) => (/^Household (\d+)/.exec(name) ? `Block ${String.fromCharCode(65 + (Number(/^Household (\d+)/.exec(name)[1]) % 5))}` : /library|church|club/i.test(name) ? 'Local groups' : ''),
  },
};

export const contextOf = (state) => CONTEXTS[state.settings?.context] || CONTEXTS.dorm;
