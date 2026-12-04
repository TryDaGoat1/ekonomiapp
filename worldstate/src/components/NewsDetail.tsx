"use client";
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, Modal } from "@/ui/primitives";

export default function NewsDetail() {
  const g = useGame();
  const w = g.world!;
  const n = w.news.find((x) => x.id === g.newsDetail);
  if (!n) return null;
  const close = () => g.openNews(null);
  return (
    <Modal title={`${formatDate(n.date)} · ${n.category}`} onClose={close}>
      <article className="space-y-3 p-4">
        <div className="flex gap-1.5"><Badge tone="warn">{t("news.disclaimer")}</Badge>{n.importance === 3 && <Badge tone="danger">Major</Badge>}</div>
        <h3 className="text-lg leading-snug font-semibold">{n.headline}</h3>
        <p className="text-sm leading-relaxed text-ink-2">{n.body}</p>
        {!!n.consequences.length && (
          <div><div className="label mb-1">Consequences</div><ul className="space-y-0.5 text-xs text-ink-2">{n.consequences.map((c) => <li key={c}>· {c}</li>)}</ul></div>
        )}
        <div>
          <div className="label mb-1.5">Countries involved</div>
          <div className="flex flex-wrap gap-1.5">
            {n.countries.filter((c) => w.countries[c]).map((c) => (
              <Button key={c} className="!px-2 !py-1 text-xs" onClick={() => { g.flyTo(c); close(); g.setSheet("country"); }}>
                <Flag code={w.countries[c].flag} name={w.countries[c].name} size={16} />{w.countries[c].name}
              </Button>
            ))}
          </div>
        </div>
      </article>
    </Modal>
  );
}
