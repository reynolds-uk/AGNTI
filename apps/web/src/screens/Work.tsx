// Jobs handed to agents (DS1 B18, B20). The server sends none until orders P3 and P5; each filter says what will show.
import { useState } from "react";
import { Briefcase, CircleCheck, Hand } from "lucide-react";
import { Page, Empty, Segmented } from "../ui.tsx";

type Filter = "running" | "needs-you" | "finished";
const FILTERS = [
  { value: "running" as const, label: "Running" },
  { value: "needs-you" as const, label: "Needs you" },
  { value: "finished" as const, label: "Finished" },
];
const EMPTY = {
  running: { icon: Briefcase, title: "Nothing running", body: "Jobs you hand to agents show here, with their time, their spend so far, and Stop." },
  "needs-you": { icon: Hand, title: "Nothing waits on you", body: "When a job asks to spend more or to send something, it waits here for your yes." },
  finished: { icon: CircleCheck, title: "Nothing finished yet", body: "Finished jobs show here with their verdict and what they cost." },
};

export function Work() {
  const [filter, setFilter] = useState<Filter>("running");
  const e = EMPTY[filter];
  return (
    <Page title="Work">
      <div className="mb-4 lg:max-w-form"><Segmented label="Show" value={filter} onChange={setFilter} options={FILTERS} /></div>
      <Empty icon={e.icon} title={e.title}>{e.body}</Empty>
    </Page>
  );
}
