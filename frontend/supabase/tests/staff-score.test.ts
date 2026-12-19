import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, createDb, createStaff, scalar } from "./harness";

// The percentage on Staff activity (0389): days worked 35, amount of work 50, no mistakes 15.
let db: PGlite;
let admin: string;
const who: Record<string, string> = {};
type Score = { score: number | null; level: string; days_worked: number; days_expected: number; jobs: number; mistakes: number; part_days: number; part_work: number; part_quality: number };
const score = async (id: string) =>
  (await asUser(db, admin, (tx) => tx.query<Score>(`select * from public.staff_scores(null, $1)`, [id]))).rows[0]!;
/** `n` saved jobs on each of the last `days` days before today (Fridays left out), two log rows each. */
const work = (id: string, days: number, n: number, skip = 0) =>
  db.query(
    `insert into public.audit_log (actor_id, action, table_name, record_id, request_id, at)
     select $1::uuid, 'update', 'parcels', gen_random_uuid()::text, d.day::date || '-' || j || '-' || $1::text, (d.day + interval '10 hours') at time zone 'Africa/Mogadishu'
       from (select day from generate_series((now() at time zone 'Africa/Mogadishu')::date - 45, (now() at time zone 'Africa/Mogadishu')::date - 1, interval '1 day') g(day)
              where extract(isodow from day) <> 5 order by day desc offset $4 limit $2) d, generate_series(1, $3::int) j, generate_series(1, 2)`,
    [id, days, n, skip],
  );

beforeAll(async () => {
  db = await createDb();
  admin = await bootstrapSuperAdmin(db);
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','B','B') returning id`);
  const hodan = await scalar<string>(db, `insert into public.districts (region_id, code, name_so, name_en) values ($1,'HDN','Hodan','Hodan') returning id`, [region]);
  for (const n of ["full", "half", "idle", "fresh", "script", "tested"]) who[n] = await createStaff(db, admin, `${n}@gmail.com`, ["cashier"], [hodan]);
});

describe("staff percentage", () => {
  it("every day, at the target, no mistakes: 100%", async () => {
    await work(who.full!, 35, 12);
    expect(await score(who.full!)).toMatchObject({ score: 100, level: "very_good", part_days: 100, part_work: 100, part_quality: 100, mistakes: 0 });
  });

  it("half the work on every day is less, and one very busy day can't hide empty ones", async () => {
    await work(who.half!, 35, 5);
    expect(await score(who.half!)).toMatchObject({ score: 75, level: "good", part_days: 100, part_work: 50, part_quality: 100 });
    const busy = await createStaff(db, admin, "busy@gmail.com", ["cashier"], []);
    await work(busy, 1, 200, 20);
    const s = await score(busy);
    expect(s.jobs).toBe(200);
    expect(s.part_days).toBeLessThan(10);
  });

  it("no work shows as no work, and somebody just started as new", async () => {
    expect(await score(who.idle!)).toMatchObject({ score: null, level: "none", days_worked: 0 });
    await work(who.fresh!, 1, 10);
    expect(await score(who.fresh!)).toMatchObject({ score: null, level: "new" });
  });

  it("imports and test logins don't count", async () => {
    await db.query(`insert into public.audit_log (actor_id, action, table_name, record_id, at) select $1, 'insert', 'payments', g::text, now() - interval '2 days' from generate_series(1, 50) g`, [who.script]);
    expect((await score(who.script!)).level).toBe("none");
    await db.query(`insert into public.audit_log (actor_id, action, table_name, record_id, request_id, at) values
      ($2, 'test_login.start', 'profiles', $1::text, 'a', now() - interval '50 hours'), ($1::uuid, 'update', 'parcels', 'x', 'b', now() - interval '49.9 hours'), ($2, 'test_login.stop', 'profiles', $1::text, 'c', now() - interval '49.8 hours')`, [who.tested, admin]);
    expect((await score(who.tested!)).jobs).toBe(0);
    await db.query(`insert into public.audit_log (actor_id, action, table_name, record_id, request_id, at) values ($1, 'update', 'parcels', 'y', 'd', now() - interval '49.5 hours')`, [who.tested]);
    expect((await score(who.tested!)).jobs).toBe(1);
  });

  it("mistakes lower it", async () => {
    const pay = await scalar<string>(db, `insert into public.payments (receipt_no, method, currency, amount, amount_base, status, created_by) values ('R-1', 'cash', 'USD', 5, 5, 'reversed', $1) returning id`, [who.half]);
    await db.query(`insert into public.payment_reversals (payment_id, reason, status, decided_at) values ($1, 'taken twice', 'approved', now() - interval '1 day')`, [pay]);
    const s = await score(who.half!);
    expect(s.mistakes).toBe(1);
    expect(s.part_quality).toBeLessThan(100);
  });

  it("only those who may see staff activity", async () => {
    await expect(asUser(db, who.full!, (tx) => tx.query(`select * from public.staff_scores()`))).rejects.toThrow(/PERMISSION_DENIED/);
  });
});
