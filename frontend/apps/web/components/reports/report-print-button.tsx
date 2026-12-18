"use client";

import { Button } from "@dhulka/ui/button";
import { Printer } from "lucide-react";

/** Prints the report's results (the page's print styles hide the menu and the parameters). */
export function ReportPrintButton({ label }: { label: string }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className="text-primary hover:bg-transparent hover:text-primary/80 dark:hover:bg-transparent"
      onClick={() => window.print()}
    >
      <Printer aria-hidden />
      {label}
    </Button>
  );
}
