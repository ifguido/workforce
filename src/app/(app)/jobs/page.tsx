import { Page, PageHeader } from "@/components/ui";
import { JobsPanel } from "@/components/jobs-panel";
export default function JobsPage() {
  return (
    <Page>
      <PageHeader title="Jobs" subtitle="Recurring and one-time work, scheduled by the OpenClaw Gateway." />
      <JobsPanel />
    </Page>
  );
}
