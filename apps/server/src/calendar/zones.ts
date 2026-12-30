// Turns a time as a clock on a wall shows it into a moment. A wall time is kept as milliseconds as if the clock stood in UTC,
// so that plain sums can be done with it. A calendar names its zone by the world's list, by a name of its own, or writes the
// zone's rules into the file.

export interface Zone { /** What the clock on the wall is ahead of UTC at a moment, in milliseconds. */ offset: (moment: number) => number }

export const DAY = 24 * 60 * 60 * 1000;
const QUARTER = 15 * 60 * 1000;

export const UTC: Zone = { offset: () => 0 };
/** The zone of the computer AGNTI runs on. */
export const HERE: Zone = { offset: (moment) => -new Date(moment).getTimezoneOffset() * 60_000 };

/**
 * The moment a wall clock shows this time. An hour that comes twice, when summer ends, means its first time. One that is left
 * out, when summer begins, is read as if the clock had not been changed yet. Both are what the calendar standard says.
 */
export function momentOf(zone: Zone, wall: number): number {
  const before = zone.offset(wall - DAY), after = zone.offset(wall + DAY);
  if (before === after || zone.offset(wall - before) === before) return wall - before;
  return zone.offset(wall - after) === after ? wall - after : wall - before;
}

/** A zone out of the world's list, by its name, or null when it is not in it. */
export function listedZone(name: string): Zone | null {
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("en-US", { timeZone: name, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  } catch { return null; }
  // Clocks are only ever changed on a quarter of an hour, and asking is slow.
  const known = new Map<number, number>();
  return { offset: (moment) => {
    const at = Math.floor(moment / QUARTER) * QUARTER;
    let offset = known.get(at);
    if (offset === undefined) {
      const p: Record<string, number> = {};
      for (const { type, value } of clock.formatToParts(at)) p[type] = Number(value);
      offset = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - at;
      known.set(at, offset);
    }
    return offset;
  } };
}

/** The names another system gives its zones, and what the world's list calls them. */
const OTHER_NAMES = new Map(`
AUS Central Standard Time=Australia/Darwin|AUS Eastern Standard Time=Australia/Sydney|Afghanistan Standard Time=Asia/Kabul
Alaskan Standard Time=America/Anchorage|Arab Standard Time=Asia/Riyadh|Arabian Standard Time=Asia/Dubai|Arabic Standard Time=Asia/Baghdad
Argentina Standard Time=America/Argentina/Buenos_Aires|Atlantic Standard Time=America/Halifax|Azerbaijan Standard Time=Asia/Baku
Azores Standard Time=Atlantic/Azores|Bangladesh Standard Time=Asia/Dhaka|Belarus Standard Time=Europe/Minsk
Canada Central Standard Time=America/Regina|Cape Verde Standard Time=Atlantic/Cape_Verde|Caucasus Standard Time=Asia/Yerevan
Cen. Australia Standard Time=Australia/Adelaide|Central America Standard Time=America/Guatemala|Central Asia Standard Time=Asia/Bishkek
Central Brazilian Standard Time=America/Cuiaba|Central Europe Standard Time=Europe/Budapest|Central European Standard Time=Europe/Warsaw
Central Pacific Standard Time=Pacific/Guadalcanal|Central Standard Time=America/Chicago|Central Standard Time (Mexico)=America/Mexico_City
China Standard Time=Asia/Shanghai|E. Africa Standard Time=Africa/Nairobi|E. Australia Standard Time=Australia/Brisbane
E. Europe Standard Time=Europe/Chisinau|E. South America Standard Time=America/Sao_Paulo|Eastern Standard Time=America/New_York
Eastern Standard Time (Mexico)=America/Cancun|Egypt Standard Time=Africa/Cairo|FLE Standard Time=Europe/Kyiv|Fiji Standard Time=Pacific/Fiji
GMT Standard Time=Europe/London|GTB Standard Time=Europe/Bucharest|Georgian Standard Time=Asia/Tbilisi|Greenland Standard Time=America/Nuuk
Greenwich Standard Time=Atlantic/Reykjavik|Hawaiian Standard Time=Pacific/Honolulu|India Standard Time=Asia/Kolkata|Iran Standard Time=Asia/Tehran
Israel Standard Time=Asia/Jerusalem|Jordan Standard Time=Asia/Amman|Korea Standard Time=Asia/Seoul|Mauritius Standard Time=Indian/Mauritius
Middle East Standard Time=Asia/Beirut|Montevideo Standard Time=America/Montevideo|Morocco Standard Time=Africa/Casablanca
Mountain Standard Time=America/Denver|Mountain Standard Time (Mexico)=America/Mazatlan|Myanmar Standard Time=Asia/Yangon
N. Central Asia Standard Time=Asia/Novosibirsk|Namibia Standard Time=Africa/Windhoek|Nepal Standard Time=Asia/Kathmandu
New Zealand Standard Time=Pacific/Auckland|Newfoundland Standard Time=America/St_Johns|Pacific SA Standard Time=America/Santiago
Pacific Standard Time=America/Los_Angeles|Pacific Standard Time (Mexico)=America/Tijuana|Pakistan Standard Time=Asia/Karachi
Paraguay Standard Time=America/Asuncion|Romance Standard Time=Europe/Paris|Russian Standard Time=Europe/Moscow
SA Eastern Standard Time=America/Cayenne|SA Pacific Standard Time=America/Bogota|SA Western Standard Time=America/La_Paz
SE Asia Standard Time=Asia/Bangkok|Singapore Standard Time=Asia/Singapore|South Africa Standard Time=Africa/Johannesburg
Sri Lanka Standard Time=Asia/Colombo|Syria Standard Time=Asia/Damascus|Taipei Standard Time=Asia/Taipei|Tasmania Standard Time=Australia/Hobart
Tokyo Standard Time=Asia/Tokyo|Turkey Standard Time=Europe/Istanbul|US Eastern Standard Time=America/Indiana/Indianapolis
US Mountain Standard Time=America/Phoenix|Ulaanbaatar Standard Time=Asia/Ulaanbaatar|Venezuela Standard Time=America/Caracas
W. Australia Standard Time=Australia/Perth|W. Central Africa Standard Time=Africa/Lagos|W. Europe Standard Time=Europe/Berlin
West Asia Standard Time=Asia/Tashkent|West Pacific Standard Time=Pacific/Port_Moresby|Yakutsk Standard Time=Asia/Yakutsk
`.trim().split(/[|\n]/).map((pair) => { const [theirs, ours] = pair.split("="); return [theirs!.toLowerCase(), ours!] as const; }));

/** The zone a calendar means by a name. Some put a maker's name and a slash before it. */
export function namedZone(name: string): Zone | null {
  const plain = name.trim();
  if (plain === "" || plain.length > 200) return null;
  const parts = plain.split("/").filter((p) => p !== "").slice(-3);
  for (const words of [plain, parts.join("/"), parts.slice(-2).join("/"), parts.slice(-1).join("")]) {
    const zone = listedZone(OTHER_NAMES.get(words.toLowerCase()) ?? words);
    if (zone !== null) return zone;
  }
  return null;
}

/** A time from which a zone keeps to one difference from UTC. */
export interface Change { /** By the clock as it was before. */ wall: number; before: number; after: number }

/** A zone out of the rules a file brings with it. */
export function writtenZone(changes: readonly Change[]): Zone | null {
  if (changes.length === 0) return null;
  const at = changes.map((c) => ({ moment: c.wall - c.before, ...c })).sort((a, b) => a.moment - b.moment);
  return { offset: (moment) => {
    let low = 0, high = at.length;
    while (low < high) { const mid = (low + high) >> 1; if (at[mid]!.moment <= moment) low = mid + 1; else high = mid; }
    return low === 0 ? at[0]!.before : at[low - 1]!.after;
  } };
}
