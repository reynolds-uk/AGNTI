// The account sheet: its rows and the small sheets each row opens.
import type { ReactNode } from "react";
import { Sun, Monitor, Moon, LogOut, ChevronRight } from "lucide-react";
import { Button, ListGroup, ListRow, Segmented, SkeletonRows, ErrorState } from "./ui.tsx";
import { Sheet } from "./overlays.tsx";
import { ModelRules, NoticeTest, SchedulesSection, Workers, MarkedWrong } from "./lazy.tsx";
import { accountRowsWithMarkedWrong } from "./account-rows-model.ts";
import { aboutLine } from "./about-model.ts";
import { deviceWords, passkeyTitle } from "./device-words.ts";
import { FRAME_SIGN_OUT_LABEL } from "./frame-model.ts";
import type { AccountRowId, FrameAccountRow } from "./frame-model.ts";
import type { ThemeChoice } from "./theme.ts";

const THEMES = [
  { value: "system" as const, label: "System", icon: Monitor },
  { value: "light" as const, label: "Light", icon: Sun },
  { value: "dark" as const, label: "Dark", icon: Moon },
];

export interface AccountSheetFactory {
  error: string | null;
  line: string | null;
  skeleton: boolean;
  onRetry: () => void;
  onOpen: () => void;
}

export interface AccountSheetDevice {
  userAgent: string;
  onPasskeySetup: () => void;
  onSignOut: () => void;
  signOutDisabled: boolean;
  signOutWhy: string | null;
}

export interface AccountSheetProps {
  title?: string;
  open: boolean;
  onClose: () => void;
  rows: readonly FrameAccountRow[];
  row: AccountRowId | null;
  onRow: (row: FrameAccountRow) => void;
  onCloseRow: () => void;
  about: unknown;
  aboutSkeleton?: boolean;
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  factory?: AccountSheetFactory;
  device?: AccountSheetDevice;
}

const Trailing = (): ReactNode => (
  <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />
);

/** The dot the account button shows, beside the row that says what it means. */
const AttentionDot = (): ReactNode => (
  <span aria-hidden className="size-2 rounded-pill bg-attention" />
);

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function wrapLine(text: string | undefined) {
  if (!text) return undefined;
  return <span className="break-words">{text}</span>;
}

export function AccountSheet({
  title = "Account",
  open,
  onClose,
  rows,
  row,
  onRow,
  onCloseRow,
  about,
  aboutSkeleton = false,
  theme,
  onTheme,
  factory,
  device,
}: AccountSheetProps) {
  const versionLine = aboutLine(about);
  const signOutLabel = FRAME_SIGN_OUT_LABEL;
  const openFactory = factory?.onOpen ?? (() => {});
  const sheetRows = accountRowsWithMarkedWrong(rows);

  return (
    <>
      <Sheet open={open} title={title} onClose={onClose}>
        <div className="flex flex-col gap-4">
          <ListGroup label="Account">
            {sheetRows.map((item) => (
              <ListRow key={item.id} title={wrapTitle(item.title)} line={wrapLine(item.line)}
                leading={item.attention === true ? <AttentionDot /> : undefined}
                onClick={() => onRow(item)}
                trailing={<Trailing />} />
            ))}
          </ListGroup>
          {factory !== undefined && factory.error !== null ? (
            <ErrorState title="Couldn't load what's being built" reason={factory.error}
              onRetry={factory.onRetry} />
          ) : factory !== undefined && factory.line !== null ? (
            <ListGroup label="Factory">
              <ListRow title={wrapTitle("Factory")} line={wrapLine(factory.line)}
                onClick={openFactory}
                trailing={<Trailing />} />
            </ListGroup>
          ) : factory !== undefined && factory.skeleton ? (
            <SkeletonRows rows={1} label="Checking what's being built" />
          ) : null}
        </div>
        {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
      </Sheet>
      {row === "appearance" && (
        <Sheet open title="Appearance" onClose={onCloseRow}>
          <div className="flex flex-col gap-4">
            <div>
              <p className="mb-2 text-sm font-medium text-text">Theme</p>
              <Segmented label="Theme" value={theme} onChange={onTheme}
                options={THEMES.map(({ value, label }) => ({ value, label }))} />
            </div>
            {versionLine !== null ? (
              <p className="break-words text-sm text-text-secondary">{versionLine}</p>
            ) : aboutSkeleton ? (
              <SkeletonRows rows={1} label="Checking the version" />
            ) : null}
          </div>
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "notices" && (
        <Sheet open title="Notices" onClose={onCloseRow}>
          <div className="flex flex-col gap-2">
            <p className="break-words text-md text-text-secondary">Phone notices are sent when a job needs your yes or finishes.</p>
            <NoticeTest />
          </div>
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "schedules" && (
        <Sheet open title="Schedules" onClose={onCloseRow}>
          <SchedulesSection />
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "model-rules" && (
        <Sheet open title="Model rules" onClose={onCloseRow}>
          <ModelRules />
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "workers" && (
        <Sheet open title="Workers" onClose={onCloseRow}>
          <Workers />
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "marked-wrong" && (
        <Sheet open title="Marked wrong" onClose={onCloseRow}>
          <MarkedWrong />
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
      {row === "device" && (
        <Sheet open title="This device and sign out" onClose={onCloseRow}>
          <div className="flex flex-col gap-4">
            <ListGroup label="This device">
              <ListRow
                title={wrapTitle(`${passkeyTitle(deviceWords(device?.userAgent ?? ""))} for approvals`)}
                line={wrapLine("Set up the device's own sign-in so approving a spend asks for it.")}
                onClick={() => device?.onPasskeySetup()}
                trailing={<Trailing />} />
            </ListGroup>
            <Button look="secondary" icon={LogOut} onClick={() => device?.onSignOut()}
              disabled={device?.signOutDisabled} why={device?.signOutWhy ?? undefined} wide>{signOutLabel}</Button>
          </div>
          <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
        </Sheet>
      )}
    </>
  );
}
