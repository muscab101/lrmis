/** Rows a table shows before Previous and Next, on every page of the site. */
export const TABLE_ROWS = 15;
/** What a person can choose instead. */
export const ROW_CHOICES = [15, 20, 50, 100] as const;

/** Glass stripes: rows alternate a see-through white and clear, so the page shows through like the rest of the site; the
 * hovered row turns a soft blue. Also for hand-built tables: put it on their <tbody>. */
export const zebraRows =
  "[&>tr:nth-child(odd)]:bg-white/40 [&>tr:nth-child(even)]:bg-transparent dark:[&>tr:nth-child(odd)]:bg-white/[0.012] [&>tr:hover]:bg-primary-soft/80 dark:[&>tr:hover]:bg-primary-soft";
