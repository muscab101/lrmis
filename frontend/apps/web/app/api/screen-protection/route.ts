import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Whether screenshots and screen recording are blocked (Settings: security.screenshot_block). The LRMIS desktop app
 * asks this when it starts, and keeps its window out of screenshots and screen sharing only when it is on. Public: it
 * holds nothing but on/off.
 */
export async function GET() {
  let on = true;
  try {
    const admin = await createAdminClient();
    const { data } = await admin.from("settings").select("value").eq("key", "security.screenshot_block").maybeSingle();
    on = (data as { value: unknown } | null)?.value !== false;
  } catch {
    on = true;
  }
  return NextResponse.json({ on }, { headers: { "cache-control": "no-store" } });
}
