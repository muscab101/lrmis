"use client";

import { Button } from "@dhulka/ui/button";
import { Printer } from "lucide-react";

/** Prints the report's results (the page's print styles hide the menu and the parameters). */
export function ReportPrintButton({ label }: { label: string }) {
  return (
    <Button size="sm" variant="outline" onClick={() => window.print()}>
      <Printer aria-hidden />
      {label}
    </Button>
  );
}
