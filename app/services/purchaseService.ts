import { eq, and, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, purchases, simulatedPayouts } from "~/db/schema";
import { getOrCreateTeamForUser } from "./teamService";
import { generateCoupons } from "./couponService";

// ─── Purchase Service ───
// Handles purchase records (transaction log separate from enrollments).
// Uses positional parameters (project convention).

export function createPurchase(
  userId: number,
  courseId: number,
  pricePaid: number,
  country: string | null
) {
  return db
    .insert(purchases)
    .values({ userId, courseId, pricePaid, country })
    .returning()
    .get();
}

export function findPurchase(userId: number, courseId: number) {
  return db
    .select()
    .from(purchases)
    .where(and(eq(purchases.userId, userId), eq(purchases.courseId, courseId)))
    .get();
}

export function getPurchasesByUser(userId: number) {
  return db.select().from(purchases).where(eq(purchases.userId, userId)).all();
}

export function getPurchasesByCourse(courseId: number) {
  return db
    .select()
    .from(purchases)
    .where(eq(purchases.courseId, courseId))
    .all();
}

export function getSimulatedEarnings(instructorId: number, database = db) {
  const earned = database
    .select({
      cents: sql<number | null>`sum(round(${purchases.pricePaid} * 0.8))`,
    })
    .from(purchases)
    .innerJoin(courses, eq(courses.id, purchases.courseId))
    .where(eq(courses.instructorId, instructorId))
    .get();

  const paid = database
    .select({ cents: sql<number | null>`sum(${simulatedPayouts.amountCents})` })
    .from(simulatedPayouts)
    .where(eq(simulatedPayouts.instructorId, instructorId))
    .get();

  const paidToDateCents = paid?.cents ?? 0;
  return {
    awaitingPayoutCents: (earned?.cents ?? 0) - paidToDateCents,
    paidToDateCents,
  };
}

// ─── Team Purchase ───

export function createTeamPurchase(
  userId: number,
  courseId: number,
  pricePaid: number,
  country: string | null,
  quantity: number
) {
  const purchase = createPurchase(userId, courseId, pricePaid, country);
  const team = getOrCreateTeamForUser(userId);
  const coupons = generateCoupons(team.id, courseId, purchase.id, quantity);
  return { purchase, team, coupons };
}
