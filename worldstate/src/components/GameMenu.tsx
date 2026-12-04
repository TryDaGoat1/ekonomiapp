"use client";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { storage, type SaveMeta } from "@/storage/saves";
import { useGame } from "@/store/game";
import { Button, Modal } from "@/ui/primitives";
import SettingsForm from "./SettingsForm";
import { SaveList } from "./StartMenu";

export default function GameMenu() {
  const g = useGame();
  const [view, setView] = useState<"main" | "save" | "load" | "settings">("main");
  const [name, setName] = useState("");
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [msg, setMsg] = useState("");
  const refresh = () => storage.list().then(setSaves);
  useEffect(() => { void refresh(); }, []);
  const w = g.world!;
  const close = () => g.setMenuOpen(false);
  return (
    <Modal title={t("panel.menu")} onClose={close}>
      {view === "main" && (
        <div className="grid gap-2 p-4">
          <Button variant="primary" onClick={close}>{t("menu.resume")}</Button>
          <Button onClick={() => { setName(`${w.countries[w.playerId].name} ${w.date}`); setView("save"); }}>{t("menu.save")}</Button>
          <Button onClick={() => setView("load")}>{t("menu.load")}</Button>
          <Button onClick={() => setView("settings")}>{t("menu.settings")}</Button>
          <Button variant="ghost" onClick={() => void g.exitToMenu()}>{t("menu.exit")}</Button>
          {g.lastAutosave && <p className="text-center text-[11px] text-ink-3">Autosaved at game date {g.lastAutosave}. Time stops when you close the game.</p>}
        </div>
      )}
      {view === "save" && (
        <form className="space-y-3 p-4" onSubmit={async (e) => { e.preventDefault(); await g.saveGame(name || "Save"); setMsg("Saved."); await refresh(); }}>
          <label className="label block" htmlFor="save-name">{t("menu.saveName")}</label>
          <input id="save-name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-sm border border-line bg-bg px-2.5 py-2 text-sm outline-none focus:border-accent/60" />
          <div className="flex gap-2"><Button type="submit" variant="primary">{t("menu.save")}</Button><Button variant="ghost" onClick={() => setView("main")}>{t("menu.back")}</Button></div>
          {msg && <p className="text-xs text-ok">{msg}</p>}
        </form>
      )}
      {view === "load" && (
        <div>
          <SaveList saves={saves} onLoad={(s) => void g.loadGame(s)} onDelete={(s) => void storage.remove(s).then(refresh)} />
          <div className="border-t border-line p-3"><Button variant="ghost" onClick={() => setView("main")}>{t("menu.back")}</Button></div>
        </div>
      )}
      {view === "settings" && <div><SettingsForm /><div className="border-t border-line p-3"><Button variant="ghost" onClick={() => setView("main")}>{t("menu.back")}</Button></div></div>}
    </Modal>
  );
}
