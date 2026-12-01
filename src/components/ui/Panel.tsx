import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  action?: ReactNode;
  /** Tar bort inre marginal, t.ex. för listor som går kant i kant. */
  flush?: boolean;
}

/** Grundytan för innehåll. 1 px linje, radie 10 px, ingen skugga. */
export function Panel({ title, action, flush, className, children, ...props }: PanelProps) {
  return (
    <section className={cn("rounded-md border border-line bg-surface", className)} {...props}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-4 px-5 pt-4">
          {title && <h2 className="text-sm font-medium text-ink-2">{title}</h2>}
          {action}
        </header>
      )}
      <div className={cn(!flush && "px-5 pb-5", !flush && (title || action) ? "pt-3" : !flush && "pt-5")}>
        {children}
      </div>
    </section>
  );
}
