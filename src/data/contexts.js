// One flow, three settings. A context only changes wording, visible categories and drop points.
export const CONTEXTS = {
  dorm: {
    label: 'Residence hall',
    event: 'move-out',
    giver: 'resident',
    receivers: 'incoming students',
    tabs: { moveout: 'Give · Swap · Store', movein: 'Move-in' },
    groups: ['Appliances', 'Electronics', 'Furniture', 'Storage', 'Textiles', 'Books & misc'],
    drops: ['North Hall lobby', 'North Hall basement', 'South Hall loading dock'],
    blurb: 'Residents moving out give, swap or store; incoming students claim by lottery in August.',
  },
  school: {
    label: 'School',
    event: 'end of year',
    giver: 'student, family or staff member',
    receivers: "next year's students and other classrooms",
    tabs: { moveout: 'Give · Swap · Store', movein: 'Next class' },
    groups: ['School', 'Books & misc', 'Electronics', 'Furniture', 'Storage', 'Textiles'],
    drops: ['Front office', 'Gym foyer', 'Science wing storeroom'],
    blurb: 'Graduating classes pass on uniforms, textbooks and calculators; labs and offices that move pass on furniture and equipment.',
  },
  home: {
    label: 'Neighborhood',
    event: 'move or clear-out',
    giver: 'household',
    receivers: 'neighbors',
    tabs: { moveout: 'Give · Swap · Store', movein: 'Neighbors' },
    groups: ['Kids & home', 'Furniture', 'Appliances', 'Electronics', 'Storage', 'Textiles', 'Books & misc'],
    drops: ['Community center', 'Garage at No. 14', 'Pickup from your porch'],
    blurb: "Families moving house or clearing out outgrown kids' things swap and pass them to neighbors.",
  },
};

export const contextOf = (state) => CONTEXTS[state.settings?.context] || CONTEXTS.dorm;
