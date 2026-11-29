import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, createDb, scalar, square } from "./harness";

// Apartments → Apartment / Storey building lists (0315): filter, count, page, owners and what each owes in one read.
let db: PGlite;
let admin: string;

type Out = { total: number; rows: { pun: string; property_type: string; owed: number; owners: string }[] };
const list = (q: string, owing: boolean, type: string) =>
  asUser(db, admin, (tx) => scalar<Out>(tx, `select public.single_buildings($1, $2, $3, 0, 50)`, [q, owing, type]));

beforeAll(async () => {
  db = await createDb();
  admin = await bootstrapSuperAdmin(db);
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','Banaadir','Banadir') returning id`);
  const district = await scalar<string>(db, `insert into public.districts (region_id, code, name_so, name_en) values ($1,'39','XW','XW') returning id`, [region]);
  const section = await scalar<string>(db, `insert into public.sections (district_id, code, name_so, name_en) values ($1,'01','S','S') returning id`, [district]);
  const sector = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'01','T','T') returning id`, [section]);
  const nbhd = await scalar<string>(db, `insert into public.neighbourhoods (sector_id, code, name_so, name_en) values ($1,'N1','N1','N1') returning id`, [sector]);
  const fee = await scalar<string>(db, `select id from public.fee_types where code = 'property_tax'`);
  // Two storey buildings (one owes), one apartment building that owes, and an ordinary house that owes (not listed).
  for (const [pun, type, lon, owes] of [
    ["STOREY-OWES", "storey", 45.3, true],
    ["STOREY-PAID", "storey", 45.31, false],
    ["APART-OWES", "apartment", 45.32, true],
    ["VILLA-OWES", "villa", 45.33, true],
  ] as const) {
    const id = await scalar<string>(
      db,
      `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, status, registered_at, property_type, geom)
       values ($1, 'A-' || $1, $2, $5, 'registered', now(), $3, extensions.st_setsrid(extensions.st_geomfromgeojson($4), 4326)) returning id`,
      [pun, district, type, JSON.stringify(square(lon, 2.04, 0.00005)), nbhd],
    );
    const owner = await scalar<string>(db, `insert into public.parties (kind, full_name) values ('person', $1) returning id`, [`Owner ${pun}`]);
    await db.query(`insert into public.parcel_owners (parcel_id, party_id, role, share_pct) values ($1, $2, 'owner', 100)`, [id, owner]);
    if (owes) {
      await db.query(
        `insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total)
         values ('INV-' || $1, $2, $3, $4, '2026', current_date, current_date + 60, 40)`,
        [pun, id, district, fee],
      );
      await db.query(`insert into public.invoice_lines (invoice_id, kind, description, amount) select id, 'tax', 'Tax', 40 from public.invoices where number = 'INV-' || $1`, [pun]);
    }
  }
});

describe("single buildings list (0315)", () => {
  it("still owing: only the buildings with an unpaid bill, with what they owe and their owner", async () => {
    const out = await list("", true, "storey");
    expect(out.total).toBe(1);
    expect(out.rows.map((r) => [r.pun, Number(r.owed), r.owners])).toEqual([["STOREY-OWES", 40, "Owner STOREY-OWES"]]);
  });

  it("all of one type, owing or not; both types when none is chosen; ordinary houses never", async () => {
    expect((await list("", false, "storey")).rows.map((r) => r.pun).sort()).toEqual(["STOREY-OWES", "STOREY-PAID"]);
    expect((await list("", true, "")).rows.map((r) => r.pun).sort()).toEqual(["APART-OWES", "STOREY-OWES"]);
  });

  it("searches the PUN, and a % in the search is plain text", async () => {
    expect((await list("paid", false, "storey")).rows.map((r) => r.pun)).toEqual(["STOREY-PAID"]);
    expect((await list("%", false, "storey")).total).toBe(0);
  });
});
