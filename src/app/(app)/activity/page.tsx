import { Page, PageHeader } from "@/components/ui";
import { ActivityList } from "@/components/activity-list";
export default function ActivityPage() {
  return (
    <Page>
      <PageHeader title="Activity" subtitle="Job runs and delegations as recorded by the runtime. Runtime completion is not the same as the objective being met." />
      <ActivityList />
    </Page>
  );
}
