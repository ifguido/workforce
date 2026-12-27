import { serializeCompanyDoc } from "@workforce/company";
import { api } from "@/server/http/handler";
import { liveDoc } from "@/server/services/org";

export const dynamic = "force-dynamic";
// The company file: profile, departments and org chart. No conversations, no credentials.
export const GET = api(async () => {
  const doc = liveDoc();
  const name = (doc.company.name || "company").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "company";
  return new Response(serializeCompanyDoc(doc), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}.workforce.json"` } });
});
