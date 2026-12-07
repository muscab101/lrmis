import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, completeLand, createDb, createStaff, scalar, square } from "./harness";

// Land saved as one house split into flats from its Edit (0331): the owner becomes the manager, every flat its own
// land and owner, and the unpaid bills are billed per flat.

let db: PGlite;
let admin: string;
let surveyor: string;
let hodan: string;
let nbhd: string;

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toThrow(new RegExp(`^${code}`));
}
const land = (extra: Record<string, unknown> = {}) => ({
  district_id: hodan, neighbourhood_id: nbhd, pin_lon: 45.3, pin_lat: 2.04, plot_width_m: 12, plot_length_m: 12,
  property_type: "apartment", land_use: "residential", owner_name: "Cabdi Xasan Nuur", owner_phone: "+252615550177", ...extra,
});
const split = (parcel: string, p: Record<string, unknown>) =>
  asUser(db, admin, (tx) => scalar<{ flats: number; bills: number }>(tx, `select public.parcel_split_flats($1, $2)`, [parcel, JSON.stringify(p)]));
const flats = [
  { unit_no: "01", floor: 0, own_m2: 30, owner_name: "", owner_phone: "" },
  { unit_no: "02", floor: 0, own_m2: 30, owner_name: "Amina Flat", owner_phone: "+252615550200" },
  { unit_no: "03", floor: 1, own_m2: 30, owner_name: "Amina Flat", owner_phone: "+252615550200" },
  { unit_no: "04", floor: 1, own_m2: 30, owner_name: "Bashir Flat", owner_phone: "" },
];

async function registeredHouse(houseNo: string): Promise<string> {
  const out = await asUser(db, surveyor, (tx) => scalar<{ parcel_id: string }>(tx, `select public.field_land_create($1)`, [JSON.stringify(land({ house_no: houseNo }))]));
  await completeLand(db);
  await asUser(db, admin, (tx) => tx.query(`select public.parcel_register($1)`, [out.parcel_id]));
  return out.parcel_id;
}

beforeAll(async () => {
  db = await createDb();
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','Banaadir','Banadir') returning id`);
  hodan = await scalar<string>(db, `insert into public.districts (region_id, code, name_so, name_en) values ($1,'HDN','Hodan','Hodan') returning id`, [region]);
  const section = await scalar<string>(db, `insert into public.sections (district_id, code, name_so, name_en) values ($1,'S1','S','S') returning id`, [hodan]);
  const sector = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'K1','K','K') returning id`, [section]);
  nbhd = await scalar<string>(
    db,
    `insert into public.neighbourhoods (sector_id, code, name_so, name_en, geom)
     values ($1,'012','Taleex','Taleh', extensions.st_multi(extensions.st_setsrid(extensions.st_geomfromgeojson($2), 4326))) returning id`,
    [sector, JSON.stringify(square(45.3, 2.04, 0.004))],
  );
  admin = await bootstrapSuperAdmin(db);
  surveyor = await createStaff(db, admin, "surveyor@gmail.com", ["surveyor"], [hodan]);
  // Ground-floor flats at the Apartment price, flats above at Upper Floors, the empty land at Empty Land (warehouse).
  for (const [code, name, amount] of [["apartment", "Apartment", 0.3], ["upper", "Upper Floors", 0.2], ["warehouse", "Empty Land", 0.1]] as const) {
    await db.query(
      `insert into public.property_grades (code, name_so, name_en, amount) values ($1, $2, $2, $3) on conflict (code) do update set amount = $3, active = true`,
      [code, name, amount],
    );
  }
});

describe("split land into flats from its Edit", () => {
  let parcel: string;
  let pun: string;

  it("refuses wrong flats before changing anything", async () => {
    parcel = await registeredHouse("21");
    pun = await scalar<string>(db, `select pun from public.parcels where id = $1`, [parcel]);
    await expectError(split(parcel, { floors: 1, units: [flats[0]] }), "VALIDATION: units_few");
    await expectError(split(parcel, { units: flats }), "VALIDATION: unit_floors");
    await expectError(split(parcel, { floors: 1, units: flats.map((f) => ({ ...f, own_m2: 80 })) }), "VALIDATION: flats_too_big");
    await expectError(split(parcel, { floors: 1, units: [flats[0], { ...flats[1], owner_name: "Al" }] }), "VALIDATION: owner_name");
    await expectError(split(parcel, { floors: 1, units: [flats[0], { ...flats[1], unit_no: "01" }] }), "VALIDATION: unit_no_twice");
    expect(await scalar<string>(db, `select layout from public.parcels where id = $1`, [parcel])).toBe("house");
  });

  it("a part-paid bill is closed at what was paid; an unpaid one is cancelled", async () => {
    const tax = await scalar<string>(db, `select i.id from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 and f.code = 'property_bill' and i.status <> 'cancelled'`, [parcel]);
    await db.query(`select private.record_payment(jsonb_build_object('parcel_id', $1::text, 'invoice_id', $2::text, 'method', 'cash', 'amount', 5))`, [parcel, tax]);
    const out = await split(parcel, { floors: 1, units: flats });
    expect(out.flats).toBe(4);
    const bills = await db.query<{ code: string; status: string; total: string; paid: string }>(
      `select f.code, i.status, i.total::text, i.paid::text from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 order by i.created_at, f.code`,
      [parcel],
    );
    // The old tax bill (144 m² × 0.3 = 43.20) is now this year's manager's bill: the empty land. Every floor covers the
    // built area (0337), so the footprint is the ground floor's 2 × 30 = 60 m²: 144 − 60 = 84 m² × 0.1 = 8.40, with the
    // 5.00 already paid on it. Its service charge is cancelled. No second bill this year.
    expect(bills.rows.filter((b) => b.code === "property_bill")).toEqual([{ code: "property_bill", status: "partially_paid", total: "8.40", paid: "5.00" }]);
    expect(bills.rows.filter((b) => b.code === "service_charge").every((b) => b.status === "cancelled")).toBe(true);
  });

  it("land with nothing paid: its bills are cancelled and the manager gets a new bill for the empty land", async () => {
    const other = await registeredHouse("23");
    await split(other, { floors: 1, units: flats });
    const bills = await db.query<{ code: string; status: string; total: string }>(
      `select f.code, i.status, i.total::text from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 order by i.created_at, f.code`,
      [other],
    );
    expect(bills.rows.filter((b) => b.status !== "cancelled")).toEqual([{ code: "property_bill", status: "issued", total: "8.40" }]);
    expect(bills.rows.filter((b) => b.status === "cancelled").length).toBeGreaterThan(0);
  });

  it("the owner becomes the manager; each flat is registered land with its own owner and bills", async () => {
    const l = await db.query<{ layout: string; floors: number; units: number; footprint_m2: string; manager_name: string }>(
      `select layout, floors, units, footprint_m2::text, manager_name from public.parcels where id = $1`, [parcel]);
    expect(l.rows[0]).toMatchObject({ layout: "flats", floors: 1, units: 4, footprint_m2: "60.00", manager_name: "Cabdi Xasan Nuur" });
    const roles = await db.query<{ role: string; ended: boolean }>(`select role::text, valid_to is not null ended from public.parcel_owners where parcel_id = $1 order by created_at`, [parcel]);
    expect(roles.rows).toEqual([{ role: "owner", ended: true }, { role: "manager", ended: false }]);

    const rows = await db.query<{ pun: string; status: string; type: string; area: string; owner: string; party: string; tax: string }>(
      `select c.pun, c.status::text, c.property_type type, c.area_m2::text area, pa.full_name owner, pa.id::text party,
              (select i.total::text from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = c.id and f.code = 'property_bill' and i.status <> 'cancelled') tax
         from public.parcels c join public.parcel_owners po on po.parcel_id = c.id and po.valid_to is null join public.parties pa on pa.id = po.party_id
        where c.parent_id = $1 order by c.unit_no`, [parcel]);
    expect(rows.rows.map((r) => [r.pun, r.status, r.type, r.area, r.owner, r.tax])).toEqual([
      [`${pun}-01`, "registered", "apartment", "30.00", "Cabdi Xasan Nuur", "9.00"],
      [`${pun}-02`, "registered", "apartment", "30.00", "Amina Flat", "9.00"],
      [`${pun}-03`, "registered", "upper", "30.00", "Amina Flat", "6.00"],
      [`${pun}-04`, "registered", "upper", "30.00", "Bashir Flat", "6.00"],
    ]);
    // The same name and phone is one person.
    expect(rows.rows[1].party).toBe(rows.rows[2].party);
  });

  it("can't be split twice", async () => {
    await expectError(split(parcel, { floors: 1, units: flats }), "CONFLICT: flats_already");
  });

  it("staff who may not edit land can't split it", async () => {
    const other = await registeredHouse("22");
    const cashier = await createStaff(db, admin, "cashier@gmail.com", ["cashier"], [hodan]);
    await expectError(
      asUser(db, cashier, (tx) => tx.query(`select public.parcel_split_flats($1, $2)`, [other, JSON.stringify({ floors: 1, units: flats })])),
      "PERMISSION_DENIED",
    );
  });
});
