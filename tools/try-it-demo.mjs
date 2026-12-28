// Made-up data for the try-it demo: a small building firm's week and a family's week.
// Plain data and one function, no packages.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const ordinal = (day) => {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  return `${day}${["th", "st", "nd", "rd"][day % 10] ?? "th"}`;
};

const BUILDING_FIRM = {
  name: "Building firm's week",
  life: "work",
  items: [
    { kind: "fact", text: "The porch step job uses two bags of sand and one bag of cement." },
    { kind: "fact", text: "The scaffold tower is booked for the bathroom job." },
    { kind: "fact", text: "The van needs a new rear tyre before the long trip." },
    { kind: "fact", text: "The joiner has the oak boards in the workshop." },
    { kind: "fact", text: "The plasterer finishes at midday on most jobs." },
    {
      kind: "fact",
      text: "The bathroom wall tiles are 30 centimetres square and the floor joists run at 400 millimetre centres across the whole room. The ceiling is 2.4 metres high, the window reveal needs new plaster before the tiles go on, the old radiator bracket can stay in place, the extractor duct runs through the loft to the gable wall, and the joiner will bring the oak boards and the replacement skirting on the morning of the second day.",
    },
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
    {
      kind: "note",
      text: "The quoted price for the loft conversion is eighteen thousand five hundred pounds.",
      confidential: true,
    },
  ],
};

const FAMILY_WEEK = {
  name: "Family's week",
  life: "personal",
  items: [
    { kind: "fact", text: "The school trip form is on the kitchen table." },
    { kind: "fact", text: "The boiler service is due before the cold spell." },
    { kind: "fact", text: "The car needs its annual test this month." },
    { kind: "fact", text: "The children have swimming lessons on Saturday mornings." },
    { kind: "decision", text: "Take the car for its test at the garage on the ring road." },
    { kind: "decision", text: "Cook a large stew on Sunday for the week ahead." },
    { kind: "decision", text: "Keep the old bookcase in the back bedroom." },
    { kind: "note", text: "The spare key is in the blue tin." },
    { kind: "note", text: "The school asked for the trip form to be returned before half term." },
    { kind: "note", text: "The boiler engineer left a card through the door." },
    { kind: "note", text: "The back gate needs a new bolt before the weekend." },
  ],
};

const HOLIDAY_PLANS = {
  name: "Holiday plans",
  life: "personal",
  items: [
    { kind: "fact", text: "The ferry to the island leaves at nine in the morning." },
    { kind: "fact", text: "The cottage has a wood burner and a small freezer." },
    { kind: "decision", text: "Take the train rather than drive across the bridge." },
    { kind: "note", text: "Pack the spare jumpers in the blue bag." },
  ],
};

const SCHEDULE = {
  title: "Plan next week's jobs",
  lane: "research",
  ask: "Review the week's notes and list the quotes and materials still needed.",
  budgetPence: 0,
  rule: "weekdays 07:00",
};

// Hours before now for ordinary items, so the trial always has changes in the last two days,
// with plenty in the last day for Since you last looked on first open.
const RECENT_HOURS = [1, 2, 4, 7, 11, 16, 22, 30, 40, 55, 72];
const HOUR_MS = 60 * 60 * 1000;

export function demoData(now = new Date()) {
  const base = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const at = (hoursAgo) => new Date(base.getTime() - hoursAgo * HOUR_MS).toISOString();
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
  const dateFrom = (baseDate, offset) => {
    const date = new Date(Date.UTC(baseDate.year, baseDate.month - 1, baseDate.day + offset));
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
  const phrase = (date) => `${ordinal(date.day)} ${MONTHS[date.month - 1]}`;
  const dateOfIso = (iso) => londonDate(new Date(iso));

  const today = londonDate(base);
  const yesterday = dateFrom(today, -1);
  const laterOne = dateFrom(today, 2);
  const laterTwo = dateFrom(today, 4);
  const withTimes = (project, start) => ({
    ...project,
    items: project.items.map((item, index) => ({
      ...item,
      savedAt: at(RECENT_HOURS[(index + start) % RECENT_HOURS.length]),
    })),
  });

  const overdueSavedAt = at(36);
  const todaySavedOne = at(4);
  const todaySavedTwo = at(2);
  const laterSavedOne = at(2);
  const laterSavedTwo = at(1);

  return {
    today: isoDate(today),
    now: base.toISOString(),
    projects: [
      withTimes(BUILDING_FIRM, 0),
      withTimes(FAMILY_WEEK, 4),
      withTimes(HOLIDAY_PLANS, 10),
    ],
    promises: [
      {
        project: FAMILY_WEEK.name,
        text: `Send the signed trip form back to the school by ${phrase(yesterday)}.`,
        due: isoDate(yesterday),
        savedOn: isoDate(dateOfIso(overdueSavedAt)),
        savedAt: overdueSavedAt,
      },
      {
        project: BUILDING_FIRM.name,
        text: `Invoice the customer for the porch step by ${phrase(today)}.`,
        due: isoDate(today),
        savedOn: isoDate(dateOfIso(todaySavedOne)),
        savedAt: todaySavedOne,
      },
      {
        project: FAMILY_WEEK.name,
        text: `Confirm the boiler service visit by ${phrase(today)}.`,
        due: isoDate(today),
        savedOn: isoDate(dateOfIso(todaySavedTwo)),
        savedAt: todaySavedTwo,
      },
      {
        project: BUILDING_FIRM.name,
        text: `Order the scaffold boards by ${phrase(laterOne)}.`,
        due: isoDate(laterOne),
        savedOn: isoDate(dateOfIso(laterSavedOne)),
        savedAt: laterSavedOne,
      },
      {
        project: FAMILY_WEEK.name,
        text: `Send the car for its annual test by ${phrase(laterTwo)}.`,
        due: isoDate(laterTwo),
        savedOn: isoDate(dateOfIso(laterSavedTwo)),
        savedAt: laterSavedTwo,
      },
    ],
    supersedes: [
      {
        project: BUILDING_FIRM.name,
        oldKind: "decision",
        oldText: "Use quick-drying adhesive for the bathroom tiles.",
        oldSavedAt: at(60),
        newKind: "decision",
        newText: "Use flexible adhesive for the bathroom tiles.",
        newSavedAt: at(18),
      },
      {
        steps: [
          {
            project: FAMILY_WEEK.name,
            kind: "decision",
            text: "Meet at the ferry terminal at ten in the morning.",
            savedAt: at(80),
          },
          {
            project: FAMILY_WEEK.name,
            kind: "decision",
            text: "Meet at the ferry terminal at half past nine in the morning.",
            savedAt: at(48),
          },
          {
            project: HOLIDAY_PLANS.name,
            kind: "decision",
            text: "Meet at the ferry terminal at half past nine on the first day of the holiday.",
            savedAt: at(12),
          },
        ],
      },
    ],
    feedback: [
      {
        kind: "answer",
        about: "How many bags of sand does the porch step job use?",
        note: "The porch step job uses two bags of sand and one bag of cement.",
        savedAt: at(6),
      },
      {
        kind: "screen",
        about: "Item: The spare key is in the blue tin.",
        note: "The spare key is in the blue tin on the kitchen shelf.",
        savedAt: at(3),
      },
    ],
    schedule: { ...SCHEDULE },
    settings: [
      { name: "AGNTI_CONTEXT_WORDS", value: "900", changedAt: at(5) },
    ],
  };
}
