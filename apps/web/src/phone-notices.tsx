// Notices on this device: on or off with one press, or in one line why not. And a test notice, once they go anywhere.
import { NoticeTest } from "./notice-test.tsx";
import { NOTICES_OFF, NOTICES_OFFLINE, NOTICES_ON, NOTICES_SAY, alsoWords, anyNotices } from "./phone-notices-model.ts";
import { useNotices } from "./use-notices.ts";
import { Button, SkeletonRows, useOnline, useShowSkeleton } from "./ui.tsx";

export function PhoneNotices({ onChanged }: { /** The count beside it is out of date. */ onChanged?: () => void } = {}) {
  const online = useOnline();
  const { view, state, lost, busy, failed, look, turn } = useNotices(online, onChanged);
  const skeleton = useShowSkeleton(online && view === null && lost === null);
  const why = online ? undefined : "You're offline";
  if (view === null || state === null) {
    if (!online) return <p className="mt-2 text-sm text-text-secondary">{NOTICES_OFFLINE}</p>;
    if (lost !== null) return <div className="mt-2 flex flex-col items-start gap-2"><p role="alert" className="break-words text-sm text-danger">{lost}</p><Button look="secondary" onClick={look}>Try again</Button></div>;
    return <div className="mt-2 min-h-14">{skeleton && <SkeletonRows rows={1} label="Looking whether notices are on" />}</div>;
  }
  const also = alsoWords(view);
  return (
    <div className="mt-2 flex min-w-0 max-w-reading flex-col gap-4">
      <div className="flex min-w-0 flex-col items-start gap-3">
        <p role="status" className="break-words text-md text-text-secondary">{state.line}{state.kind === "on" ? ` ${NOTICES_SAY}` : ""}</p>
        {also !== null && <p className="break-words text-sm text-text-secondary">{also}</p>}
        {state.kind === "off" && <Button waiting={busy} disabled={!online} why={why} onClick={() => turn(true)}>{NOTICES_ON}</Button>}
        {state.kind === "on" && <Button look="secondary" waiting={busy} disabled={!online} why={why} onClick={() => turn(false)}>{NOTICES_OFF}</Button>}
        {failed !== null && <p role="alert" className="break-words text-sm text-danger">{failed}</p>}
      </div>
      {anyNotices(view) && <NoticeTest onSent={look} />}
    </div>
  );
}
