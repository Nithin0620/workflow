"use server";

import { prisma } from "@/lib/db/prisma";
import { requireSessionUserId } from "@/lib/auth/session";

/**
 * Whether the current user has already seen (or skipped) a given tour.
 */
export async function getTourState(tourId: string) {
  const userId = await requireSessionUserId();
  const row = await prisma.tourProgress.findUnique({
    where: { userId_tourId: { userId, tourId } },
    select: { id: true },
  });
  return { success: true, seen: Boolean(row) };
}

/**
 * Marks a tour as seen for the current user (Finish, Skip, or X).
 */
export async function markTourSeen(tourId: string) {
  const userId = await requireSessionUserId();
  await prisma.tourProgress.upsert({
    where: { userId_tourId: { userId, tourId } },
    update: {},
    create: { userId, tourId },
  });
  return { success: true };
}