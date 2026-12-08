import { NextResponse, type NextRequest } from "next/server";
import { importTemplate } from "@/lib/server/land-import";
import { createClient } from "@/lib/supabase/server";

/** Land → Import from Excel: the template to fill in (for staff who may add land). */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const [{ data: survey }, { data: apply }] = await Promise.all([
    supabase.rpc("has_permission", { p_key: "surveys.create" }),
    supabase.rpc("has_permission", { p_key: "applications.create" }),
  ]);
  if (!survey && !apply) return NextResponse.json({ code: "PERMISSION_DENIED" }, { status: 403 });
  const locale = request.nextUrl.searchParams.get("locale") === "so" ? "so" : "en";
  const body = await importTemplate(locale);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="lrmis-land-import-template.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
