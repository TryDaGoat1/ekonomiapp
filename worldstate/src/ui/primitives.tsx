"use client";
/** Grundkomponenter för gränssnittet. Enda stället med återanvända stilbeslut. */
import type { ReactNode } from "react";
import { asset } from "@/map/geo";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

const ICONS: Record<string, string> = {
  play: "M7 5l11 7-11 7z", pause: "M7 5h3v14H7zM14 5h3v14h-3z", left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6", up: "M6 15l6-6 6 6", close: "M6 6l12 12M18 6L6 18", menu: "M4 7h16M4 12h16M4 17h16",
  globe: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
  bank: "M12 4l8 5H4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
  home: "M4 11l8-7 8 7v9H4zM10 20v-5h4v5",
  trade: "M4 8h14l-3-3M20 16H6l3 3",
  chat: "M4 5h16v11H9l-5 4z", news: "M5 5h11v14H5zM16 9h3v8a2 2 0 01-2 2M8 9h5M8 12h5M8 15h3", flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  send: "M4 12l16-8-6 16-2-7z", save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6", search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4",
};

export function Icon({ name, size = 16, className }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  const filled = name === "play" || name === "pause";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden
      fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Flag({ code, name, size = 20 }: { code: string | null; name: string; size?: number }) {
  const h = Math.round(size * 0.75);
  if (!code) return (
    <span className="inline-grid shrink-0 place-items-center rounded-[2px] border border-line-strong bg-raised text-[9px] font-semibold text-ink-2" style={{ width: size, height: h }}>
      {name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2)}
    </span>
  );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={asset(`flags/${code}.svg`)} alt="" width={size} height={h} className="shrink-0 rounded-[2px] object-cover ring-1 ring-white/10" style={{ width: size, height: h }} />;
}

export function Button({ children, onClick, variant = "default", className, disabled, type = "button", title }: {
  children: ReactNode; onClick?: () => void; variant?: "default" | "primary" | "ghost" | "danger"; className?: string; disabled?: boolean; type?: "button" | "submit"; title?: string;
}) {
  const v = {
    default: "border-line-strong bg-raised text-ink hover:border-ink-3",
    primary: "border-accent/60 bg-accent-dim text-ink hover:border-accent",
    ghost: "border-transparent text-ink-2 hover:bg-raised hover:text-ink",
    danger: "border-danger/50 bg-danger/10 text-ink hover:border-danger",
  }[variant];
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick}
      className={cx("inline-flex items-center justify-center gap-2 rounded-sm border px-3 py-1.5 text-sm transition-colors duration-150 disabled:opacity-40 disabled:pointer-events-none", v, className)}>
      {children}
    </button>
  );
}

export function IconButton({ icon, label, onClick, active, className, badge }: { icon: string; label: string; onClick?: () => void; active?: boolean; className?: string; badge?: number }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={cx("relative grid h-8 w-8 place-items-center rounded-sm text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink", active && "bg-raised text-ink", className)}>
      <Icon name={icon} />
      {!!badge && <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[9px] font-semibold text-bg">{badge}</span>}
    </button>
  );
}

export function PanelHeader({ title, right, onCollapse, collapseIcon = "left" }: { title: ReactNode; right?: ReactNode; onCollapse?: () => void; collapseIcon?: string }) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
      <div className="label flex-1 truncate">{title}</div>
      {right}
      {onCollapse && <IconButton icon={collapseIcon} label="Collapse panel" onClick={onCollapse} className="h-7 w-7" />}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; badge?: number }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="scroll-thin flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} onClick={() => onChange(t.id)}
          className={cx("relative whitespace-nowrap px-2.5 py-2 text-xs transition-colors duration-150", t.id === value ? "text-ink" : "text-ink-3 hover:text-ink-2")}>
          {t.label}{t.badge ? <span className="ml-1 text-accent">{t.badge}</span> : null}
          {t.id === value && <span className="absolute inset-x-2 -bottom-px h-px bg-accent" />}
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "accent" | "warn" | "danger" | "ok" }) {
  const t = { default: "border-line-strong text-ink-2", accent: "border-accent/50 text-accent", warn: "border-warn/50 text-warn", danger: "border-danger/50 text-danger", ok: "border-ok/50 text-ok" }[tone];
  return <span className={cx("inline-flex items-center rounded-sm border px-1.5 py-px text-[10px] font-medium tracking-wide uppercase", t)}>{children}</span>;
}

export function Meter({ value, tone }: { value: number; tone?: "accent" | "warn" | "danger" | "ok" }) {
  const t = tone ?? (value < 30 ? "danger" : value < 50 ? "warn" : "accent");
  const bg = { accent: "bg-accent", warn: "bg-warn", danger: "bg-danger", ok: "bg-ok" }[t];
  return <div className="h-1 w-full overflow-hidden rounded-full bg-line"><div className={cx("h-full transition-[width] duration-200", bg)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function Modal({ children, onClose, title, wide }: { children: ReactNode; onClose: () => void; title: string; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div className={cx("fade-in flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay", wide ? "max-w-2xl" : "max-w-md")} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <PanelHeader title={title} right={<IconButton icon="close" label="Close" onClick={onClose} className="h-7 w-7" />} />
        <div className="scroll-thin overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
