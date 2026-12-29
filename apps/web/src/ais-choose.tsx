// Chat's own way to change who answers: the same list as on the AIs screen, read when it is opened.
import { useAis } from "./ais.tsx";
import { AIS_ERROR_TITLE, AIS_LOADING } from "./ais-model.ts";
import { ChooseSheet } from "./ais-sheets.tsx";
import { Sheet } from "./overlays.tsx";
import { ErrorState, SkeletonRows } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

export function ChooseAi({ open, onClose, onChanged, onMore }: { open: boolean; onClose: () => void; onChanged: () => void; onMore?: () => void }) {
  const { ais, error, loading, reload } = useAis(open, true);
  const slow = useShownLoading(open && loading && ais === null);
  if (ais !== null) return <ChooseSheet open={open} ais={ais} onClose={onClose} onChanged={onChanged} onMore={onMore && (() => { onClose(); onMore(); })} />;
  return (
    <Sheet open={open} title="Who answers Chat" onClose={onClose}>
      {error !== null ? <ErrorState title={AIS_ERROR_TITLE} reason={error} onRetry={() => void reload()} /> : slow && <SkeletonRows rows={3} label={AIS_LOADING} />}
    </Sheet>
  );
}
