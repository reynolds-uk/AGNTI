// Made-up data for the try-it demo: a small building firm's week and a family's week.
// Plain data and one function, no packages.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const BUILDING_FIRM = {
  name: "Building firm's week",
  life: "work",
  items: [
    { kind: "fact", text: "The porch step job uses two bags of sand and one bag of cement." },
    { kind: "fact", text: "The scaffold tower is booked for the bathroom job." },
    { kind: "fact", text: "The bathroom wall tiles are 30 centimetres square." },
    { kind: "fact", text: "The van needs a new rear tyre before the long trip." },
    { kind: "fact", text: "The joiner has the oak boards in the workshop." },
    { kind: "fact", text: "The plasterer finishes at midday on most jobs." },
    { kind: "fact", text: "The firm has three jobs running at once this week." },
    { kind: "decision", text: "Use quick-drying adhesive for the bathroom tiles." },
    { kind: "decision", text: "Replace the porch step with a single stone slab." },
    { kind: "decision", text: "Keep the old oak door and fit a new lock." },
    { kind: "decision", text: "Send the quote for the loft conversion by email." },
    { kind: "decision", text: "Take the smaller scaffold tower for the hallway job." },
    { kind: "decision", text: "Order the timber from the merchant on the trading estate." },
    { kind: "note", text: "The customer wants the dust sheet left over the hall carpet." },
    { kind: "note", text: "The plumber will bring the replacement valve on the morning run." },
    { kind: "note", text: "The merchant has no oak boards in stock until the afternoon." },
    { kind: "note", text: "The bathroom window is painted shut and needs freeing before tiling." },
    { kind: "note", text: "The apprentice is at college on Wednesday and Friday." },
    { kind: "note", text: "The porch step is covered by a tarpaulin while the mortar sets." },
  ],
};

const FAMILY_WEEK = {
  name: "Family's week",
  life: "personal",
  items: [
    { kind: "fact", text: "The school trip form is on the kitchen table." },
    { kind: "fact", text: "The boiler service is due before the cold spell." },
    { kind: "fact", text: "The car needs its annual test this month." },
    { kind: "fact", text: "The washing machine finishes its cycle in about an hour." },
    { kind: "fact", text: "The children have swimming lessons on Saturday mornings." },
    { kind: "fact", text: "The weekly shop usually arrives on Thursday evening." },
    { kind: "decision", text: "Take the car for its test at the garage on the ring road." },
    { kind: "decision", text: "Cook a large stew on Sunday for the week ahead." },
    { kind: "decision", text: "Keep the old bookcase in the back bedroom." },
    { kind: "decision", text: "Use the slow cooker for the soup on busy nights." },
    { kind: "decision", text: "Walk to school while the weather stays dry." },
    { kind: "decision", text: "Put the spare keys in the drawer by the front door." },
    { kind: "note", text: "The school asked for the trip form to be returned before half term." },
    { kind: "note", text: "The boiler engineer left a card through the door." },
    { kind: "note", text: "There is one loaf left in the bread bin." },
    { kind: "note", text: "The back gate needs a new bolt before the weekend." },
    { kind: "note", text: "The children's wellies are still muddy from the park." },
    { kind: "note", text: "The birthday card for the cousin needs a stamp." },
  ],
};

const SCHEDULE = {
  title: "Plan next week's jobs",
  lane: "research",
  ask: "Review the week's notes and list the quotes and materials still needed.",
  budgetPence: 0,
  rule: "weekdays 07:00",
};

export function demoData(now = new Date()) {
  const londonDate = (when) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(when);
    let year = 0;
    let month = 0;
    let day = 0;
    for (const part of parts) {
      if (part.type === "year") year = Number(part.value);
      else if (part.type === "month") month = Number(part.value);
      else if (part.type === "day") day = Number(part.value);
    }
    return { year, month, day };
  };
  const dateFrom = (base, offset) => {
    const date = new Date(Date.UTC(base.year, base.month - 1, base.day + offset));
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  };
  const isoDate = (date) => {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
  };
  const phrase = (date) => `${date.day} ${MONTHS[date.month - 1]}`;

  const today = londonDate(now);
  const yesterday = dateFrom(today, -1);
  const nextWeek = dateFrom(today, 7);
  return {
    today: isoDate(today),
    projects: [
      { ...BUILDING_FIRM, items: BUILDING_FIRM.items.map((item) => ({ ...item })) },
      { ...FAMILY_WEEK, items: FAMILY_WEEK.items.map((item) => ({ ...item })) },
    ],
    promises: [
      {
        project: FAMILY_WEEK.name,
        text: `Send the signed trip form back to the school by ${phrase(yesterday)}.`,
        due: isoDate(yesterday),
        savedOn: isoDate(yesterday),
      },
      {
        project: BUILDING_FIRM.name,
        text: `Invoice the customer for the porch step by ${phrase(today)}.`,
        due: isoDate(today),
        savedOn: isoDate(today),
      },
      {
        project: FAMILY_WEEK.name,
        text: `Book the boiler service by ${phrase(nextWeek)}.`,
        due: isoDate(nextWeek),
        savedOn: isoDate(today),
      },
    ],
    schedule: { ...SCHEDULE },
  };
}
