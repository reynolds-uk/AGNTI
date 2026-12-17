const maxLines = 5;
const staleHours = 12;
const staleMs = staleHours * 60 * 60 * 1000;

export type Brief = {
  headline: string;
  sections: { title: string; lines: string[] }[];
  madeAt: string;
};

export type BriefView = {
  title: "Good morning" | "Good afternoon" | "Good evening";
  headline: string;
  sections: { title: string; lines: string[]; more: number }[];
  stale: boolean;
};

function greeting(now: Date): BriefView["title"] {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function briefView(b: Brief, now: Date): BriefView {
  const madeAt = new Date(b.madeAt).getTime();
  const sections = b.sections.map((section) => ({
    title: section.title,
    lines: section.lines.slice(0, maxLines),
    more: Math.max(0, section.lines.length - maxLines),
  }));
  return {
    title: greeting(now),
    headline: b.headline,
    sections,
    stale: now.getTime() - madeAt > staleMs,
  };
}
