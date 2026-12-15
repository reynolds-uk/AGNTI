// What needs you, what finished, what moved (DS1 B20). Jobs and approvals arrive with orders P3 and P5;
// until then the server sends none, and the screen says so plainly.
import { Sun } from "lucide-react";
import { Page, Empty } from "../ui.tsx";
import { longDay } from "../dates.ts";

export function Today() {
  return (
    <Page title="Today">
      <p className="text-sm -mt-4 mb-6 text-text-secondary lg:-mt-5">{longDay(new Date())}</p>
      <Empty icon={Sun} title="Nothing needs you">
        When work finishes, waits for your yes, or a promise falls due, it shows here first.
      </Empty>
    </Page>
  );
}
