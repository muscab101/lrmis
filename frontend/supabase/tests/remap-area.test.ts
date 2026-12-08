import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, bootstrapSuperAdmin, createDb, createStaff, scalar, square } from "./harness";

// Remapping by area (0339): a whole district, section or sector to one surveyor; the list of land with no real map.
let db: PGlite;
let admin: string;
let surveyor: string;
let clerk: string;
let district: string;
let section: string;
let sectorA: string;
let sectorB: string;
let nbhdA: string;
let nbhdB: string;

let n = 0;
const add = (nbhd: string, guessed: boolean) =>
  scalar<string>(
    db,
    `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, status, registered_at, area_m2, geom, geom_provisional, location_guessed)
     values ($1, $1, $2, $3, 'registered', now(), 56, extensions.st_setsrid(extensions.st_geomfromgeojson($4), 4326), $5, $5) returning id`,
    [String(392000 + ++n), district, nbhd, JSON.stringify(square(45.3 + n * 0.001, 2.04, 0.00004)), guessed],
  );
const summary = (level: string, id: string) =>
  asUser(db, admin, (tx) => tx.query<{ total: number; guessed: number; assigned: number }>(`select total::int, guessed::int, assigned::int from public.area_remap_summary($1, $2)`, [level, id])).then((r) => r.rows[0]);
const list = (user: string, level: string | null, id: string | null, state = "all") =>
  asUser(db, user, (tx) => tx.query<{ id: string; total: number; waiting: number; assigned: number; surveyor_id: string | null }>(
    `select id, total::int, waiting::int, assigned::int, surveyor_id from public.unmapped_land_list($1, $2, $3)`, [level, id, state])).then((r) => r.rows);

beforeAll(async () => {
  db = await createDb();
  admin = await bootstrapSuperAdmin(db);
  const region = await scalar<string>(db, `insert into public.regions (code, name_so, name_en) values ('BN','Banaadir','Banadir') returning id`);
  district = await scalar<string>(db, `insert into public.districts (region_id, code, name_so, name_en) values ($1,'39','XW','XW') returning id`, [region]);
  section = await scalar<string>(db, `insert into public.sections (district_id, code, name_so, name_en) values ($1,'01','S','S') returning id`, [district]);
  sectorA = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'01','A','A') returning id`, [section]);
  sectorB = await scalar<string>(db, `insert into public.sectors (section_id, code, name_so, name_en) values ($1,'02','B','B') returning id`, [section]);
  nbhdA = await scalar<string>(db, `insert into public.neighbourhoods (sector_id, code, name_so, name_en) values ($1,'XWA01','XWA01','XWA01') returning id`, [sectorA]);
  nbhdB = await scalar<string>(db, `insert into public.neighbourhoods (sector_id, code, name_so, name_en) values ($1,'XWB01','XWB01','XWB01') returning id`, [sectorB]);
  surveyor = await createStaff(db, admin, "surveyor.area@dhulka.test", ["surveyor"], [district]);
  clerk = await createStaff(db, admin, "clerk.area@dhulka.test", ["front_desk_clerk"], [district]);
  await add(nbhdA, true);
  await add(nbhdA, true);
  await add(nbhdA, false);
  await add(nbhdB, true);
  await add(nbhdB, false);
});

describe("Remapping by area (0339)", () => {
  it("counts a sector, a section and a whole district", async () => {
    expect(await summary("sector", sectorA)).toEqual({ total: 3, guessed: 2, assigned: 0 });
    expect(await summary("section", section)).toEqual({ total: 5, guessed: 3, assigned: 0 });
    expect(await summary("district", district)).toEqual({ total: 5, guessed: 3, assigned: 0 });
  });

  it("lists every land with no real map, in an area or everywhere the caller works", async () => {
    expect((await list(admin, null, null)).length).toBe(3);
    expect((await list(admin, "sector", sectorB)).length).toBe(1);
    expect((await list(clerk, "district", district)).length).toBe(3);
  });

  it("gives only the guessed land of a whole section to one surveyor", async () => {
    await expect(asUser(db, clerk, (tx) => tx.query(`select public.area_remap_assign('section', $1, $2, null, true)`, [section, surveyor]))).rejects.toThrow(/PERMISSION_DENIED/);
    const count = await asUser(db, admin, (tx) => scalar<number>(tx, `select public.area_remap_assign('section', $1, $2, 'Old file', true)`, [section, surveyor]));
    expect(count).toBe(3);
    expect(await summary("district", district)).toEqual({ total: 2, guessed: 0, assigned: 3 });
    const told = await scalar<number>(db, `select count(*)::int from public.notifications where user_id = $1 and kind = 'parcel.remap'`, [surveyor]);
    expect(told).toBe(1);
    const rows = await list(admin, null, null, "assigned");
    expect(rows.length).toBe(3);
    expect(rows.every((r) => r.surveyor_id === surveyor)).toBe(true);
    expect((await list(admin, null, null, "waiting")).length).toBe(0);
    // Nothing left by guess: a second time has nothing to give.
    await expect(asUser(db, admin, (tx) => tx.query(`select public.area_remap_assign('district', $1, $2, null, true)`, [district, surveyor]))).rejects.toThrow(/nothing_to_remap/);
  });

  it("the rest of a whole district at once", async () => {
    const count = await asUser(db, admin, (tx) => scalar<number>(tx, `select public.area_remap_assign('district', $1, $2, null, false)`, [district, surveyor]));
    expect(count).toBe(2);
  });
});

describe("Only land with no location at all counts as no map (0340, 0341)", () => {
  it("land with a point on the map is not listed (pin from the field, or old land placed near its sector)", async () => {
    const pinned = await add(nbhdA, true);
    await db.query(`update public.parcels set location_guessed = false where id = $1`, [pinned]);
    const old = await scalar<string>(
      db,
      `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, status, registered_at, area_m2, geom, geom_provisional, legacy_ref)
       values ('399001', '399001', $1, $2, 'registered', now(), 56, extensions.st_setsrid(extensions.st_geomfromgeojson($3), 4326), true, 'old-399001') returning id`,
      [district, nbhdB, JSON.stringify(square(45.4, 2.04, 0.00004))],
    );
    const excel = await add(nbhdB, true);
    const ids = (await list(admin, null, null)).map((r) => r.id);
    expect(ids).toContain(excel);
    expect(ids).not.toContain(pinned);
    expect(ids).not.toContain(old);
    // A real outline ends it.
    await db.query(`update public.parcels set geom_provisional = false where id = $1`, [excel]);
    expect(await scalar<boolean>(db, `select location_guessed from public.parcels where id = $1`, [excel])).toBe(false);
  });
});

describe("Land with no location is not a place (0342)", () => {
  it("never counts as overlapping land drawn on the same spot", async () => {
    const shape = JSON.stringify(square(45.6, 2.04, 0.0001));
    const hidden = await scalar<string>(
      db,
      `insert into public.parcels (pun, account_no, district_id, neighbourhood_id, status, registered_at, area_m2, geom, geom_provisional, location_guessed)
       values ('399500', '399500', $1, $2, 'registered', now(), 56, extensions.st_setsrid(extensions.st_geomfromgeojson($3), 4326), true, true) returning id`,
      [district, nbhdA, shape],
    );
    const overlaps = () => scalar<unknown[]>(db, `select private.parcel_overlaps(extensions.st_setsrid(extensions.st_geomfromgeojson($1), 4326), null)`, [shape]);
    expect(await overlaps()).toEqual([]);
    // Once remapped it is a real place and counts again.
    await db.query(`update public.parcels set geom_provisional = false where id = $1`, [hidden]);
    expect((await overlaps()).length).toBe(1);
  });
});
