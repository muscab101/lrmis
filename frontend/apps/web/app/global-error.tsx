"use client";

import { useEffect, useState } from "react";
import { isCutOffError, reloadOnce } from "@/lib/client/reload-once";

const TEXT = {
  en: { title: "The page needs to be loaded again", body: "Nothing you saved is lost.", button: "Load again" },
  so: { title: "Bogga waa in mar kale la soo raro", body: "Wixii aad kaydisay ma lumin.", button: "Mar kale soo rar" },
};

/**
 * Instead of Next.js's plain "Application error" when the whole page fails (our error page sits inside the layout, so
 * it can't show then): loads the page again by itself, and only if that didn't help says so, with a button.
 * Nothing from the app is used here, as any of it may be what failed.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [lang, setLang] = useState<"en" | "so" | null>(null);
  useEffect(() => {
    // Already leaving for another page: let that page open, and load this one again only if it never does.
    const timer = setTimeout(
      () => {
        if (!reloadOnce()) setLang(window.location.pathname.startsWith("/en") ? "en" : "so");
      },
      isCutOffError(error) ? 8000 : 0,
    );
    return () => clearTimeout(timer);
  }, [error]);
  const t = lang && TEXT[lang];
  return (
    <html lang={lang ?? "so"}>
      <body style={{ margin: 0, background: "Canvas", color: "CanvasText", colorScheme: "light dark", fontFamily: "system-ui, sans-serif" }}>
        {t && (
          <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 12, padding: 24, textAlign: "center" }}>
            <h1 style={{ margin: 0, fontSize: 22 }}>{t.title}</h1>
            <p style={{ margin: 0 }}>{t.body}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ padding: "10px 20px", border: 0, borderRadius: 8, background: "#1f45b8", color: "#fff", font: "inherit", cursor: "pointer" }}
            >
              {t.button}
            </button>
            {error.digest && <small>{error.digest}</small>}
          </main>
        )}
      </body>
    </html>
  );
}
