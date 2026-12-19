"use client";

import { TablePagerProvider } from "@dhulka/ui/table-body";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { TABLE_ROWS_COOKIE } from "@/lib/table-rows";

/** The pager's words, and the rows a person chose: one choice for every table, kept on their device for a year. */
export function TableRowsProvider({ rows: start, children }: { rows: number; children: ReactNode }) {
  const t = useTranslations("common");
  const router = useRouter();
  const [rows, setRows] = useState(start);
  const choose = (n: number) => {
    setRows(n);
    document.cookie = `${TABLE_ROWS_COOKIE}=${n}; path=/; max-age=31536000; samesite=lax`;
    // Lists the server pages start again from their first page.
    const url = new URL(window.location.href);
    if (url.searchParams.has("page") || url.searchParams.has("upage")) {
      url.searchParams.delete("page");
      url.searchParams.delete("upage");
      router.replace(url.pathname + url.search, { scroll: false });
    }
    router.refresh();
  };
  return (
    <TablePagerProvider labels={{ previous: t("previous"), next: t("next"), rows: t("rowsShown"), pageOf: (page, pages) => t("pageOf", { page, pages }) }} rows={rows} onRows={choose}>
      {children}
    </TablePagerProvider>
  );
}
