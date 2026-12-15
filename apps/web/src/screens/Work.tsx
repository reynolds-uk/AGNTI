import { Page, Empty } from "../ui.tsx";

export function Work() {
  return (
    <Page title="Work">
      <Empty title="No jobs yet">
        Jobs you hand to agents will show here: what is running, its time and spend so far, and Stop.
        They arrive once the safety walls are built and reviewed.
      </Empty>
    </Page>
  );
}
