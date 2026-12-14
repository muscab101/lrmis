"use client";

import { SearchForm } from "@/components/forms/search-form";

/**
 * The Report Parameters form (like the old LRMIS): nothing runs until Generate Report is pressed. Choosing a district,
 * section or sector reloads the form so the next list fills in, without running the report.
 */
export function ReportParamsForm({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <SearchForm
      className={`group/params ${className ?? ""}`}
      onChange={(e) => {
        const el = e.target as unknown as HTMLSelectElement;
        if (["district", "section", "sector"].includes(el.name)) e.currentTarget.requestSubmit();
      }}
    >
      {children}
    </SearchForm>
  );
}
