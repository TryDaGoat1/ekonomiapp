import { Panel } from "@/components/ui/Panel";
import { Page, PageHeader } from "./PageHeader";

export function ComingSoon({ title, phase, description }: { title: string; phase: number; description: string }) {
  return (
    <Page>
      <PageHeader title={title} />
      <Panel>
        <p className="text-sm text-ink-2">Byggs i etapp {phase}.</p>
        <p className="mt-2 max-w-prose text-base text-ink">{description}</p>
      </Panel>
    </Page>
  );
}
