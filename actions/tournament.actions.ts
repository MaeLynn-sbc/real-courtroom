"use server";

import { revalidatePath } from "next/cache";

import {
  correctTeamPoolAssignmentSchema,
  createCategorySchema,
  createManualMatchSchema,
  createPoolsSchema,
  createTournamentSchema,
  markWalkoverSchema,
  recordScoreSchema,
  registerTeamSchema,
  scheduleMatchSchema,
  setTeamPoolSchema,
  stageMatchSchema,
  updateCategoryMaxTeamsSchema,
  updateRegistrationPlayerNamesSchema,
  setThirdPlaceMatchSchema,
  updateTournamentPaymentSettingSchema,
  updateTournamentSlugSchema,
  updateTournamentStatusSchema,
  type CorrectTeamPoolAssignmentInput,
  type CreateCategoryInput,
  type CreateManualMatchInput,
  type CreatePoolsInput,
  type CreateTournamentInput,
  type MarkWalkoverInput,
  type RecordScoreInput,
  type RegisterTeamInput,
  type ScheduleMatchInput,
  type SetTeamPoolInput,
  type StageMatchInput,
  type UpdateCategoryMaxTeamsInput,
  type UpdateRegistrationPlayerNamesInput,
  type SetThirdPlaceMatchInput,
  type UpdateTournamentPaymentSettingInput,
  type UpdateTournamentSlugInput,
  type UpdateTournamentStatusInput,
} from "@/features/tournaments/schemas/tournament.schema";
import {
  requireEmployee,
  requireEmployeeWithOpenShift,
  requirePermission,
} from "@/lib/action-auth";
import { toActionError } from "@/lib/errors";
import { matchService } from "@/services/tournaments/match.service";
import { parseMatchSettings } from "@/services/tournaments/match-settings";
import { matchTimingService } from "@/services/tournaments/match-timing.service";
import { tournamentService } from "@/services/tournaments/tournament.service";
import { umpireService } from "@/services/tournaments/umpire.service";
import { getUploadService } from "@/services/upload/upload-service.factory";
import { PERMISSIONS } from "@/types/permissions";

export interface TournamentActionState {
  error: string | null;
}

export interface CreateTournamentActionState extends TournamentActionState {
  tournamentId?: string;
}

export interface CreateCategoryActionState extends TournamentActionState {
  categoryId?: string;
}

function requireTournamentsManage() {
  return requirePermission(
    PERMISSIONS.TOURNAMENTS_MANAGE,
    "You don't have permission to manage tournaments.",
  );
}

function revalidateTournament(tournamentId: string): void {
  revalidatePath("/dashboard/tournaments");
  revalidatePath(`/dashboard/tournaments/${tournamentId}`);
}

function revalidateCategory(tournamentId: string, categoryId: string): void {
  revalidateTournament(tournamentId);
  revalidatePath(`/dashboard/tournaments/${tournamentId}/categories/${categoryId}`);
}

export async function createTournamentAction(
  input: CreateTournamentInput,
): Promise<CreateTournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = createTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid tournament details." };
  }

  try {
    const tournament = await tournamentService.createTournament(parsed.data, authz.userId);
    revalidatePath("/dashboard/tournaments");
    return { error: null, tournamentId: tournament.id };
  } catch (error) {
    return {
      error: toActionError(error, { action: "createTournamentAction", userId: authz.userId }),
    };
  }
}

export async function updateTournamentAction(
  tournamentId: string,
  input: CreateTournamentInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = createTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid tournament details." };
  }

  try {
    await tournamentService.updateTournament(tournamentId, parsed.data, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "updateTournamentAction", userId: authz.userId }),
    };
  }
}

// Owner request (2026-08-17): shorten an already-created tournament's
// public URL ("sayansandfriends", not the auto-derived
// "sayans-and-friends-pickleball-tournament"). Its own narrow action
// rather than updateTournamentAction — that one has no UI, and this
// needs to change exactly one field on a live tournament.
// revalidatePath("/") too, since the homepage teaser links by slug and
// would otherwise keep serving the old URL from its cached render.
export async function updateTournamentSlugAction(
  tournamentId: string,
  input: UpdateTournamentSlugInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = updateTournamentSlugSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid URL." };
  }

  try {
    await tournamentService.updateTournamentSlug(tournamentId, parsed.data.slug, authz.userId);
    revalidateTournament(tournamentId);
    revalidatePath("/");
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "updateTournamentSlugAction", userId: authz.userId }),
    };
  }
}

// Owner request (2026-08-17): the bronze slot from the reference bracket.
// Turning it on after the semis are decided creates the match
// retroactively — see matchService.setThirdPlaceMatch.
export async function setThirdPlaceMatchAction(
  tournamentId: string,
  categoryId: string,
  input: SetThirdPlaceMatchInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = setThirdPlaceMatchSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid setting." };
  }

  try {
    await matchService.setThirdPlaceMatch(categoryId, parsed.data.enabled, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    revalidatePath("/");
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "setThirdPlaceMatchAction", userId: authz.userId }),
    };
  }
}

export async function updateTournamentPaymentSettingAction(
  tournamentId: string,
  input: UpdateTournamentPaymentSettingInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = updateTournamentPaymentSettingSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid setting." };
  }

  try {
    await tournamentService.updateTournamentPaymentSetting(
      tournamentId,
      parsed.data.collectsPaymentOnSite,
      authz.userId,
    );
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "updateTournamentPaymentSettingAction",
        userId: authz.userId,
      }),
    };
  }
}

const MAX_TOURNAMENT_LOGO_BYTES = 5 * 1024 * 1024;
const ALLOWED_LOGO_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export interface UploadTournamentLogoState extends TournamentActionState {
  logoUrl?: string;
}

// Owner request (2026-08-15): "use their logo... place where i can
// upload it once it changes" — same shape as cms.actions.ts's own
// uploadGalleryImageAction (public, directly-servable URL, no access
// gating needed for a logo shown on a public TV display).
export async function uploadTournamentLogoAction(
  tournamentId: string,
  formData: FormData,
): Promise<UploadTournamentLogoState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose an image to upload." };
  }
  if (!ALLOWED_LOGO_IMAGE_TYPES.has(file.type)) {
    return { error: "Only PNG, JPEG, WebP, or GIF images are allowed." };
  }
  if (file.size > MAX_TOURNAMENT_LOGO_BYTES) {
    return { error: "Image must be 5MB or smaller." };
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await getUploadService().upload({
      fileName: file.name,
      contentType: file.type,
      data: buffer,
    });
    await tournamentService.updateTournamentLogo(tournamentId, result.url, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null, logoUrl: result.url };
  } catch (error) {
    return {
      error: toActionError(error, { action: "uploadTournamentLogoAction", userId: authz.userId }),
    };
  }
}

export async function removeTournamentLogoAction(
  tournamentId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.updateTournamentLogo(tournamentId, null, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "removeTournamentLogoAction", userId: authz.userId }),
    };
  }
}

export async function updateTournamentStatusAction(
  tournamentId: string,
  input: UpdateTournamentStatusInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = updateTournamentStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid status." };
  }

  try {
    await tournamentService.updateTournamentStatus(tournamentId, parsed.data.status, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "updateTournamentStatusAction", userId: authz.userId }),
    };
  }
}

export async function createCategoryAction(
  tournamentId: string,
  input: CreateCategoryInput,
): Promise<CreateCategoryActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = createCategorySchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid category details." };
  }

  try {
    const category = await tournamentService.createCategory(
      tournamentId,
      parsed.data,
      authz.userId,
    );
    revalidateTournament(tournamentId);
    return { error: null, categoryId: category.id };
  } catch (error) {
    return {
      error: toActionError(error, { action: "createCategoryAction", userId: authz.userId }),
    };
  }
}

export async function updateCategoryMaxTeamsAction(
  tournamentId: string,
  categoryId: string,
  input: UpdateCategoryMaxTeamsInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = updateCategoryMaxTeamsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid max teams value." };
  }

  try {
    await tournamentService.updateCategoryMaxTeams(
      categoryId,
      parsed.data.maxTeams ?? null,
      authz.userId,
    );
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "updateCategoryMaxTeamsAction", userId: authz.userId }),
    };
  }
}

// Owner request (2026-08-05): a tournament that doesn't collect payment
// on-site (an outside event where entrants already paid the organizers
// directly — Tournament.collectsPaymentOnSite) must not require an open
// shift or a payment method at all, since no Sale gets created for it.
// Which auth path applies depends on that per-tournament setting, so
// the permission check happens first (deniable regardless of the
// setting), then the category/tournament is looked up, THEN the
// employee(+shift) requirement is resolved down whichever branch
// actually applies — requireEmployeeWithOpenShift when payment is
// collected (unchanged from before), requireEmployee (no shift) when
// it isn't.
export async function registerTeamAction(
  tournamentId: string,
  categoryId: string,
  input: RegisterTeamInput,
): Promise<TournamentActionState> {
  const permissionCheck = await requireTournamentsManage();
  if (!permissionCheck.ok) {
    return { error: permissionCheck.error };
  }

  const category = await tournamentService.getCategoryById(categoryId);
  if (!category) {
    return { error: "That category no longer exists." };
  }

  const parsed = registerTeamSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid registration details." };
  }

  const receiptInput = parsed.data.receipt
    ? {
        fileName: parsed.data.receipt.fileName,
        contentType: parsed.data.receipt.contentType,
        data: Buffer.from(parsed.data.receipt.dataBase64, "base64"),
      }
    : undefined;

  if (category.tournament.collectsPaymentOnSite) {
    if (!parsed.data.paymentMethodId) {
      return { error: "Select a payment method." };
    }
    const authz = await requireEmployeeWithOpenShift(
      PERMISSIONS.TOURNAMENTS_MANAGE,
      "You don't have permission to manage tournaments.",
    );
    if (!authz.ok) {
      return { error: authz.error };
    }
    try {
      await tournamentService.registerTeam(
        categoryId,
        parsed.data,
        authz.userId,
        {
          employeeId: authz.employeeId,
          shiftId: authz.shiftId,
          paymentMethodId: parsed.data.paymentMethodId,
        },
        receiptInput,
      );
      revalidateCategory(tournamentId, categoryId);
      return { error: null };
    } catch (error) {
      return {
        error: toActionError(error, { action: "registerTeamAction", userId: authz.userId }),
      };
    }
  }

  const authz = await requireEmployee(
    PERMISSIONS.TOURNAMENTS_MANAGE,
    "You don't have permission to manage tournaments.",
  );
  if (!authz.ok) {
    return { error: authz.error };
  }
  try {
    await tournamentService.registerTeam(categoryId, parsed.data, authz.userId, null, receiptInput);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "registerTeamAction", userId: authz.userId }) };
  }
}

export async function cancelRegistrationAction(
  tournamentId: string,
  categoryId: string,
  registrationId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.cancelRegistration(registrationId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "cancelRegistrationAction", userId: authz.userId }),
    };
  }
}

export async function deleteRegistrationAction(
  tournamentId: string,
  categoryId: string,
  registrationId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.deleteRegistration(registrationId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "deleteRegistrationAction", userId: authz.userId }),
    };
  }
}

export async function updateRegistrationPlayerNamesAction(
  tournamentId: string,
  categoryId: string,
  registrationId: string,
  input: UpdateRegistrationPlayerNamesInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = updateRegistrationPlayerNamesSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid name." };
  }

  try {
    await tournamentService.updateRegistrationPlayerNames(
      registrationId,
      parsed.data,
      authz.userId,
    );
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "updateRegistrationPlayerNamesAction",
        userId: authz.userId,
      }),
    };
  }
}

export async function createPoolsAction(
  tournamentId: string,
  categoryId: string,
  input: CreatePoolsInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = createPoolsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid bracket count." };
  }

  try {
    await tournamentService.createPools(categoryId, parsed.data.poolCount, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "createPoolsAction", userId: authz.userId }),
    };
  }
}

export async function setTeamPoolAction(
  tournamentId: string,
  categoryId: string,
  input: SetTeamPoolInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = setTeamPoolSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid bracket." };
  }

  try {
    await tournamentService.setTeamPool(
      categoryId,
      parsed.data.teamId,
      parsed.data.poolLabel,
      authz.userId,
    );
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "setTeamPoolAction", userId: authz.userId }),
    };
  }
}

// Owner request (2026-08-13): "can i hva a pool players list. edit it
// and change it" — see tournamentService.correctTeamPoolAssignment's
// own comment for why this is a separate action from setTeamPoolAction
// above, not a relaxed guard on it.
export async function correctTeamPoolAssignmentAction(
  tournamentId: string,
  categoryId: string,
  input: CorrectTeamPoolAssignmentInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = correctTeamPoolAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid bracket assignment." };
  }

  try {
    await tournamentService.correctTeamPoolAssignment(
      categoryId,
      parsed.data.teamId,
      parsed.data.poolLabel,
      parsed.data.poolPosition,
      authz.userId,
    );
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "correctTeamPoolAssignmentAction",
        userId: authz.userId,
      }),
    };
  }
}

export async function generateBracketAction(
  tournamentId: string,
  categoryId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.generateBracket(categoryId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "generateBracketAction", userId: authz.userId }),
    };
  }
}

export async function createManualMatchAction(
  tournamentId: string,
  categoryId: string,
  input: CreateManualMatchInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = createManualMatchSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid match." };
  }

  try {
    await tournamentService.createManualMatch(categoryId, parsed.data, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "createManualMatchAction", userId: authz.userId }),
    };
  }
}

export async function resetBracketAction(
  tournamentId: string,
  categoryId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.resetBracket(categoryId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, { action: "resetBracketAction", userId: authz.userId }),
    };
  }
}

export async function scheduleMatchAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
  input: ScheduleMatchInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = scheduleMatchSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid schedule details." };
  }

  try {
    await matchService.scheduleMatch(matchId, parsed.data, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "scheduleMatchAction", userId: authz.userId }) };
  }
}

export async function stageMatchAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
  input: StageMatchInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = stageMatchSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid staging slot." };
  }

  try {
    await matchService.stageMatch(matchId, parsed.data.slot, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "stageMatchAction", userId: authz.userId }) };
  }
}

export async function recordScoreAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
  input: RecordScoreInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = recordScoreSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid score." };
  }

  try {
    await matchService.recordScore(matchId, parsed.data, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "recordScoreAction", userId: authz.userId }) };
  }
}

export async function completeMatchAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await matchService.completeMatch(matchId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "completeMatchAction", userId: authz.userId }) };
  }
}

export async function markWalkoverAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
  input: MarkWalkoverInput,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = markWalkoverSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Select the winning team." };
  }

  try {
    await matchService.markWalkover(matchId, parsed.data.winnerTeamId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "markWalkoverAction", userId: authz.userId }) };
  }
}

// Owner request (2026-08-15), LIVE during the tournament: "manual match
// ups and auto match ups. kindly make a button or option to delete" —
// see matchService.deleteMatch's own comment for the safety guard
// (refuses only an already-advanced Single Elimination match).
export async function deleteMatchAction(
  tournamentId: string,
  categoryId: string,
  matchId: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await matchService.deleteMatch(matchId, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "deleteMatchAction", userId: authz.userId }) };
  }
}

// Owner request (2026-11-30): the shared sign-in code for the umpire app
// (/umpire). An empty string switches umpire scoring off and signs every
// umpire out — see lib/umpire-session.ts.
export async function setTournamentUmpireCodeAction(
  tournamentId: string,
  code: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }
  if (typeof code !== "string" || code.length > 40) {
    return { error: "Use 4 to 12 letters or numbers for the umpire code." };
  }

  try {
    await umpireService.setUmpireCode(tournamentId, code, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "setTournamentUmpireCodeAction",
        userId: authz.userId,
      }),
    };
  }
}

// "2026-12-12T08:00" as typed into a datetime-local input. Parsed HERE,
// on the server, which always runs on venue time (lib/env.ts) — so the
// time means the same thing whatever the staff member's own device
// thinks its timezone is.
function parseVenueDateTime(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Owner request (2026-12-02): "we will put a start to every match" — one
// start time, a set number of minutes per match, as many matches at once
// as there are courts.
export async function autoAssignMatchTimesAction(
  tournamentId: string,
  // categoryId: only that category's matches are timed (owner request,
  // 2026-12-04). Left out, every category is — the original behaviour.
  input: { startAt: string; minutesPerMatch: number; courtCount: number; categoryId?: string },
): Promise<TournamentActionState & { count?: number }> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const startAt = parseVenueDateTime(input?.startAt);
  if (!startAt) {
    return { error: "Pick the date and time of the first match." };
  }
  const minutesPerMatch = Number(input.minutesPerMatch);
  const courtCount = Number(input.courtCount);
  if (!Number.isInteger(minutesPerMatch) || minutesPerMatch < 5 || minutesPerMatch > 180) {
    return { error: "Minutes per match must be between 5 and 180." };
  }
  if (!Number.isInteger(courtCount) || courtCount < 1 || courtCount > 20) {
    return { error: "Courts must be between 1 and 20." };
  }

  try {
    const result = await matchTimingService.autoAssign(
      tournamentId,
      { startAt, minutesPerMatch, courtCount },
      authz.userId,
      typeof input.categoryId === "string" && input.categoryId ? input.categoryId : undefined,
    );
    revalidateTournament(tournamentId);
    return { error: null, count: result.count };
  } catch (error) {
    return {
      error: toActionError(error, { action: "autoAssignMatchTimesAction", userId: authz.userId }),
    };
  }
}

// Owner request (2026-12-05): which categories the venue TV shows. Kept
// in the tournament's match settings (a list of the ones switched off),
// so no category is hidden by default.
export async function setCategoryTvVisibilityAction(
  tournamentId: string,
  categoryId: string,
  visible: boolean,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }
  if (typeof categoryId !== "string" || categoryId.length === 0 || typeof visible !== "boolean") {
    return { error: "Invalid request." };
  }

  try {
    const tournament = await tournamentService.getTournamentById(tournamentId);
    if (!tournament || !tournament.categories.some((category) => category.id === categoryId)) {
      return { error: "That category isn't part of this tournament." };
    }
    const settings = parseMatchSettings(tournament.matchSettings);
    const hidden = new Set(settings.tvHiddenCategoryIds);
    if (visible) {
      hidden.delete(categoryId);
    } else {
      hidden.add(categoryId);
    }
    await tournamentService.updateMatchSettings(
      tournamentId,
      { ...settings, tvHiddenCategoryIds: [...hidden] },
      authz.userId,
    );
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "setCategoryTvVisibilityAction",
        userId: authz.userId,
      }),
    };
  }
}

// One match's time, edited by hand. An empty string clears it.
export async function setMatchTimeAction(
  tournamentId: string,
  matchId: string,
  value: string,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  const scheduledAt = value === "" ? null : parseVenueDateTime(value);
  if (value !== "" && !scheduledAt) {
    return { error: "That isn't a valid date and time." };
  }

  try {
    await matchTimingService.setTime(tournamentId, matchId, scheduledAt, authz.userId);
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "setMatchTimeAction", userId: authz.userId }) };
  }
}

// Owner request (2026-12-02): "give me an option also to the settings in
// every tournament to adjust the time and all." Whatever arrives is run
// through parseMatchSettings, so an out-of-range value can never be
// stored — it falls back to that setting's default.
export async function setTournamentMatchSettingsAction(
  tournamentId: string,
  input: unknown,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }

  try {
    await tournamentService.updateMatchSettings(
      tournamentId,
      parseMatchSettings(input),
      authz.userId,
    );
    revalidateTournament(tournamentId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "setTournamentMatchSettingsAction",
        userId: authz.userId,
      }),
    };
  }
}

// Owner request (2026-12-02): "can we add here how many brackets we can
// create?" — the planned number of brackets (pools) for one category.
// null clears the plan.
export async function setCategoryPlannedPoolCountAction(
  tournamentId: string,
  categoryId: string,
  count: number | null,
): Promise<TournamentActionState> {
  const authz = await requireTournamentsManage();
  if (!authz.ok) {
    return { error: authz.error };
  }
  if (count !== null && (!Number.isInteger(count) || count < 1 || count > 16)) {
    return { error: "Brackets must be a number from 1 to 16." };
  }

  try {
    await tournamentService.updateCategoryPlannedPoolCount(categoryId, count, authz.userId);
    revalidateCategory(tournamentId, categoryId);
    return { error: null };
  } catch (error) {
    return {
      error: toActionError(error, {
        action: "setCategoryPlannedPoolCountAction",
        userId: authz.userId,
      }),
    };
  }
}
