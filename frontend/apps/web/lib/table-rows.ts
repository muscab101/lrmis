import { ROW_CHOICES, TABLE_ROWS } from "@dhulka/ui/lib/table";

/** The rows a person chose to see in tables, remembered on their device. */
export const TABLE_ROWS_COOKIE = "lrmis_rows";

/** A chosen number of rows, or 15 when nothing (or something unknown) was chosen. */
export const rowsChoice = (v: string | undefined) => ((ROW_CHOICES as readonly number[]).includes(Number(v)) ? Number(v) : TABLE_ROWS);
