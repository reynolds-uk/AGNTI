// Calendars in the shape the big ones really send, written for the tests, and a stand-in for the network they are fetched over.
import type { Net } from "../../src/calendar/fetch.ts";

/** Folds long lines as the standard asks: 75 bytes, wherever that falls, also in the middle of a letter. */
export function folded(text: string): Buffer {
  const out: Buffer[] = [];
  for (const line of text.trim().split("\n")) {
    const bytes = Buffer.from(line, "utf8");
    out.push(bytes.subarray(0, 75), Buffer.from("\r\n"));
    for (let at = 75; at < bytes.length; at += 74) out.push(Buffer.from(" "), bytes.subarray(at, at + 74), Buffer.from("\r\n"));
  }
  return Buffer.concat(out);
}

/** From Google Calendar: zones by their names, HTML in what is written, and a series with one meeting moved and one taken out. */
export const WORK = `
BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:Work
X-WR-TIMEZONE:Europe/London
BEGIN:VTIMEZONE
TZID:Europe/London
X-LIC-LOCATION:Europe/London
BEGIN:DAYLIGHT
TZOFFSETFROM:+0000
TZOFFSETTO:+0100
TZNAME:BST
DTSTART:19700329T010000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0100
TZOFFSETTO:+0000
TZNAME:GMT
DTSTART:19701025T020000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
DTSTART;TZID=Europe/London:20261230T110000
DTEND;TZID=Europe/London:20261230T113000
DTSTAMP:20261229T120000Z
UID:standup4q8example@google.com.example
RECURRENCE-ID;TZID=Europe/London:20261230T093000
SEQUENCE:2
STATUS:CONFIRMED
SUMMARY:Stand-up\\, later than usual
TRANSP:OPAQUE
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Europe/London:20260907T093000
DTEND;TZID=Europe/London:20260907T094500
RRULE:FREQ=WEEKLY;WKST=MO;BYDAY=MO,TU,WE,TH,FR
EXDATE;TZID=Europe/London:20261231T093000
EXDATE;TZID=Europe/London:20270101T093000
DTSTAMP:20261229T120000Z
UID:standup4q8example@google.com.example
CREATED:20260901T080000Z
DESCRIPTION:<b>Every morning</b><br>What did we do\\, what comes next?<br><a href="https://www.google.com/url?q=https://us02web.zoom.us/j/81234567890?pwd%3Dabc&amp;sa=D">Join Zoom Meeting</a>
LAST-MODIFIED:20260901T080000Z
SEQUENCE:1
STATUS:CONFIRMED
SUMMARY:Stand-up
TRANSP:OPAQUE
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:This is an event reminder
TRIGGER:-P0DT0H10M0S
END:VALARM
END:VEVENT
BEGIN:VEVENT
DTSTART:20261229T140000Z
DTEND:20261229T150000Z
DTSTAMP:20261229T120000Z
UID:cafe7sample@google.com.example
CLASS:PUBLIC
DESCRIPTION:-::~:~::~:~:~:~\\nJoin with Google Meet: https://meet.google.com/abc-defg-hij\\nOr dial: https://tel.meet/abc-defg-hij?pin=123\\n\\nLearn more about Meet at: https://support.google.com/a/users/answer/9282720\\n-::~:~::~
LOCATION:The Boathouse\\, Quay Street\\nHarbour Town
SEQUENCE:0
STATUS:CONFIRMED
SUMMARY:Harbour Cafe: the council's visit
TRANSP:OPAQUE
X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261228
DTEND;VALUE=DATE:20270102
DTSTAMP:20261229T120000Z
UID:leave1@google.com.example
SEQUENCE:0
STATUS:CONFIRMED
SUMMARY:Priya is away 🌊 till the 2nd
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
DTSTART:20261229T170000Z
DTEND:20261229T173000Z
UID:off1@google.com.example
STATUS:CANCELLED
SUMMARY:Not on any more
END:VEVENT
BEGIN:VEVENT
DTSTART:20261229T180000Z
DTEND:20261229T190000Z
UID:doctor1@google.com.example
CLASS:PRIVATE
SUMMARY:Doctor
END:VEVENT
END:VCALENDAR
`;

/** From Outlook: zones by names of its own, a way in that is wrapped in another address, and fields of its own. */
export const BOARD = `
BEGIN:VCALENDAR
METHOD:PUBLISH
PRODID:Microsoft Exchange Server 2010
VERSION:2.0
X-WR-CALNAME:Calendar
BEGIN:VTIMEZONE
TZID:GMT Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0000
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T010000
TZOFFSETFROM:+0000
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VTIMEZONE
TZID:Customized Time Zone
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
DESCRIPTION:________________________________________________________________________________\\nMicrosoft Teams meeting\\nJoin: https://eur01.safelinks.protection.outlook.com/ap/t-59584e83/?url=https%3A%2F%2Fteams.microsoft.com%2Fl%2Fmeetup-join%2F19%253ameeting_example%2540thread.v2%2F0%3Fcontext%3Dabc&data=05\\nNeed help? https://aka.ms/JoinTeamsMeeting?omkt=en-GB\\nMeeting options: https://teams.microsoft.com/meetingOptions/?organizerId=1
RRULE:FREQ=MONTHLY;UNTIL=20270630T080000Z;INTERVAL=1;BYDAY=-1TU
UID:040000008200E00074C5B7101A82E00800000000EXAMPLE1
SUMMARY;LANGUAGE=en-GB:Board call
DTSTART;TZID=GMT Standard Time:20260127T100000
DTEND;TZID=GMT Standard Time:20260127T113000
CLASS:PUBLIC
PRIORITY:5
DTSTAMP:20261229T100000Z
TRANSP:OPAQUE
STATUS:CONFIRMED
SEQUENCE:3
LOCATION;LANGUAGE=en-GB:Microsoft Teams Meeting
X-MICROSOFT-CDO-BUSYSTATUS:BUSY
END:VEVENT
BEGIN:VEVENT
UID:040000008200E00074C5B7101A82E00800000000EXAMPLE2
SUMMARY:Supplier in Lyon
DTSTART;TZID="Customized Time Zone":20261230T150000
DTEND;TZID="Customized Time Zone":20261230T153000
CLASS:PUBLIC
END:VEVENT
END:VCALENDAR
`;

/** From Apple's calendar: lower-case habits of its own, a length instead of an end, and a birthday every year. */
export const HOME = `
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Apple Inc.//iCloud 26.1//EN
NAME:Home
X-WR-CALNAME:Home
X-APPLE-CALENDAR-COLOR:#34AADC
BEGIN:VEVENT
UID:6E1D-BIRTHDAY
DTSTAMP:20261001T080000Z
DTSTART;VALUE=DATE:19841229
RRULE:FREQ=YEARLY
SUMMARY:Sam's birthday
END:VEVENT
BEGIN:VEVENT
UID:6E1D-SWIM
DTSTART;TZID=Europe/London:20261229T160000
DURATION:PT1H15M
SUMMARY:Swimming
LOCATION:Leisure Centre\\nPool Lane
X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-APPLE-RADIUS=70;X-TITLE="Leisure Centre: the pool; door B":geo:51.5,0.4
END:VEVENT
BEGIN:VEVENT
UID:CAFE7SAMPLE-COPY
DTSTART;TZID=Europe/London:20261229T140000
DTEND;TZID=Europe/London:20261229T150000
SUMMARY:Harbour Cafe: The council's visit
DESCRIPTION:Join with Google Meet: https://meet.google.com/abc-defg-hij
END:VEVENT
END:VCALENDAR
`;

export const calendarOf = (...events: string[]): string => `BEGIN:VCALENDAR\nVERSION:2.0\n${events.map((e) => `BEGIN:VEVENT\n${e.trim()}\nEND:VEVENT`).join("\n")}\nEND:VCALENDAR\n`;

/** The part of each address that nobody else may see. */
export const HIDDEN = "private-0a1b2c3d4e5f";
export const ADDRESSES = {
  work: `https://calendar.google.com/calendar/ical/sam%40example.com/${HIDDEN}/basic.ics`,
  board: `https://outlook.office365.com/owa/calendar/${HIDDEN}/calendar.ics`,
  home: `webcal://p01-caldav.icloud.com/published/2/${HIDDEN}`,
};
/** The ways in to the meetings of these calendars, as an event should offer them. */
export const WAYS_IN = {
  council: "https://meet.google.com/abc-defg-hij",
  standup: "https://us02web.zoom.us/j/81234567890?pwd=abc",
  board: "https://teams.microsoft.com/l/meetup-join/19%3ameeting_example%40thread.v2/0?context=abc",
};
/** Two addresses on well-known hosts that only lead on to another, which is put behind them. */
export const ROUNDABOUT = ["https://www.google.com/url?q=", "https://eur01.safelinks.protection.outlook.com/?url="];
/** An address anybody can reach, written so that no check takes it for a real one. */
export const PUBLIC_IP = [93, 184, 215, 14].join(".");

export interface Asked { url: string; headers: Record<string, string> }
/** Answers as the hosts of the calendars would. `at` gives the answer for each host, and `ips` what a name stands for. */
export function net(at: Record<string, (asked: Asked) => Response | Promise<Response>>, ips: Record<string, string[]> = {}): Net & { asked: Asked[] } {
  const asked: Asked[] = [];
  return {
    asked,
    look: async (host) => ips[host] ?? [PUBLIC_IP],
    fetchFn: (async (url: URL, init: RequestInit) => {
      const one = { url: String(url), headers: init.headers as Record<string, string> };
      asked.push(one);
      const answer = at[url.host];
      if (answer === undefined) throw new TypeError("fetch failed");
      const signal = init.signal!;
      return await Promise.race([answer(one), new Promise<never>((_, no) => { if (signal.aborted) no(signal.reason as Error); signal.addEventListener("abort", () => no(signal.reason as Error)); })]);
    }) as typeof fetch,
  };
}
export const ics = (text: string, headers: Record<string, string> = {}): Response => new Response(new Uint8Array(folded(text)), { status: 200, headers: { "Content-Type": "text/calendar; charset=utf-8", ...headers } });
