"use client";

import { Toaster } from "@dhulka/ui/toaster";
import { TooltipProvider } from "@dhulka/ui/form-controls";
import { TablePagerProvider } from "@dhulka/ui/table-body";
import { useTranslations } from "next-intl";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        <TablePagerProvider labels={{ previous: t("previous"), next: t("next"), rows: t("rowsShown"), pageOf: (page, pages) => t("pageOf", { page, pages }) }}>{children}</TablePagerProvider>
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  );
}
