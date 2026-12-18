import type { SignInSteps } from "@/app/api/sign-in/route";

/**
 * Signs in (or changes who is signed in) when another page is opened right after. Use this instead of calling the
 * action: see app/api/sign-in for why.
 */
export async function signIn<K extends keyof SignInSteps>(step: K, input: Parameters<SignInSteps[K]>[0]): Promise<Awaited<ReturnType<SignInSteps[K]>>> {
  type Result = Awaited<ReturnType<SignInSteps[K]>>;
  try {
    const res = await fetch("/api/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step, input }),
    });
    if (res.ok) return (await res.json()) as Result;
  } catch {
    /* offline: said below */
  }
  return { ok: false, error: { code: "UNKNOWN", requestId: "—" } } as Result;
}
