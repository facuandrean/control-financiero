import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getNextMonthStart } from "../src/modules/dashboard/dashboard.date.ts";

describe("dashboard recent transactions upper bound", () => {
  it("computes the first day of the next month for mid-year and December rollover", () => {
    assert.equal(getNextMonthStart(2026, 1), "2026-02-01");
    assert.equal(getNextMonthStart(2026, 2), "2026-03-01");
    assert.equal(getNextMonthStart(2026, 9), "2026-10-01");
    assert.equal(getNextMonthStart(2026, 12), "2027-01-01");
  });

  it("excludes future-month installments while keeping past and current-month movements", () => {
    const cutoff = getNextMonthStart(2026, 12); // "2027-01-01"

    const sampleDates = [
      "2026-11-28",
      "2026-12-01",
      "2026-12-10",
      "2026-12-31",
      "2026-12-31T23:59:59.000Z",
      "2027-01-01",
      "2027-01-10",
      "2027-04-10",
      "2027-08-10",
    ];

    const included = sampleDates.filter((d) => d < cutoff);
    assert.deepEqual(included, [
      "2026-11-28",
      "2026-12-01",
      "2026-12-10",
      "2026-12-31",
      "2026-12-31T23:59:59.000Z",
    ]);
  });
});
