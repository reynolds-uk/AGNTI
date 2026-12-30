// Where the calendars most people use show the private address of a calendar. Each is one line, for the empty screen; the guide
// has the steps.

export const WHERE: readonly { name: string; line: string }[] = [
  { name: "Google Calendar", line: "On a computer: Settings, then your calendar's name on the left, then Integrate calendar. Copy the secret address in iCal format." },
  { name: "Outlook", line: "On the web: Settings, Calendar, Shared calendars, then Publish a calendar. Choose all details and copy the ICS link." },
  { name: "Apple Calendar", line: "On an iPhone: Calendars, then the i beside the calendar. Switch Public Calendar on, press Share Link and copy it." },
];
