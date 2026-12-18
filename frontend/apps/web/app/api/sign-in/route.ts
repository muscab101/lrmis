import { NextResponse } from "next/server";
import { startTestLoginAction, stopTestLoginAction } from "@/app/[locale]/(admin)/admin/activity/actions";
import {
  changePasswordAction,
  googleSignInAction,
  loginAction,
  mfaVerifyAction,
  otpVerifyAction,
  resetPasswordAction,
} from "@/app/[locale]/(auth)/actions";

/** Each checks its own fields and who may use it, as always; only the way they are called differs. */
const STEPS = {
  staff: loginAction,
  citizen: otpVerifyAction,
  google: googleSignInAction,
  mfa: mfaVerifyAction,
  changePassword: changePasswordAction,
  resetPassword: resetPasswordAction,
  startTest: startTestLoginAction,
  stopTest: stopTestLoginAction,
};
export type SignInSteps = typeof STEPS;

/**
 * Everything that changes who is signed in and then opens another page. Called as a form action, it makes Next.js send
 * the whole open page again as well; the browser leaves before that has arrived, and the cut-off download made Next.js
 * show "Application error" until the next page opened. From here only the answer is sent.
 */
export async function POST(request: Request) {
  // Only our own pages may sign someone in.
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host")) return NextResponse.json({}, { status: 403 });
  const body = (await request.json().catch(() => null)) as { step?: string; input?: unknown } | null;
  if (!body?.step || !Object.hasOwn(STEPS, body.step)) return NextResponse.json({}, { status: 400 });
  const run = STEPS[body.step as keyof SignInSteps] as (input: unknown) => Promise<unknown>;
  return NextResponse.json(await run(body.input), { headers: { "cache-control": "no-store" } });
}
