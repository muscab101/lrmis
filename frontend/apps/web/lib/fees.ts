/**
 * Two bill types are both the "Tax bill": the yearly one (property_tax) and the one made when land is registered or
 * imported (property_bill). They stay separate underneath — many database functions use each code — but lists show
 * them as one: property_bill is left out of lists of bill types, and choosing "Tax bill" finds both.
 */
export const TAX_BILL_CODE = "property_tax";
export const TAX_BILL_ALSO = "property_bill";

/** Bill types to show in a list: the tax bill once. */
export function listedFeeTypes<T extends { code: string }>(fees: readonly T[]): T[] {
  return fees.filter((f) => f.code !== TAX_BILL_ALSO);
}

/** The bill-type codes a chosen type stands for ("Tax bill" covers both tax bill codes). */
export function feeCodesFor(code: string): string[] {
  return code === TAX_BILL_CODE || code === TAX_BILL_ALSO ? [TAX_BILL_CODE, TAX_BILL_ALSO] : [code];
}
