import { ALL_PERMISSIONS } from "@dhulka/core/permissions";
import { describe, expect, it } from "vitest";
import { PERMISSION_ROWS } from "@/components/admin/permission-matrix";

// A user's Powers tab and Roles: every page of the system has its own row, and every power has exactly one box.
describe("powers grid", () => {
  const keys = PERMISSION_ROWS.flatMap((r) => [...Object.values(r.cells), ...r.specials]);

  it("lists every page on the menu as its own row", () => {
    const ids = PERMISSION_ROWS.map((r) => r.id);
    for (const id of ["yet_to_register", "demolished", "id_cards", "printers", "signature_stamp", "activity", "login_history", "health", "apartments", "managers", "points_of_sale", "verify", "chat", "assistant", "deleted", "incomplete", "reconciliation"]) {
      expect(ids).toContain(id);
    }
  });

  it("shows each power once", () => {
    expect(keys.length).toBe(new Set(keys).size);
  });

  it("has a box for every power except the parts no longer used (Disputes, Permits)", () => {
    const shown = new Set(keys);
    const missing = ALL_PERMISSIONS.filter((k) => !shown.has(k) && !k.startsWith("disputes.") && !k.startsWith("permits."));
    expect(missing).toEqual([]);
  });
});
