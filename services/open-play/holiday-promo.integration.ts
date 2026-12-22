/**
 * Happy Holi-Plays promo (owner, 2026-12-22; lib/holiday-promo.ts):
 * regular open play walk-ins are registered + checked in as usual, then
 * pay ₱25 a game, never more than ₱100 per block (7 AM–6 PM, 6 PM–11 PM).
 * Staff can waive the night block with a reason.
 *
 * Run via `npm run test:integration`. Requires the dev database up.
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { NIGHT_BLOCK_WAIVER_DESCRIPTION } from "../../lib/holiday-promo";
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

async function main(): Promise<void> {
  const owner = await prisma.user.findFirstOrThrow({ where: { username: "owner" } });
  const court = await prisma.court.findFirstOrThrow({ where: { deletedAt: null, status: "ACTIVE" }, orderBy: { name: "asc" } });
  await cleanUp();

  try {
    const regIds: string[] = [];
    for (let i = 1; i <= 2; i += 1) {
      const result = await openPlayCheckinService.registerAndCheckIn(
        { date: PROMO_DATE },
        { playerName: `${PREFIX} P${i} ${Date.now()}`, phone: "1", skillLevel: "NOVICE" },
        owner.id,
      );
      regIds.push(result.registration.id);
    }
    const [a, b] = regIds;
    const checked = await prisma.openPlayNightRegistration.findUniqueOrThrow({ where: { id: a } });
    assert(checked.checkedInAt !== null, "one-tap walk-in is checked in");
    console.log("PASS: promo walk-in is registered and checked in in one step.");

    // Day block: 3 games = ₱75.
    for (const hour of [9, 10, 11]) {
      await playGame([a, b], court.id, new Date(2026, 11, 28, hour, 0), owner.id);
    }
    assert((await tabTotal(a)) === 7500, `3 day games = ₱75, got ${await tabTotal(a)}`);
    console.log("PASS: fewer than 4 games pay ₱25 each.");

    // 4th and 5th day games: capped at ₱100.
    for (const hour of [16, 17]) {
      await playGame([a, b], court.id, new Date(2026, 11, 28, hour, 0), owner.id);
    }
    assert((await tabTotal(a)) === 10000, `5 day games capped at ₱100, got ${await tabTotal(a)}`);
    console.log("PASS: the day block stops at ₱100.");

    // Night block starts its own count: 2 night games = +₱50.
    for (const hour of [18, 19]) {
      await playGame([a, b], court.id, new Date(2026, 11, 28, hour, 30), owner.id);
    }
    assert((await tabTotal(a)) === 15000, `day ₱100 + 2 night games ₱50, got ${await tabTotal(a)}`);
    console.log("PASS: the night block (6 PM+) is counted separately.");

    // Waive player A's night block: ₱50 credited back, later night games ₱0.
    const tabA = await prisma.playerTab.findUniqueOrThrow({ where: { registrationId: a } });
    await playerTabService.waiveNightBlock(tabA.id, "Arrived 4 PM", owner.id);
    assert((await tabTotal(a)) === 10000, `waiver credits night games back, got ${await tabTotal(a)}`);
    await playGame([a, b], court.id, new Date(2026, 11, 28, 20, 0), owner.id);
    assert((await tabTotal(a)) === 10000, `waived night game is ₱0, got ${await tabTotal(a)}`);
    assert((await tabTotal(b)) === 17500, `player B (not waived) pays 3 night games, got ${await tabTotal(b)}`);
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

    const listed = (await playerTabService.listTabsForDate(PROMO_DATE)).find((t) => t.registrationId === a);
    assert(listed?.startedAt && listed.endedAt, "tab shows started and ended times");
    assert(listed.promo?.nightWaived === true, "tab shows the night block as waived");
    console.log("PASS: tab list carries started/ended times and the waiver.");
  } finally {
    await cleanUp();
    await prisma.$disconnect();
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
