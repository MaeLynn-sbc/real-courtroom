import {
  holidayPromoBlock,
  holidayPromoGamePriceCents,
  isHolidayPromoDate,
  unliNightFeeCents,
} from "@/lib/holiday-promo";

describe("holiday promo", () => {
  it("runs 23–30 December 2026 only", () => {
    expect(isHolidayPromoDate(new Date("2026-12-22T00:00:00"))).toBe(false);
    expect(isHolidayPromoDate(new Date("2026-12-23T00:00:00"))).toBe(true);
    expect(isHolidayPromoDate(new Date("2026-12-30T00:00:00"))).toBe(true);
    expect(isHolidayPromoDate(new Date("2026-12-31T00:00:00"))).toBe(false);
  });

  it("splits the day at 6 PM", () => {
    expect(holidayPromoBlock(new Date("2026-12-23T07:00:00"))).toBe("DAY");
    expect(holidayPromoBlock(new Date("2026-12-23T17:59:00"))).toBe("DAY");
    expect(holidayPromoBlock(new Date("2026-12-23T18:00:00"))).toBe("NIGHT");
  });

  it("charges ₱25 a game up to ₱100 a block", () => {
    const prices: number[] = [];
    let charged = 0;
    for (let game = 0; game < 6; game++) {
      const price = holidayPromoGamePriceCents(charged);
      prices.push(price);
      charged += price;
    }
    expect(prices).toEqual([2500, 2500, 2500, 2500, 0, 0]);
  });

  it("makes the Fri/Sat Unliplay fee ₱100 during the promo", () => {
    expect(unliNightFeeCents(new Date("2026-12-25T00:00:00"), 15000)).toBe(10000);
    expect(unliNightFeeCents(new Date("2027-01-01T00:00:00"), 15000)).toBe(15000);
  });
});
