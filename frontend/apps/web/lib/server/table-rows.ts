import "server-only";
import { cookies } from "next/headers";
import { rowsChoice, TABLE_ROWS_COOKIE } from "@/lib/table-rows";

/** How many rows this person wants in a table (15 until they choose). */
export const tableRows = async () => rowsChoice((await cookies()).get(TABLE_ROWS_COOKIE)?.value);
