import "server-only";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/** Opened inside the LRMIS desktop app (its window is protected from screenshots and screen sharing). */
export async function inDesktopApp() {
  return /\bLRMISDesktop\/\d/.test((await headers()).get("user-agent") ?? "");
}

/**
 * Certificates and ID cards are shown on screen only inside the desktop app (CERTIFICATES_DESKTOP_ONLY=on). In a normal
 * browser their page asks to open them in the app. Printing through the print program is not affected.
 */
export async function certificateHidden() {
  return process.env.CERTIFICATES_DESKTOP_ONLY === "on" && !(await inDesktopApp());
}

/**
 * Whether certificates and ID cards turn black on screen when a screenshot starts (Settings:
 * security.screenshot_block). Off for now at the user's request (2026-11-30); on again by switching the setting.
 */
export async function screenshotBlockOn() {
  const { data } = await (await createClient()).rpc("screenshot_block_on");
  return data !== false;
}
