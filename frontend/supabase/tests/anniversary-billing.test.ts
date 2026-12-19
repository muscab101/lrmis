import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, createDb, createStaff, scalar, square } from "./harness";

let db: PGlite;
let parcel: string;
let oldCert: string;
let hodan: string;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const yearsAgo = (n: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return iso(d);
};

beforeAll(async () => {
  db = await createDb();
  const admin = await bootstrapSuperAdmin(db);
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','Banaadir','Banadir') returning id`);
  hodan = await scalar<string>(db, `insert into public.districts (region_id, code, name_so, name_en) values ($1,'HDN','Hodan','Hodan') returning id`, [region]);
  const section = await scalar<string>(db, `insert into public.sections (district_id, code, name_so, name_en) values ($1,'S1','S','S') returning id`, [hodan]);
  const sector = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'K1','K','K') returning id`, [section]);
  const nbhd = await scalar<string>(
    db,
    `insert into public.neighbourhoods (sector_id, code, name_so, name_en, geom)
     values ($1,'012','Taleex','Taleh', extensions.st_multi(extensions.st_setsrid(extensions.st_geomfromgeojson($2), 4326))) returning id`,
    [sector, JSON.stringify(square(45.3, 2.04, 0.004))],
  );
  await createStaff(db, admin, "registrar@gmail.com", ["registrar"], [hodan]);
  await db.query(`insert into public.property_grades (code, name_so, name_en, amount) values ('anniv','Darajo','Grade', 0.5) on conflict (code) do update set amount = excluded.amount`);
  // Ali's house: registered, paid, and given a certificate exactly one year ago today.
  parcel = await scalar<string>(
    db,
    `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, land_use, area_m2, plot_width_m, plot_length_m, property_type, geom, status, registered_at)
     values ('BN-HDN-012-000101', 'HDN0000101', $1, $2, 'residential', 100, 10, 10, 'anniv', extensions.st_setsrid(extensions.st_geomfromgeojson($3), 4326), 'registered', $4::date) returning id`,
    [hodan, nbhd, JSON.stringify(square(45.3, 2.04, 0.0001)), yearsAgo(1)],
  );
  const party = await scalar<string>(db, `insert into public.parties (full_name, phone, district_id) values ('Ali Xasan', '+252611110001', $1) returning id`, [hodan]);
  await db.query(`insert into public.parcel_owners (parcel_id, party_id, role, share_pct) values ($1, $2, 'owner', 100)`, [parcel, party]);
  await db.query(`update public.parcels set tax_anniversary = $2::date where id = $1`, [parcel, yearsAgo(1)]);
  oldCert = await scalar<string>(
    db,
    `insert into public.issued_documents (type, serial, verify_code, parcel_id, district_id, snapshot, issued_at, expires_at)
     values ('certificate', 'CERT-OLD-1', 'OLDCODE00001', $1, $2, '{}', $3::date, private.next_anniversary($3::date) - interval '1 year') returning id`,
    [parcel, hodan, yearsAgo(1)],
  );
  await db.query(`update public.settings set value = to_jsonb($1::text) where key = 'billing.anniversary_from'`, [yearsAgo(1)]);
});

describe("yearly billing on 1 January", () => {
  it("the yearly day is 1 January for every property, first the year after it was registered (0387)", async () => {
    const y = new Date().getUTCFullYear();
    const last = (d: string) => scalar<string | null>(db, `select private.last_anniversary($1::date)::text`, [d]);
    expect(await scalar<string>(db, `select private.next_anniversary($1::date)::text`, [yearsAgo(1)])).toBe(`${y + 1}-01-01`);
    expect(await scalar<string>(db, `select private.next_anniversary(current_date)::text`)).toBe(`${y + 1}-01-01`);
    expect(await last(yearsAgo(1))).toBe(`${y}-01-01`);
    expect(await last(`${y - 1}-12-31`)).toBe(`${y}-01-01`);
    expect(await last(`${y}-01-01`)).toBeNull();
  });

  it("on the anniversary: the old certificate expires and the year's tax bill is made (once)", async () => {
    const out = await scalar<{ expired: number; runs: number; bills: number }>(db, `select private.billing_anniversary_daily()`);
    expect(out.bills).toBe(1);
    expect(await scalar<string>(db, `select status::text from public.issued_documents where id = $1`, [oldCert])).toBe("expired");
    const bill = await scalar<{ total: string; period: string; status: string }>(
      db,
      `select row_to_json(i) from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 and f.code = 'property_tax'`,
      [parcel],
    );
    expect(Number(bill.total)).toBe(50);
    expect(bill.period).toBe(String(new Date().getUTCFullYear()));
    expect(await scalar<boolean>(db, `select automatic from public.billing_runs where $1 = any (parcel_ids)`, [parcel])).toBe(true);
    // Running again the same day makes nothing new.
    expect((await scalar<{ bills: number }>(db, `select private.billing_anniversary_daily()`)).bills).toBe(0);
  });

  it("paying the new bill gives a new certificate by itself, valid until the next anniversary", async () => {
    const inv = await scalar<string>(db, `select i.id from public.invoices i join public.fee_types f on f.id = i.fee_type_id where i.parcel_id = $1 and f.code = 'property_tax'`, [parcel]);
    await db.query(`select private.invoice_apply_payment($1, 50)`, [inv]);
    const cert = await scalar<{ expires_at: string } | null>(
      db,
      `select row_to_json(d) from public.issued_documents d where d.parcel_id = $1 and d.type = 'certificate' and d.status = 'valid'`,
      [parcel],
    );
    expect(cert).not.toBeNull();
    expect(cert!.expires_at.slice(0, 10)).toBe(await scalar<string>(db, `select private.next_anniversary($1::date)::text`, [yearsAgo(1)]));
  });
});

describe("missed yearly bills", () => {
  it("land the automatic billing missed is listed, and a run made for it bills it", async () => {
    const admin = await scalar<string>(db, `select user_id::text from public.profiles where email = 'boss@gmail.com'`);
    const nbhd = await scalar<string>(db, `select id from public.neighbourhoods where code = '012'`);
    const missed = await scalar<string>(
      db,
      `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, land_use, area_m2, plot_width_m, plot_length_m, property_type, geom, status, registered_at, tax_anniversary)
       values ('BN-HDN-012-000102', 'HDN0000102', $1, $2, 'residential', 100, 10, 10, 'anniv', extensions.st_setsrid(extensions.st_geomfromgeojson($3), 4326), 'registered', $4::date, $4::date) returning id`,
      [hodan, nbhd, JSON.stringify(square(45.31, 2.04, 0.0001)), yearsAgo(2)],
    );
    const list = await asUser(db, admin, (tx) => scalar<{ parcel_id: string; before_automatic: boolean; year: number }[]>(tx, `select public.billing_missed()`));
    // Its anniversary came today, but the daily job has not billed it (as if it had missed the day).
    expect(list.find((x) => x.parcel_id === missed)?.year).toBe(new Date().getUTCFullYear());
    // The parcel billed today by the automatic job is not missed.
    expect(list.some((x) => x.parcel_id === parcel)).toBe(false);
    const runs = await asUser(db, admin, (tx) => scalar<{ id: string; bills: number }[]>(tx, `select public.billing_missed_create($1::uuid[])`, [[missed]]));
    expect(runs).toHaveLength(1);
    expect(runs[0]!.bills).toBe(1);
    expect(await scalar<string>(db, `select status::text from public.billing_runs where id = $1`, [runs[0]!.id])).toBe("draft");
    await expect(asUser(db, admin, (tx) => tx.query(`select public.billing_missed_create($1::uuid[])`, [[parcel]]))).rejects.toThrow(/^NOT_FOUND/);
  });
});

describe("anniversary from registration (0308)", () => {
  it("land registered without a certificate still gets an anniversary, so its yearly bill comes", async () => {
    const nb = await scalar<string>(db, `select neighbourhood_id::text from public.parcels where id = $1`, [parcel]);
    const land = await scalar<string>(
      db,
      `insert into public.parcels (district_id, neighbourhood_id, land_use, area_m2, plot_width_m, plot_length_m, property_type, geom, status)
       values ($1, $2, 'residential', 50, 5, 10, 'anniv', extensions.st_setsrid(extensions.st_geomfromgeojson($3), 4326), 'verified') returning id`,
      [hodan, nb, JSON.stringify(square(45.301, 2.041, 0.0001))],
    );
    expect(await scalar<string | null>(db, `select tax_anniversary::text from public.parcels where id = $1`, [land])).toBeNull();
    await db.query(`update public.parcels set status = 'registered', registered_at = $2::date, pun = 'BN-HDN-012-000202', account_no = 'HDN0000202' where id = $1`, [land, yearsAgo(2)]);
    expect(await scalar<string>(db, `select tax_anniversary::text from public.parcels where id = $1`, [land])).toBe(yearsAgo(2));
  });

  it("an anniversary already set is kept", async () => {
    await db.query(`update public.parcels set status = 'disputed' where id = $1`, [parcel]);
    expect(await scalar<string>(db, `select tax_anniversary::text from public.parcels where id = $1`, [parcel])).toBe(yearsAgo(1));
    await db.query(`update public.parcels set status = 'registered' where id = $1`, [parcel]);
  });
});

describe("land with no house type (0381)", () => {
  const year = new Date().getUTCFullYear();
  let nb: string;
  let n = 300;
  const land = async (type: string | null, bills: { period: number; tax: number; penalty?: number; status?: string; fee?: string }[]) => {
    n++;
    const id = await scalar<string>(
      db,
      `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, land_use, area_m2, plot_width_m, plot_length_m, property_type, geom, status, registered_at, tax_anniversary)
       values ($1, $2, $3, $4, 'residential', 100, 10, 10, $5, extensions.st_setsrid(extensions.st_geomfromgeojson($6), 4326), 'registered', $7::date, $7::date) returning id`,
      [`BN-HDN-012-000${n}`, `HDN0000${n}`, hodan, nb, type, JSON.stringify(square(45.3 + n * 0.001, 2.04, 0.0001)), yearsAgo(3)],
    );
    for (const b of bills) {
      const inv = await scalar<string>(
        db,
        `insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total, status)
         select $1, $2, $3, f.id, $4::text, make_date($4::text::int, 1, 5), make_date($4::text::int, 3, 5), $5, $6::public.invoice_status from public.fee_types f where f.code = $7 returning id`,
        [`T-${n}-${b.period}-${b.fee ?? "t"}`, id, hodan, String(b.period), b.tax + (b.penalty ?? 0), b.status ?? "issued", b.fee ?? "property_tax"],
      );
      await db.query(`insert into public.invoice_lines (invoice_id, kind, description, amount) values ($1, 'tax', 'Land tax', $2)`, [inv, b.tax]);
      if (b.penalty) await db.query(`insert into public.invoice_lines (invoice_id, kind, description, amount) values ($1, 'penalty', 'Late', $2)`, [inv, b.penalty]);
    }
    return id;
  };
  const bill = (id: string) =>
    scalar<{ total: string; line: string } | null>(
      db,
      `select row_to_json(x) from (select i.total, (select string_agg(l.description, ';') from public.invoice_lines l where l.invoice_id = i.id) as line
         from public.invoices i where i.parcel_id = $1 and i.period = $2 and i.run_id is not null) x`,
      [id, String(year)],
    ).catch(() => null);

  it("gets last year's tax (without the late penalty), a typed land its own price, and unknown land is skipped", async () => {
    nb = await scalar<string>(db, `select neighbourhood_id::text from public.parcels where id = $1`, [parcel]);
    const same = await land(null, [{ period: year - 2, tax: 99 }, { period: year - 1, tax: 42.25, penalty: 2.11 }]);
    const first = await land(null, [{ period: year - 1, tax: 30, fee: "property_bill" }]);
    const typed = await land("anniv", [{ period: year - 1, tax: 42.25 }]);
    const never = await land(null, []);
    const cancelled = await land(null, [{ period: year - 1, tax: 10, status: "cancelled" }]);
    const old = await land(null, [{ period: year - 2, tax: 10 }]);
    await db.query(`select private.billing_anniversary_daily()`);
    expect(await bill(same)).toEqual({ total: 42.25, line: `Tax bill ${year} (same as ${year - 1})` });
    expect(Number((await bill(first))?.total)).toBe(30);
    expect(Number((await bill(typed))?.total)).toBe(50);
    expect((await bill(typed))?.line).toContain("100.0 m² × 0.5");
    for (const id of [never, cancelled, old]) expect(await bill(id)).toBeNull();
    // Land that can't be priced doesn't use up the places, and each call makes only so many (0387).
    const more = [await land("anniv", []), await land("anniv", []), await land(null, [{ period: year - 1, tax: 7 }])];
    const some = async () => (await scalar<{ bills: number }>(db, `select private.billing_anniversary_daily(2)`)).bills;
    expect([await some(), await some(), await some()]).toEqual([2, 1, 0]);
    for (const id of more) expect(await bill(id)).not.toBeNull();
    // Once only.
    expect((await scalar<{ bills: number }>(db, `select private.billing_anniversary_daily()`)).bills).toBe(0);
  });
});

describe("a certificate from before the 1 January rule (0387)", () => {
  it("gives way to the new one when the year's bill is paid, and one that runs far enough is kept", async () => {
    const y = new Date().getUTCFullYear();
    const cert = () => db.query<{ id: string; ends: string }>(`select id, expires_at::date::text as ends from public.issued_documents where parcel_id = $1 and type = 'certificate' and status = 'valid'`, [parcel]);
    const before = (await cert()).rows[0]!;
    expect(before.ends).toBe(`${y + 1}-01-01`);
    expect(await scalar<string | null>(db, `select private.try_auto_certificate($1)`, [parcel])).toBeNull();
    await db.query(`update public.issued_documents set expires_at = make_date($2::int, 12, 31) where id = $1`, [before.id, y]);
    const fresh = await scalar<string | null>(db, `select private.try_auto_certificate($1)`, [parcel]);
    const now = (await cert()).rows;
    // On 31 December itself the old one has ended anyway; either way exactly one valid certificate is left, the new one.
    expect(now.map((c) => [c.id, c.ends])).toEqual([[fresh, `${y + 1}-01-01`]]);
    expect(await scalar<string>(db, `select status::text from public.issued_documents where id = $1`, [before.id])).toBe("expired");
  });
});
