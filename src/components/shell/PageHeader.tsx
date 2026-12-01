import type { ReactNode } from "react";

export function PageHeader({ title, meta, action }: { title: string; meta?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4 pb-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-ink">{title}</h1>
        {meta && <p className="mt-0.5 text-sm text-ink-2">{meta}</p>}
      </div>
      {action}
    </header>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 md:px-10 md:py-10">{children}</main>;
}
