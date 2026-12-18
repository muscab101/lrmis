"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { Button } from "@dhulka/ui/button";
import { EmptyState, Mono } from "@dhulka/ui/misc";
import { isOldPageError, reloadOnce } from "@/lib/client/reload-once";
import { PageLoading } from "@/components/shell/page-loading";

// A page that failed while loading (usually the database being slow for a moment after sitting idle) is loaded once
// more by itself before the error is shown. At most once per page every 30 seconds, so a real fault can't loop.
const RETRY_KEY = "dhulka:auto-retry";
const RETRY_GAP_MS = 30_000;

function claimRetry(page: string) {
  try {
    const last = JSON.parse(sessionStorage.getItem(RETRY_KEY) ?? "{}") as Record<string, number>;
    if (Date.now() - (last[page] ?? 0) < RETRY_GAP_MS) return false;
    sessionStorage.setItem(RETRY_KEY, JSON.stringify({ ...last, [page]: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errors");
  const router = useRouter();
  const [retrying, setRetrying] = useState(true);

  // Load the page's data again from the server, then show it.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  useEffect(() => {
    if (isOldPageError(error) && reloadOnce()) return;
    if (claimRetry(window.location.pathname + window.location.search)) retry();
    else setRetrying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per error
  }, [error]);

  if (retrying) return <PageLoading />;

  return (
    <main className="flex min-h-[70dvh] items-center justify-center p-6">
      <EmptyState
        icon={<AlertTriangle />}
        title={t("crashTitle")}
        description={
          <>
            {t("crashBody")}
            {error.digest && (
              <span className="mt-2 block">
                {t("reference")}: <Mono>{error.digest}</Mono>
              </span>
            )}
          </>
        }
        action={<Button onClick={retry}>{t("tryAgain")}</Button>}
      />
    </main>
  );
}
