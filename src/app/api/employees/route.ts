import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { employeeInputSchema } from "@/domain/schemas";
import { createEmployee, listEmployees } from "@/server/services/employees";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => {
  const includeArchived = req.nextUrl.searchParams.get("includeArchived") === "1";
  return NextResponse.json({ employees: listEmployees(includeArchived) });
});
export const POST = api(async (req) => {
  const input = await parseJson(req, employeeInputSchema);
  const employee = await createEmployee(input);
  return NextResponse.json({ employee }, { status: employee.status === "ready" ? 201 : 202 });
});
