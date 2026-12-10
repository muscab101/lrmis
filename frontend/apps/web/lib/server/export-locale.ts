import "server-only";
import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";

const known = (x: string | null | undefined): x is string => !!x && (routing.locales as readonly string[]).includes(x);

/**
 * The language of a downloaded report: the language the app is showing when the button is pressed. Taken from
 * ?lang=, else the page it was opened from (/so/… or /en/…), else the language cookie, else the person's own setting.
 */
export function exportLocale(request: NextRequest, profileLocale?: string | null): string {
  const lang = request.nextUrl.searchParams.get("lang");
  if (known(lang)) return lang;
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const first = new URL(referer).pathname.split("/")[1];
      if (known(first)) return first;
    } catch {
      // not a URL: go on
    }
  }
  const cookie = request.cookies.get("NEXT_LOCALE")?.value;
  if (known(cookie)) return cookie;
  return known(profileLocale) ? profileLocale : routing.defaultLocale;
}
