import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, completeLand, createDb, createStaff, scalar, square } from "./harness";

// A paid land whose type, size or upper floors change gets a new top-up invoice (0332): the year's bill now, less what
// was already paid on the old invoice, so its amount due is the balance the owner still has to pay.
let db: PGlite;
let admin: string;
let surveyor: string;
let hodan: string;
let nbhd: string;

const land = (extra: Record<string, unknown> = {}) => ({
  district_id: hodan, neighbourhood_id: nbhd, pin_lon: 45.3, pin_lat: 2.04, plot_width_m: 10, plot_length_m: 10,
  property_type: "villa", land_use: "residential", owner_name: "Cabdi Xasan Nuur", owner_phone: "+252615550177", ...extra,
});
type Bill = { id: string; number: string; status: string; total: string; paid: string; topup_of: string | null; lines: string };
const taxBills = (parcel: string) =>
  db.query<Bill>(
    `select i.id, i.number, i.status::text, i.total::text, i.paid::text, i.topup_of,
            (select string_agg(l.description || ' = ' || l.amount, ' | ' order by l.created_at, l.amount desc) from public.invoice_lines l where l.invoice_id = i.id) lines
       from public.invoices i join public.fee_types f on f.id = i.fee_type_id
      where i.parcel_id = $1 and f.code in ('property_bill', 'property_tax') and i.status <> 'cancelled'
      order by i.created_at, i.number`, [parcel]).then((r) => r.rows);
const pay = (parcel: string, invoice: string, amount: number) =>
  db.query(`select private.record_payment(jsonb_build_object('parcel_id', $1::text, 'invoice_id', $2::text, 'method', 'cash', 'amount', $3::numeric))`, [parcel, invoice, amount]);
const edit = (parcel: string, p: Record<string, unknown>) =>
  asUser(db, admin, (tx) => tx.query(`select public.parcel_update_details($1, $2)`, [parcel, JSON.stringify(p)]));

async function paidRegisteredVilla(houseNo: string, extra: Record<string, unknown> = {}): Promise<{ parcel: string; first: Bill }> {
  const out = await asUser(db, surveyor, (tx) => scalar<{ parcel_id: string }>(tx, `select public.field_land_create($1)`, [JSON.stringify(land({ house_no: houseNo, ...extra }))]));
  await completeLand(db);
  await asUser(db, admin, (tx) => tx.query(`select public.parcel_register($1)`, [out.parcel_id]));
  const [first] = await taxBills(out.parcel_id);
  await pay(out.parcel_id, first!.id, Number(first!.total));
  return { parcel: out.parcel_id, first: first! };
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
  for (const [code, name, amount] of [["villa", "Villa", 0.3], ["storey", "Storey building", 0.4], ["upper", "Upper Floors", 0.2]] as const) {
    await db.query(
      `insert into public.property_grades (code, name_so, name_en, amount) values ($1, $2, $2, $3) on conflict (code) do update set amount = $3, active = true`,
      [code, name, amount],
    );
  }
});

describe("top-up invoice for paid land (0332)", () => {
  it("Villa paid, then a Storey building with 4 upper floors: a new invoice for the rest", async () => {
    const { parcel, first } = await paidRegisteredVilla("41");
    expect(first.total).toBe("30.00"); // 100 m² × 0.30
    await edit(parcel, { property_type: "storey" });
    await asUser(db, admin, (tx) => tx.query(`select public.parcel_set_upper_storeys($1, 4)`, [parcel]));

    const bills = await taxBills(parcel);
    expect(bills).toHaveLength(2);
    // The paid Villa bill stays as it was.
    expect(bills[0]).toMatchObject({ number: first.number, status: "paid", total: "30.00", paid: "30.00" });
    // The top-up: 100 × 0.40 + 4 × 100 × 0.20 = 120.00 now, less the 30.00 paid = 90.00 to pay.
    const topup = bills[1]!;
    expect(topup).toMatchObject({ status: "issued", total: "90.00", paid: "0.00", topup_of: first.id });
    expect(topup.lines).toContain(`Already paid for ${new Date().getFullYear()} on ${first.number} (30.00 USD) = -30.00`);
    expect(topup.lines).toContain("Upper storeys changed from 0 to 4");
  });

  it("Empty Land paid, then a Villa in the same month: the same size at the new price, less what was paid", async () => {
    await db.query(`insert into public.property_grades (code, name_so, name_en, amount) values ('warehouse', 'Dhul Banaan', 'Empty Land', 0.1) on conflict (code) do update set amount = 0.1, active = true`);
    const { parcel, first } = await paidRegisteredVilla("61", { property_type: "warehouse", plot_width_m: 12, plot_length_m: 12 });
    expect(first.total).toBe("14.40"); // 144 m² × 0.10
    await edit(parcel, { property_type: "villa" });
    const bills = await taxBills(parcel);
    expect(bills.map((b) => [b.status, b.total])).toEqual([["paid", "14.40"], ["issued", "28.80"]]); // 144 × 0.30 = 43.20, less 14.40
    await pay(parcel, bills[1]!.id, 28.8);
    expect((await taxBills(parcel)).map((b) => b.status)).toEqual(["paid", "paid"]);
  });

  it("paid in full; then more upper floors: a second top-up for the rest only", async () => {
    const { parcel } = await paidRegisteredVilla("42");
    await edit(parcel, { property_type: "storey" });
    let bills = await taxBills(parcel);
    expect(bills.map((b) => b.total)).toEqual(["30.00", "10.00"]); // 40.00 now, 30.00 paid
    await pay(parcel, bills[1]!.id, 10);
    await asUser(db, admin, (tx) => tx.query(`select public.parcel_set_upper_storeys($1, 1)`, [parcel]));
    bills = await taxBills(parcel);
    expect(bills.map((b) => [b.status, b.total])).toEqual([["paid", "30.00"], ["paid", "10.00"], ["issued", "20.00"]]);
    expect(bills[2]!.lines).toContain(`on ${bills[0]!.number} (30.00 USD), ${bills[1]!.number} (10.00 USD) = -40.00`);
  });

  it("an open top-up follows the next change, never doubling the year's bill", async () => {
    const { parcel } = await paidRegisteredVilla("43");
    await edit(parcel, { property_type: "storey" });
    await edit(parcel, { plot_width_m: 20, plot_length_m: 10 }); // 200 m² × 0.40 = 80.00 now
    const bills = await taxBills(parcel);
    expect(bills.map((b) => [b.status, b.total])).toEqual([["paid", "30.00"], ["issued", "50.00"]]);
  });

  it("a top-up brings no service charge and no registration fees (0333)", async () => {
    const { parcel } = await paidRegisteredVilla("46");
    const others = () =>
      scalar<number>(db, `select count(*)::int from public.invoices i join public.fee_types f on f.id = i.fee_type_id
                           where i.parcel_id = $1 and f.code not in ('property_bill', 'property_tax') and i.status <> 'cancelled'`, [parcel]);
    const before = await others();
    // A registration fee set up after this land was registered (like land from the old system): a first bill would
    // charge it; a top-up must not.
    await asUser(db, admin, (tx) =>
      tx.query(`select public.valuation_save_fee_type(null, $1)`, [
        JSON.stringify({ code: "garbage", name_so: "garbage", name_en: "garbage", interval: "one_off", amount: 0.05, active: true, charge_on: ["registration"], factors: ["area"] }),
      ]),
    );
    await edit(parcel, { property_type: "storey" });
    expect((await taxBills(parcel)).map((b) => b.total)).toEqual(["30.00", "10.00"]);
    expect(await others()).toBe(before);
  });

  it("bill lines write sizes plainly, not rounded (0334)", async () => {
    const out = await asUser(db, surveyor, (tx) =>
      scalar<{ parcel_id: string }>(tx, `select public.field_land_create($1)`, [JSON.stringify(land({ house_no: "47", plot_width_m: 11.5, plot_length_m: 14.5 }))]));
    const [bill] = await taxBills(out.parcel_id);
    expect(bill!.lines).toContain("Villa: 11.5 m × 14.5 m = 166.75 m² × 0.30 USD per m²");
    expect(await scalar<string>(db, `select private.num_text(12.5000000000000000)`)).toBe("12.5");
    expect(await scalar<string>(db, `select private.num_text(12.00)`)).toBe("12");
  });

  it("the land's history keeps what an Edit changed, before → after (0335)", async () => {
    const { parcel } = await paidRegisteredVilla("48");
    await edit(parcel, { property_type: "storey", plot_width_m: 10.5, plot_length_m: 10 });
    const changes = await scalar<Record<string, unknown>>(
      db, `select data -> 'changes' from public.parcel_history where parcel_id = $1 and action = 'details_updated' order by id desc limit 1`, [parcel]);
    expect(changes).toEqual({ type: { from: "villa", to: "storey" }, size: { from: "10 × 10", to: "10.5 × 10" } });
    await edit(parcel, { house_no: "48A" });
    expect(await scalar<Record<string, unknown>>(
      db, `select data -> 'changes' from public.parcel_history where parcel_id = $1 and action = 'details_updated' order by id desc limit 1`, [parcel])).toEqual({});
  });

  it("no change: no new bill and no credit", async () => {
    const { parcel } = await paidRegisteredVilla("44");
    await edit(parcel, { house_no: "44A" });
    expect((await taxBills(parcel)).map((b) => [b.status, b.total])).toEqual([["paid", "30.00"]]);
  });

  it("Storey building with 2 upper floors paid, then a Villa: the bill comes down and the rest is credit (0336)", async () => {
    // 100 m² × 0.40 + 2 × 100 × 0.20 = 80.00, paid.
    const { parcel, first } = await paidRegisteredVilla("49", { property_type: "storey", upper_storeys: 2 });
    expect(first.total).toBe("80.00");
    const unallocated = () => scalar<string>(db, `select coalesce(sum(unallocated), 0)::text from public.payments where parcel_id = $1`, [parcel]);
    await edit(parcel, { property_type: "villa" }); // 30 + 40 = 70 → 10.00 credit
    await asUser(db, admin, (tx) => tx.query(`select public.parcel_set_upper_storeys($1, 0)`, [parcel])); // 30 → 40.00 more
    const bills = await taxBills(parcel);
    expect(bills.map((b) => [b.status, b.total, b.paid])).toEqual([["paid", "30.00", "30.00"]]);
    expect(bills[0]!.lines).toContain("USD paid over is kept as credit for the next bill = -40.00");
    expect(await unallocated()).toBe("50.00");
    expect(await scalar<number>(db, `select count(*)::int from public.parcel_history where parcel_id = $1 and action = 'credited'`, [parcel])).toBe(2);
    // On the books: 50.00 moved from what the owner owes (1200) to money held for them (2100).
    const held = () =>
      scalar<string>(db,
        `select (coalesce(sum(l.credit), 0) - coalesce(sum(l.debit), 0))::text from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
          where l.account = '2100' and (e.source_id = $1 or e.source_id in (select id from public.payments where parcel_id = $2))`, [first.id, parcel]);
    expect(await held()).toBe("50.00");

    // The next year's bill takes the credit by itself.
    const next = await scalar<string>(db,
      `insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total)
       select 'INV-2099-TEST', parcel_id, district_id, fee_type_id, '2099', current_date, current_date + 30, 30
         from public.invoices where id = $1 returning id`, [first.id]);
    const nextBill = await db.query<{ status: string; paid: string }>(`select status::text, paid::text from public.invoices where id = $1`, [next]);
    expect(nextBill.rows[0]).toEqual({ status: "paid", paid: "30.00" });
    expect(await unallocated()).toBe("20.00");
    expect(await held()).toBe("20.00");
    expect(await scalar<number>(db, `select count(*)::int from public.parcel_history where parcel_id = $1 and action = 'credit_applied'`, [parcel])).toBe(1);
  });

  it("Villa paid, then Empty Land: the credit pays the next two yearly bills, and the third is owed", async () => {
    const { parcel, first } = await paidRegisteredVilla("62", { plot_width_m: 12, plot_length_m: 12 });
    expect(first.total).toBe("43.20"); // 144 m² × 0.30
    const credit = () => scalar<string>(db, `select coalesce(sum(unallocated), 0)::text from public.payments where parcel_id = $1`, [parcel]);
    await edit(parcel, { property_type: "warehouse" }); // 144 × 0.10 = 14.40
    expect(await credit()).toBe("28.80");
    const year = new Date().getUTCFullYear();
    const yearly = async (y: number) => {
      const run = await scalar<string>(
        db,
        `insert into public.billing_runs (number, year, period, fee_type_id, district_ids, parcel_ids, due_date, automatic, status)
         select 'BR-T-' || $1::int, $1::int, $1::int::text, f.id, array[$2::uuid], array[$3::uuid], current_date + 60, true, 'approved' from public.fee_types f where f.code = 'property_tax' returning id`,
        [y, hodan, parcel],
      );
      await db.query(`select private.billing_run_issue($1)`, [run]);
      const b = (await db.query<{ status: string; total: string; paid: string }>(`select status::text, total::text, paid::text from public.invoices where run_id = $1`, [run])).rows[0]!;
      return [b.status, b.total, b.paid, await credit()];
    };
    expect(await yearly(year + 1)).toEqual(["paid", "14.40", "14.40", "14.40"]);
    expect(await yearly(year + 2)).toEqual(["paid", "14.40", "14.40", "0.00"]);
    expect(await yearly(year + 3)).toEqual(["issued", "14.40", "0.00", "0.00"]);
  });

  it("credit pays the land's open bills by itself, oldest first, and moves on the books (0388)", async () => {
    const { parcel, first } = await paidRegisteredVilla("63", { plot_width_m: 12, plot_length_m: 12 });
    const old = (n: number, total: number) =>
      scalar<string>(db, `insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total)
        select 'INV-OLD-' || $2::int, parcel_id, district_id, fee_type_id, $2::int::text, make_date($2::int, 1, 1), make_date($2::int, 3, 1), $3 from public.invoices where id = $1 returning id`, [first.id, n, total]);
    const b21 = await old(2021, 43.2);
    const b20 = await old(2020, 43.2);
    const state = async (id: string) => (await db.query<{ status: string; paid: string }>(`select status::text, paid::text from public.invoices where id = $1`, [id])).rows[0];
    const credit = () => scalar<string>(db, `select coalesce(sum(unallocated), 0)::text from public.payments where parcel_id = $1`, [parcel]);
    // 43.20 → 14.40 a year: the 28.80 credit pays both older bills at once.
    await edit(parcel, { property_type: "warehouse" });
    expect([await state(b20), await state(b21), await credit()]).toEqual([{ status: "paid", paid: "14.40" }, { status: "paid", paid: "14.40" }, "0.00"]);
    // Credit left beside an open bill (as from the old system): the nightly run uses it, oldest bill first, once.
    const b19 = await old(2019, 10);
    const b18 = await old(2018, 10);
    await db.query(`update public.payments set unallocated = 12 where id = (select id from public.payments where parcel_id = $1 order by id limit 1)`, [parcel]);
    expect(await scalar(db, `select private.credits_use_daily()`)).toMatchObject({ lands: 1, used: 12, failed: 0 });
    expect([await state(b18), await state(b19), await credit()]).toEqual([{ status: "paid", paid: "10.00" }, { status: "partially_paid", paid: "2.00" }, "0.00"]);
    expect(await scalar(db, `select private.credits_use_daily()`)).toEqual({ lands: 0, used: 0, failed: 0 });
  });

  it("a top-up is let through the one-bill-a-year guard; a plain second bill is still refused", async () => {
    const { parcel, first } = await paidRegisteredVilla("45");
    await expect(
      db.query(`insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total)
                select 'INV-COPY', parcel_id, district_id, fee_type_id, period, issue_date, due_date, total from public.invoices where id = $1`, [first.id]),
    ).rejects.toThrow(/duplicate_bill/);
    await edit(parcel, { property_type: "storey" });
    expect((await taxBills(parcel)).map((b) => b.total)).toEqual(["30.00", "10.00"]);
  });
});
