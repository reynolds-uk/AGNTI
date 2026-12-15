// B8: G then T, C, P or W moves between the four screens on desk.

const TABS = {
  t: "today",
  c: "chat",
  p: "projects",
  w: "work",
} as const;

export function nextTab(prev: string | null, key: string, at: number, prevAt: number): { tab: "today" | "chat" | "projects" | "work" | null; pending: string | null } {
  const k = key.toLowerCase();
  if (k === "g") return { tab: null, pending: "g" };
  if (prev === "g" && at - prevAt <= 1000) {
    const tab = TABS[k as keyof typeof TABS];
    if (tab) return { tab, pending: null };
  }
  return { tab: null, pending: null };
}
