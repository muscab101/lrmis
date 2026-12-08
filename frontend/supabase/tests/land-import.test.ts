import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, createDb, createStaff, scalar, square } from "./harness";

// Land → Import from Excel (0338): each row is a new registration, placed by guess near the district's centre.
let db: PGlite;
let admin: string;
let surveyor: string;
let cashier: string;
let hodan: string;
let nbhd: string;

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toThrow(new RegExp(`^${code}`));
}
const row = (extra: Record<string, unknown> = {}) => ({
  district_id: hodan, neighbourhood_id: nbhd, plot_width_m: 12, plot_length_m: 15, house_no: "",
  property_type: "villa", land_use: "residential", owner_name: "Faadumo Cali Warsame", owner_phone: "+252615550301",
  upper_storeys: 0, file: "owners.xlsx", row: 2, ...extra,
});
const importRow = (user: string, p: Record<string, unknown>) =>
  asUser(db, user, (tx) => scalar<{ parcel_id: string; pun: string; party_id: string; owner_existing: boolean; bills: number }>(tx, `select public.land_import_row($1)`, [JSON.stringify(p)]));

beforeAll(async () => {
  db = await createDb();
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','Banaadir','Banadir') returning id`);
  // A district with its map (a 2 km square); its centre point is kept by a trigger.
  hodan = await scalar<string>(
    db,
    `insert into public.districts (region_id, code, name_so, name_en, geom)
     values ($1,'HDN','Hodan','Hodan', extensions.st_multi(extensions.st_setsrid(extensions.st_geomfromgeojson($2), 4326))) returning id`,
    [region, JSON.stringify(square(45.3, 2.04, 0.02))],
  );
  const section = await scalar<string>(db, `insert into public.sections (district_id, code, name_so, name_en) values ($1,'S1','S','S') returning id`, [hodan]);
  const sector = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'K1','K','K') returning id`, [section]);
  // Neighbourhoods have no map yet (as in the live system).
  nbhd = await scalar<string>(db, `insert into public.neighbourhoods (sector_id, code, name_so, name_en) values ($1,'HDAGCG01','HDAGCG01','HDAGCG01') returning id`, [sector]);
  admin = await bootstrapSuperAdmin(db);
  surveyor = await createStaff(db, admin, "surveyor@gmail.com", ["surveyor"], [hodan]);
  cashier = await createStaff(db, admin, "cashier@gmail.com", ["cashier"], [hodan]);
  await db.query(`insert into public.property_grades (code, name_so, name_en, amount) values ('villa','Villa','Villa', 0.5) on conflict (code) do update set amount = 0.5, active = true`);
});

describe("import land from Excel", () => {
  let first: Awaited<ReturnType<typeof importRow>>;

  it("a row becomes partial land with its owner and bill, placed by guess inside the district", async () => {
    first = await importRow(surveyor, row({ house_no: "7" }));
    expect(first.owner_existing).toBe(false);
    expect(first.bills).toBeGreaterThan(0);
    const l = await db.query<{ status: string; provisional: boolean; inside: boolean; area: string; type: string; note: string }>(
      `select p.status::text, (p.geom_provisional and p.location_guessed) provisional, p.area_m2::text area, p.property_type type,
              extensions.st_within(extensions.st_centroid(p.geom), d.geom) inside,
              (select h.note from public.parcel_history h where h.parcel_id = p.id and h.action = 'field_land_created') note
         from public.parcels p join public.districts d on d.id = p.district_id where p.id = $1`, [first.parcel_id]);
    expect(l.rows[0]).toMatchObject({ status: "draft", provisional: true, inside: true, area: "180.00", type: "villa", note: "Imported from Excel: owners.xlsx, row 2" });
    // Billed as a new registration: 180 m² × 0.5.
    const tax = await scalar<string>(db, `select i.total::text from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 and f.code = 'property_bill'`, [first.parcel_id]);
    expect(Number(tax)).toBe(90);
  });

  it("the same phone and name is the same owner; the same land again is refused", async () => {
    const second = await importRow(surveyor, row({ house_no: "8", plot_width_m: 10, row: 3 }));
    expect(second.owner_existing).toBe(true);
    expect(second.party_id).toBe(first.party_id);
    await expectError(importRow(surveyor, row({ house_no: "7", row: 4 })), "CONFLICT: already_imported");
    // A different person with the same phone is a new owner.
    const other = await importRow(surveyor, row({ owner_name: "Axmed Cali Warsame", house_no: "9", row: 5 }));
    expect(other.owner_existing).toBe(false);
  });

  it("a House No already used in the neighbourhood is refused, like the field form", async () => {
    await expectError(importRow(surveyor, row({ owner_name: "Hodan Maxamed", owner_phone: "+252615550399", house_no: "7" })), "CONFLICT: house_no_taken");
  });

  it("only staff who may add land can import", async () => {
    await expectError(importRow(cashier, row({ house_no: "10" })), "PERMISSION_DENIED");
  });
});
