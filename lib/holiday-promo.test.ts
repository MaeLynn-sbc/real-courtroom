import {
  DEFAULT_OPEN_PLAY_PROMO,
  formatPromoTime,
  isPromoDate,
  promoBlock,
  promoGamePriceCents,
  unliNightFeeCents,
} from "@/lib/holiday-promo";

const promo = DEFAULT_OPEN_PLAY_PROMO;
const at = (time: string) => new Date(`2026-12-28T${time}:00`);

describe("open play promo", () => {
  it("runs from its start date to its end date, only while enabled", () => {
    expect(isPromoDate(promo, new Date("2026-12-22T00:00:00"))).toBe(false);
    expect(isPromoDate(promo, new Date("2026-12-23T00:00:00"))).toBe(true);
    expect(isPromoDate(promo, new Date("2026-12-30T00:00:00"))).toBe(true);
    expect(isPromoDate(promo, new Date("2026-12-31T00:00:00"))).toBe(false);
    expect(isPromoDate({ ...promo, enabled: false }, new Date("2026-12-24T00:00:00"))).toBe(false);
    expect(isPromoDate({ ...promo, endDate: "2027-01-03" }, new Date("2027-01-02T00:00:00"))).toBe(true);
  });

  it("splits the blocks at the night start time", () => {
    expect(promoBlock(promo, at("07:00"), at("07:00"))).toBe("DAY");
    expect(promoBlock(promo, at("17:59"), at("09:00"))).toBe("DAY");
    expect(promoBlock(promo, at("18:00"), at("09:00"))).toBe("NIGHT");
    expect(promoBlock({ ...promo, nightStartTime: "17:30" }, at("17:30"), at("09:00"))).toBe("NIGHT");
  });

  it("counts every game of a late check-in as the night block", () => {
    expect(promoBlock(promo, at("16:10"), at("16:00"))).toBe("NIGHT");
    expect(promoBlock(promo, at("16:10"), at("15:59"))).toBe("DAY");
    expect(promoBlock({ ...promo, lateCheckInTime: "" }, at("16:10"), at("16:00"))).toBe("DAY");
  });

  it("charges ₱35 a game until the block reaches ₱100 at the 3rd game", () => {
    const prices: number[] = [];
    let charged = 0;
    for (let game = 0; game < 5; game++) {
      const price = promoGamePriceCents(promo, charged);
      prices.push(price);
      charged += price;
    }
    expect(prices).toEqual([3500, 3500, 3000, 0, 0]);
  });

  it("uses the promo Unliplay fee on promo nights", () => {
    expect(unliNightFeeCents(promo, new Date("2026-12-25T00:00:00"), 15000)).toBe(10000);
    expect(unliNightFeeCents(promo, new Date("2027-01-01T00:00:00"), 15000)).toBe(15000);
  });

  it("formats times for people", () => {
    expect(formatPromoTime("07:00")).toBe("7 AM");
    expect(formatPromoTime("18:30")).toBe("6:30 PM");
    expect(formatPromoTime("12:00")).toBe("12 PM");
  });
});
