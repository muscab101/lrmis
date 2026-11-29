import { describe, expect, it } from "vitest";
import { feeCodesFor, listedFeeTypes } from "@/lib/fees";

describe("tax bill shown once", () => {
  const fees = [{ code: "property_tax" }, { code: "service_charge" }, { code: "property_bill" }, { code: "building_permit" }];

  it("lists the tax bill once", () => {
    expect(listedFeeTypes(fees).map((f) => f.code)).toEqual(["property_tax", "service_charge", "building_permit"]);
  });

  it("choosing the tax bill finds both tax bill types", () => {
    expect(feeCodesFor("property_tax")).toEqual(["property_tax", "property_bill"]);
    expect(feeCodesFor("property_bill")).toEqual(["property_tax", "property_bill"]);
    expect(feeCodesFor("service_charge")).toEqual(["service_charge"]);
  });
});
