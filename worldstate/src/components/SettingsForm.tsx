"use client";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { cx } from "@/ui/primitives";

const KEY = "worldstate:settings";
export interface Settings { autoPause: 0 | 2 | 3 }
export function loadSettings(): Settings {
  try { return { autoPause: 3, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { autoPause: 3 }; }
}

export default function SettingsForm() {
  const [s, setS] = useState<Settings>({ autoPause: 3 });
  const { world, bump } = useGame();
  useEffect(() => setS(loadSettings()), []);
  const update = (n: Settings) => {
    setS(n);
    localStorage.setItem(KEY, JSON.stringify(n));
    if (world) { world.settings.autoPauseImportance = n.autoPause; bump(); }
  };
  const opts: [0 | 2 | 3, string][] = [[0, t("settings.autoPause.off")], [3, t("settings.autoPause.major")], [2, t("settings.autoPause.important")]];
  return (
    <div className="space-y-5 p-4">
      <fieldset>
        <legend className="label mb-2">{t("settings.autoPause")}</legend>
        <div className="grid gap-1">
          {opts.map(([v, label]) => (
            <button key={v} onClick={() => update({ ...s, autoPause: v })}
              className={cx("rounded-sm border px-3 py-2 text-left text-sm transition-colors duration-150", s.autoPause === v ? "border-accent/60 bg-accent-dim/50" : "border-line hover:border-line-strong")}>{label}</button>
          ))}
        </div>
      </fieldset>
      <div>
        <div className="label mb-2">{t("settings.language")}</div>
        <div className="text-sm text-ink-2">English <span className="text-ink-3">(more languages planned)</span></div>
      </div>
      <div>
        <div className="label mb-2">{t("advisor.provider")}</div>
        <div className="text-sm text-ink-2">Local simulation (offline, free). External AI providers can be connected later.</div>
      </div>
    </div>
  );
}
