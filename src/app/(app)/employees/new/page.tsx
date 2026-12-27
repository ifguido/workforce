import { Page, PageHeader } from "@/components/ui";
import { EmployeeForm } from "@/components/employee-form";

export default function HirePage() {
  return (
    <Page>
      <PageHeader title="Hire employee" subtitle="Creates a persistent OpenClaw agent with its own workspace, instructions and permissions." />
      <EmployeeForm />
    </Page>
  );
}
