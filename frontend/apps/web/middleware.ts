import { createServerClient } from "@supabase/ssr";
import createIntlMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { IMPERSONATION_COOKIE, openImpersonation } from "./lib/impersonation";

const intl = createIntlMiddleware(routing);

/** The only paths (after the locale) that open without signing in. Every other address, known or not, goes to the sign-in page. */
const PUBLIC = [
  /^\/$/,
  /^\/login$/,
  /^\/citizen\/login$/,
  /^\/forgot-password$/,
  /^\/setup$/,
  /^\/verify(\/|$)/,
  /^\/pay\//,
  /^\/notices$/,
  /^\/agent-print\//,
];
/** Steps of the sign-in flow: need a user but skip the staff gates. */
const AUTH_FLOW = [/^\/mfa$/, /^\/change-password$/, /^\/reset-password$/];
/** Citizen portal. Everything else is the staff area. */
const CITIZEN = [/^\/portal(\/|$)/];
/** Top-level staff sections. Anything else is unknown: a signed-in person gets the 404 page. */
const STAFF =
  /^\/(dashboard|incomplete|map|chat|printers|demolished|deleted|applications|parcels|apartments|owners|surveys|valuation|billing|invoices|payments|collections|cashier|points-of-sale|accounting|transfers|disputes|permits|documents|reports|assistant|messages|locations|audit|admin|design)(\/|$)/;

const IDLE_COOKIE = "dhulka_last_seen";
const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES ?? 30);

interface SessionState {
  kind: "staff" | "citizen";
  status: "active" | "invited" | "suspended" | "deleted";
  deleted: boolean;
  must_change_password: boolean;
  mfa_required: boolean;
  permissions_changed_at: number;
}

export async function middleware(request: NextRequest) {
  const response = intl(request);
  // Locale redirect (e.g. /admin → /so/admin): let next-intl answer first.
  if (response.headers.get("location")) return response;

  const [, maybeLocale = "", ...rest] = request.nextUrl.pathname.split("/");
  const locale = (routing.locales as readonly string[]).includes(maybeLocale)
    ? maybeLocale
    : routing.defaultLocale;
  const path = `/${rest.join("/")}`.replace(/\/$/, "") || "/";

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response; // not configured: pages show a clear setup error

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value, options } of toSet) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const redirectTo = (target: string, params?: Record<string, string>) => {
    const dest = new URL(`/${locale}${target}`, request.url);
    for (const [k, v] of Object.entries(params ?? {})) dest.searchParams.set(k, v);
    const res = NextResponse.redirect(dest);
    for (const c of response.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  // Checked locally with the project's public key (refreshed when it runs out): no trip to the auth server.
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  const user = claims?.sub ? { id: claims.sub } : null;

  const isPublic = PUBLIC.some((r) => r.test(path));
  const isAuthFlow = AUTH_FLOW.some((r) => r.test(path));
  const isCitizen = CITIZEN.some((r) => r.test(path));
  const isStaff = !isPublic && !isAuthFlow && !isCitizen;
  if (isPublic) return response;
  const isUnknown = isStaff && !STAFF.test(path);

  if (!user) {
    // An unknown address has no page to come back to after signing in.
    return redirectTo(isCitizen ? "/citizen/login" : "/login", isUnknown ? undefined : { next: request.nextUrl.pathname });
  }
  if (isUnknown) return response;

  const { data } = await supabase.rpc("my_session_state");
  const state = data as SessionState | null;
  if (!state || state.deleted || state.status === "suspended" || state.status === "deleted") {
    await supabase.auth.signOut();
    return redirectTo("/login", { error: "ACCOUNT_SUSPENDED" });
  }

  // Roles/districts changed since this token was issued → refresh so JWT claims are current.
  if (state.permissions_changed_at > Number(claims?.iat ?? 0)) {
    await supabase.auth.refreshSession();
  }

  if (isStaff || isAuthFlow) {
    if (state.kind !== "staff") return isStaff ? redirectTo("/portal") : response;

    // Idle timeout for staff sessions.
    // Activity from before the current sign-in doesn't count (a stale cookie from an earlier session).
    const lastSeen = Number(request.cookies.get(IDLE_COOKIE)?.value ?? 0);
    // When they signed in: the latest sign-in step recorded in the token.
    const signedInAt = Math.max(
      0,
      ...(claims?.amr ?? []).map((a) => (typeof a === "string" ? 0 : Number(a.timestamp) * 1000)),
    );
    if (lastSeen && lastSeen > signedInAt && Date.now() - lastSeen > IDLE_MINUTES * 60_000) {
      // Only this browser sat idle: sign it out, not the person's other devices (a stale tab used to end every session).
      await supabase.auth.signOut({ scope: "local" });
      const res = redirectTo("/login", {
        error: "SESSION_EXPIRED",
        next: request.nextUrl.pathname,
      });
      res.cookies.delete(IDLE_COOKIE);
      return res;
    }
    response.cookies.set(IDLE_COOKIE, String(Date.now()), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });

    // A super admin testing this account doesn't set its password or do its 2FA.
    const testing = await openImpersonation(
      request.cookies.get(IMPERSONATION_COOKIE)?.value,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    );
    if (testing?.target === user.id) return response;

    const needsPassword = state.must_change_password || state.status === "invited";
    if (needsPassword) {
      return path === "/change-password" || path === "/reset-password"
        ? response
        : redirectTo("/change-password");
    }
    if (state.mfa_required) {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel !== "aal2") return path === "/mfa" ? response : redirectTo("/mfa");
    }
    // Fully signed in: the 2FA step is done. (Changing the password voluntarily stays allowed.)
    if (path === "/mfa") return redirectTo("/dashboard");
  }

  return response;
}

export const config = {
  // Everything except API routes, auth callbacks, Next internals and static files.
  // Pages always start with the language, so those are always checked, even with a dot in the address.
  matcher: ["/((?!api|auth|_next|_vercel|.*\\..*).*)", "/(en|so)/:path*"],
};
