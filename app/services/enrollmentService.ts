import { eq, and, count, countDistinct, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  enrollments,
  courses,
  CourseStatus,
  modules,
  lessons,
  lessonProgress,
  LessonProgressStatus,
} from "~/db/schema";

// ─── Enrollment Service ───
// Handles enrollment, unenrollment, duplicate prevention, and enrollment validation.
// Uses positional parameters (project convention).

export function getEnrollmentById(id: number) {
  return db.select().from(enrollments).where(eq(enrollments.id, id)).get();
}

export function getEnrollmentsByUser(userId: number) {
  return db
    .select()
    .from(enrollments)
    .where(eq(enrollments.userId, userId))
    .all();
}

export function getEnrollmentsByCourse(courseId: number) {
  return db
    .select()
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId))
    .all();
}

export function getEnrollmentCountForCourse(courseId: number) {
  const result = db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId))
    .get();

  return result?.count ?? 0;
}

export function getPublishedCourseAnalytics(instructorId: number) {
  const published = and(
    eq(courses.instructorId, instructorId),
    eq(courses.status, CourseStatus.Published)
  );
  const curriculum = db
    .$with("curriculum")
    .as(
      db
        .select({ courseId: modules.courseId, lessonId: lessons.id })
        .from(courses)
        .innerJoin(modules, eq(modules.courseId, courses.id))
        .innerJoin(lessons, eq(lessons.moduleId, modules.id))
        .where(published)
    );

  // Count the curriculum once per course, without pairing every enrollment
  // with every lesson when a learner has no recorded progress.
  const totals = db
    .select({
      courseId: curriculum.courseId,
      lessonCount: count().as("lesson_count"),
    })
    .from(curriculum)
    .groupBy(curriculum.courseId)
    .as("totals");

  const progress = db
    .select({
      courseId: curriculum.courseId,
      userId: lessonProgress.userId,
      completedLessons: countDistinct(lessonProgress.lessonId).as(
        "completed_lessons"
      ),
    })
    .from(curriculum)
    .innerJoin(lessonProgress, eq(lessonProgress.lessonId, curriculum.lessonId))
    .where(eq(lessonProgress.status, LessonProgressStatus.Completed))
    .groupBy(curriculum.courseId, lessonProgress.userId)
    .as("learner_progress");

  const lessonCounts = db
    .select({
      courseId: courses.id,
      lessonId: lessons.id,
      title: lessons.title,
      reached: countDistinct(enrollments.userId),
      completed: sql<number>`count(distinct ${enrollments.userId})
        filter (where ${lessonProgress.status} = ${LessonProgressStatus.Completed})`,
    })
    .from(courses)
    .innerJoin(modules, eq(modules.courseId, courses.id))
    .innerJoin(lessons, eq(lessons.moduleId, modules.id))
    .leftJoin(
      lessonProgress,
      and(
        eq(lessonProgress.lessonId, lessons.id),
        inArray(lessonProgress.status, [
          LessonProgressStatus.InProgress,
          LessonProgressStatus.Completed,
        ])
      )
    )
    .leftJoin(
      enrollments,
      and(
        eq(enrollments.courseId, courses.id),
        eq(enrollments.userId, lessonProgress.userId)
      )
    )
    .where(published)
    .groupBy(lessons.id)
    .orderBy(modules.position, modules.id, lessons.position, lessons.id)
    .all();

  const lessonsByCourse = new Map<
    number,
    Omit<(typeof lessonCounts)[number], "courseId">[]
  >();
  for (const { courseId, ...lesson } of lessonCounts) {
    const list = lessonsByCourse.get(courseId) ?? [];
    list.push(lesson);
    lessonsByCourse.set(courseId, list);
  }

  return db
    .with(curriculum)
    .select({
      courseId: courses.id,
      title: courses.title,
      lessonCount: sql<number>`coalesce(${totals.lessonCount}, 0)`,
      enrollmentCount: countDistinct(enrollments.userId),
      completedLearnerCount: sql<number>`count(distinct ${enrollments.userId})
        filter (where ${progress.completedLessons} = ${totals.lessonCount})`,
    })
    .from(courses)
    .leftJoin(enrollments, eq(enrollments.courseId, courses.id))
    .leftJoin(totals, eq(totals.courseId, courses.id))
    .leftJoin(
      progress,
      and(
        eq(progress.courseId, courses.id),
        eq(progress.userId, enrollments.userId)
      )
    )
    .where(published)
    .groupBy(courses.id)
    .all()
    .map((course) => ({
      ...course,
      lessons: lessonsByCourse.get(course.courseId) ?? [],
      completionRate:
        course.lessonCount > 0 && course.enrollmentCount > 0
          ? course.completedLearnerCount / course.enrollmentCount
          : null,
    }))
    .sort(
      (a, b) =>
        b.enrollmentCount - a.enrollmentCount || a.title.localeCompare(b.title)
    );
}

export function findEnrollment(userId: number, courseId: number) {
  return db
    .select()
    .from(enrollments)
    .where(
      and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId))
    )
    .get();
}

export function isUserEnrolled(userId: number, courseId: number) {
  return !!findEnrollment(userId, courseId);
}

export function enrollUser(
  userId: number,
  courseId: number,
  sendEmail: boolean,
  skipValidation: boolean
) {
  if (!skipValidation) {
    // Check if already enrolled
    const existing = findEnrollment(userId, courseId);
    if (existing) {
      throw new Error("User is already enrolled in this course");
    }

    // Check that the course exists
    const course = db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .get();
    if (!course) {
      throw new Error("Course not found");
    }
  }

  const enrollment = db
    .insert(enrollments)
    .values({ userId, courseId })
    .returning()
    .get();

  // sendEmail parameter accepted but not implemented (no email service — PRD out of scope)
  if (sendEmail) {
    // Would send welcome email here
  }

  return enrollment;
}

export function unenrollUser(userId: number, courseId: number) {
  const existing = findEnrollment(userId, courseId);
  if (!existing) {
    throw new Error("User is not enrolled in this course");
  }

  return db
    .delete(enrollments)
    .where(
      and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId))
    )
    .returning()
    .get();
}

export function markEnrollmentComplete(userId: number, courseId: number) {
  return db
    .update(enrollments)
    .set({ completedAt: new Date().toISOString() })
    .where(
      and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId))
    )
    .returning()
    .get();
}

export function getUserEnrolledCourses(userId: number) {
  return db
    .select({
      enrollmentId: enrollments.id,
      courseId: enrollments.courseId,
      enrolledAt: enrollments.enrolledAt,
      completedAt: enrollments.completedAt,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      courseDescription: courses.description,
      coverImageUrl: courses.coverImageUrl,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(eq(enrollments.userId, userId))
    .all();
}

export function getCourseEnrolledStudents(courseId: number) {
  return db
    .select({
      enrollmentId: enrollments.id,
      userId: enrollments.userId,
      enrolledAt: enrollments.enrolledAt,
      completedAt: enrollments.completedAt,
    })
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId))
    .all();
}
