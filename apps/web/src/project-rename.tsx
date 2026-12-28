// The Rename a project sheet: one name field, Save and Cancel. No other project field changes here.
// Design: the name field carries its limit and refusal under it; the server's refusal stays under the field.
// Design: offline says why Save cannot run and keeps what was typed.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { Sheet } from "./overlays.tsx";
import { Button, Field, useOnline } from "./ui.tsx";
import {
  PROJECT_RENAME_CANCEL_LABEL,
  PROJECT_RENAME_NAME_LABEL,
  PROJECT_RENAME_SAVE_LABEL,
  PROJECT_RENAME_SAVING_WHY,
  PROJECT_RENAME_TITLE,
  projectRenameAnnouncement,
  projectRenameErrorMessage,
  projectRenameName,
  projectRenameSurface,
} from "./project-rename-model.ts";

export interface ProjectRenameSheetProps {
  open: boolean;
  project: { id: number; name: string };
  onClose: () => void;
  onRenamed: (name: string) => void;
}

export function ProjectRenameSheet({ open, project, onClose, onRenamed }: ProjectRenameSheetProps) {
  const online = useOnline();
  const [name, setName] = useState(project.name);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setSaving(false);
    setFailure(null);
  }, [open, project.id, project.name]);

  const surface = projectRenameSurface({
    online,
    originalName: project.name,
    name,
    saving,
    failure,
  });

  const save = async () => {
    if (saving || !online) return;
    const checked = projectRenameName(name, project.name);
    if (!checked.ok) return;
    setSaving(true);
    setFailure(null);
    try {
      const reply = await api.renameProject(project.id, checked.clean);
      onRenamed(reply.name);
      onClose();
    } catch (error) {
      setFailure(projectRenameErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      title={PROJECT_RENAME_TITLE}
      onClose={onClose}
      footer={(
        <>
          <Button
            type="submit"
            wide
            waiting={saving}
            disabled={!surface.canSave}
            why={!surface.canSave ? surface.why ?? undefined : undefined}
            onClick={() => { void save(); }}>
            {PROJECT_RENAME_SAVE_LABEL}
          </Button>
          <Button
            look="secondary"
            wide
            onClick={onClose}
            disabled={saving}
            why={saving ? PROJECT_RENAME_SAVING_WHY : undefined}>
            {PROJECT_RENAME_CANCEL_LABEL}
          </Button>
        </>
      )}>
      <p role="status" className="sr-only">{projectRenameAnnouncement(surface)}</p>
      {surface.failure !== null && (
        <p role="alert" className="sr-only">{surface.failure}</p>
      )}
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}
        className="flex flex-col gap-4 pt-1">
        {surface.kind === "offline" && (
          <p role="status" className="text-md text-text-secondary">{surface.body}</p>
        )}
        <Field
          label={PROJECT_RENAME_NAME_LABEL}
          value={name}
          disabled={saving}
          onChange={(event) => { setName(event.target.value); setFailure(null); }}
          error={surface.failure}
          hint={surface.failure === null ? surface.why ?? undefined : undefined}
          enterKeyHint="done"
          autoFocus />
      </form>
    </Sheet>
  );
}
