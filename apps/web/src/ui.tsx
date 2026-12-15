// Small parts every screen uses. Tokens only: no literal colours or sizes.
import type { ReactNode } from "react";

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-reading px-gutter pt-6 pb-[calc(var(--tab-bar)+env(safe-area-inset-bottom)+24px)]">
      <h1 className="text-page-title mb-6">{title}</h1>
      {children}
    </main>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-border bg-surface p-6">
      <h2 className="text-card-title mb-2">{title}</h2>
      <div className="text-text-secondary">{children}</div>
    </section>
  );
}

export function Button({ children, onClick, type = "button", disabled, quiet }: {
  children: ReactNode; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean; quiet?: boolean;
}) {
  const look = quiet
    ? "border border-border-control text-text hover:bg-surface-hover"
    : "bg-action text-action-text hover:bg-action-hover";
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`text-button min-h-tap rounded-control px-4 transition-colors duration-hover disabled:opacity-50 ${look}`}>
      {children}
    </button>
  );
}

export const fieldClass =
  "text-body min-h-tap w-full rounded-control border border-border-control bg-surface px-3 text-text placeholder:text-text-tertiary";
