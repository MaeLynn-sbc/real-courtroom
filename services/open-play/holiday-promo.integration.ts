/**
 * Happy Holi-Plays promo (owner, 2026-12-22; lib/holiday-promo.ts):
 * regular open play walk-ins are registered + checked in as usual, then
 * pay ₱35 a game, never more than ₱100 per block (7 AM–6 PM, 6 PM–11 PM).
 * A check-in from 4 PM counts as the night block; staff can waive the
 * night block with a reason. Promo settings: Administration → Promo.
 *
 * Run via `npm run test:integration`. Requires the dev database up.
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { DEFAULT_OPEN_PLAY_PROMO, NIGHT_BLOCK_WAIVER_DESCRIPTION } from "../../lib/holiday-promo";
import { settingsService } from "../settings/settings.service";
import { openPlayCheckinService } from "./open-play-checkin.service";
import { openPlayRotationService } from "./open-play-rotation.service";
import { playerTabService } from "./player-tab.service";

const PROMO_DATE = new Date(2026, 11, 28); // Monday 28 Dec 2026, inside the promo
const PREFIX = "Holipromotest";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

async function cleanUp(): Promise<void> {
  const regs = await prisma.openPlayNightRegistration.findMany({
    where: { date: PROMO_DATE, playerName: { startsWith: PREFIX } },
    select: { id: true },
  });
  const ids = regs.map((r) => r.id);
  const games = await prisma.gameAssignment.findMany({
    where: { participants: { some: { registrationId: { in: ids } } } },
    select: { id: true },
  });
  const gameIds = games.map((g) => g.id);
  await prisma.tabLineItem.deleteMany({ where: { tab: { registrationId: { in: ids } }, voidsLineItemId: { not: null } } });
  await prisma.tabLineItem.deleteMany({ where: { tab: { registrationId: { in: ids } } } });
  await prisma.playerTab.deleteMany({ where: { registrationId: { in: ids } } });
  await prisma.recentPairing.deleteMany({ where: { OR: [{ registrationIdA: { in: ids } }, { registrationIdB: { in: ids } }] } });
  await prisma.gameAssignmentParticipant.deleteMany({ where: { assignmentId: { in: gameIds } } });
  await prisma.gameAssignment.deleteMany({ where: { id: { in: gameIds } } });
  await prisma.queueEntry.deleteMany({ where: { registrationId: { in: ids } } });
  await prisma.openPlayNightRegistration.deleteMany({ where: { id: { in: ids } } });
}

async function playGame(regIds: string[], courtId: string, startedAt: Date, ownerId: string): Promise<void> {
  const game = await openPlayRotationService.createManualAssignment(PROMO_DATE, courtId, regIds, ownerId);
  await openPlayRotationService.confirmAssignment(game.id, ownerId);
  await prisma.gameAssignment.update({ where: { id: game.id }, data: { startedAt } });
  await openPlayRotationService.completeAssignment(game.id, ownerId);
}

async function tabTotal(registrationId: string): Promise<number> {
  const tab = await prisma.playerTab.findUniqueOrThrow({ where: { registrationId }, include: { lineItems: true } });
  return tab.lineItems.reduce((sum, item) => sum + item.amountCents, 0);
}

async function checkIn(name: string, time: [number, number], ownerId: string): Promise<string> {
  const result = await openPlayCheckinService.registerAndCheckIn(
    { date: PROMO_DATE },
    { playerName: `${PREFIX} ${name} ${Date.now()}`, phone: "1", skillLevel: "NOVICE" },
    ownerId,
  );
  const registration = await prisma.openPlayNightRegistration.findUniqueOrThrow({ where: { id: result.registration.id } });
  assert(registration.checkedInAt !== null, "one-tap walk-in is checked in");
  // Pretend they checked in at this time of the promo day.
  await prisma.openPlayNightRegistration.update({
    where: { id: registration.id },
    data: { checkedInAt: new Date(2026, 11, 28, time[0], time[1]) },
  });
  return registration.id;
}

async function main(): Promise<void> {
  const owner = await prisma.user.findFirstOrThrow({ where: { username: "owner" } });
  const court = await prisma.court.findFirstOrThrow({ where: { deletedAt: null, status: "ACTIVE" }, orderBy: { name: "asc" } });
  const promoBefore = await prisma.setting.findUnique({ where: { key: "openPlay.promo" } });
  await settingsService.setOpenPlayPromo(DEFAULT_OPEN_PLAY_PROMO, owner.id);
  await cleanUp();

  try {
    const a = await checkIn("A", [9, 0], owner.id);
    const b = await checkIn("B", [9, 0], owner.id);
    console.log("PASS: promo walk-ins are registered and checked in in one step.");

    // Day block: ₱35, ₱70, then the 3rd game makes it ₱100.
    await playGame([a, b], court.id, new Date(2026, 11, 28, 9, 0), owner.id);
    assert((await tabTotal(a)) === 3500, `1 game = ₱35, got ${await tabTotal(a)}`);
    await playGame([a, b], court.id, new Date(2026, 11, 28, 10, 0), owner.id);
    assert((await tabTotal(a)) === 7000, `2 games = ₱70, got ${await tabTotal(a)}`);
    await playGame([a, b], court.id, new Date(2026, 11, 28, 11, 0), owner.id);
    assert((await tabTotal(a)) === 10000, `3 games = ₱100, got ${await tabTotal(a)}`);
    await playGame([a, b], court.id, new Date(2026, 11, 28, 16, 0), owner.id);
    assert((await tabTotal(a)) === 10000, `4 games still ₱100, got ${await tabTotal(a)}`);
    console.log("PASS: ₱35 a game, ₱100 from the 3rd game on.");

    // Night block (6 PM+) counts separately.
    await playGame([a, b], court.id, new Date(2026, 11, 28, 18, 30), owner.id);
    assert((await tabTotal(a)) === 13500, `day ₱100 + 1 night game ₱35, got ${await tabTotal(a)}`);
    console.log("PASS: the night block is counted separately.");

    // Waive player A's night block: ₱35 credited back, later night games ₱0.
    const tabA = await prisma.playerTab.findUniqueOrThrow({ where: { registrationId: a } });
    await playerTabService.waiveNightBlock(tabA.id, "Arrived 4 PM", owner.id);
    assert((await tabTotal(a)) === 10000, `waiver credits night games back, got ${await tabTotal(a)}`);
    await playGame([a, b], court.id, new Date(2026, 11, 28, 20, 0), owner.id);
    assert((await tabTotal(a)) === 10000, `waived night game is ₱0, got ${await tabTotal(a)}`);
    assert((await tabTotal(b)) === 17000, `player B (not waived) pays 2 night games, got ${await tabTotal(b)}`);
    const waiver = await prisma.tabLineItem.findFirstOrThrow({ where: { tabId: tabA.id, description: NIGHT_BLOCK_WAIVER_DESCRIPTION } });
    assert(waiver.reason === "Arrived 4 PM" && waiver.createdByUserId === owner.id, "waiver keeps reason and staff");
    let doubleWaiveRejected = false;
    try {
      await playerTabService.waiveNightBlock(tabA.id, "again", owner.id);
    } catch {
      doubleWaiveRejected = true;
    }
    assert(doubleWaiveRejected, "a night block can only be waived once");
    console.log("PASS: waiving the night block credits it back and keeps later night games at ₱0, with a reason.");

    // Late check-in (4:30 PM, after the 4 PM setting): 4:40 PM to 7 PM is
    // one block — never more than ₱100.
    const c = await checkIn("C", [16, 30], owner.id);
    const d = await checkIn("D", [16, 30], owner.id);
    for (const [h, m] of [[16, 40], [17, 20], [18, 10], [19, 0]]) {
      await playGame([c, d], court.id, new Date(2026, 11, 28, h, m), owner.id);
    }
    assert((await tabTotal(c)) === 10000, `late check-in pays one block across 6 PM, got ${await tabTotal(c)}`);
    console.log("PASS: a late check-in pays one block for the rest of the day.");

    const listed = (await playerTabService.listTabsForDate(PROMO_DATE)).find((t) => t.registrationId === a);
    assert(listed?.startedAt && listed.endedAt, "tab shows started and ended times");
    assert(listed.promo?.nightWaived === true, "tab shows the night block as waived");
    console.log("PASS: tab list carries started/ended times and the waiver.");
  } finally {
    await cleanUp();
    if (promoBefore) {
      await prisma.setting.update({ where: { key: "openPlay.promo" }, data: { value: promoBefore.value ?? {} } });
    } else {
      await prisma.setting.deleteMany({ where: { key: "openPlay.promo" } });
    }
    await prisma.$disconnect();
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
