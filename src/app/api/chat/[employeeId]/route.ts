import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { chatSendSchema } from "@/domain/schemas";
import { getConversation, sendMessage } from "@/server/services/chat";

export const dynamic = "force-dynamic";
type P = { employeeId: string };
export const GET = api<P>(async (_req, { employeeId }) => NextResponse.json(await getConversation(employeeId)));
export const POST = api<P>(async (req, { employeeId }) => {
  const { text, requestId } = await parseJson(req, chatSendSchema);
  return NextResponse.json(await sendMessage(employeeId, text, requestId), { status: 202 });
});
