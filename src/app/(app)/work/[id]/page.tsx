import { Page } from "@/components/ui";
import { GoalDetail } from "@/components/work";

export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Page wide><GoalDetail id={id} /></Page>;
}
