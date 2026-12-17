import { useState } from "react";
import { data, isRouteErrorResponse, Link } from "react-router";
import type { Route } from "./+types/dashboard";
import { UserRole } from "~/db/schema";
import {
  getPublishedCourseAnalytics,
  getUserEnrolledCourses,
} from "~/services/enrollmentService";
import { getUserById } from "~/services/userService";
import {
  calculateProgress,
  getCompletedLessonCount,
  getTotalLessonCount,
  getNextIncompleteLesson,
} from "~/services/progressService";
import { getCurrentUserId } from "~/lib/session";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import {
  AlertTriangle,
  ArrowDown,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  PlayCircle,
} from "lucide-react";
import { CourseImage } from "~/components/course-image";

export function meta() {
  return [
    { title: "Dashboard — Cadence" },
    { name: "description", content: "Your enrolled courses and progress" },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  const currentUserId = await getCurrentUserId(request);

  if (!currentUserId) {
    throw data("Select a user from the DevUI panel to view your dashboard.", {
      status: 401,
    });
  }

  const enrolledCourses = getUserEnrolledCourses(currentUserId);

  const coursesWithProgress = enrolledCourses.map((enrollment) => {
    const progress = calculateProgress(
      currentUserId,
      enrollment.courseId,
      false,
      false
    );
    const completedLessons = getCompletedLessonCount(
      currentUserId,
      enrollment.courseId
    );
    const totalLessons = getTotalLessonCount(enrollment.courseId);
    const nextLesson = getNextIncompleteLesson(
      currentUserId,
      enrollment.courseId
    );
    const isCompleted = enrollment.completedAt !== null;

    return {
      ...enrollment,
      progress,
      completedLessons,
      totalLessons,
      nextLessonId: nextLesson?.id ?? null,
      isCompleted,
    };
  });

  const completedCourses = coursesWithProgress.filter((c) => c.isCompleted);
  const inProgressCourses = coursesWithProgress.filter((c) => !c.isCompleted);

  const user = getUserById(currentUserId);
  return {
    inProgressCourses,
    completedCourses,
    ...(user?.role === UserRole.Instructor
      ? { courseAnalytics: getPublishedCourseAnalytics(user.id) }
      : {}),
  };
}

function DashboardCardSkeleton() {
  return (
    <Card className="flex flex-col">
      <Skeleton className="aspect-video rounded-b-none rounded-t-lg" />
      <CardHeader>
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
      </CardHeader>
      <CardContent className="flex-1">
        <div className="mb-2 flex items-center justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-10" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
      </CardContent>
      <CardFooter>
        <Skeleton className="h-10 w-full" />
      </CardFooter>
    </Card>
  );
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <div className="mb-8">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="mt-2 h-5 w-64" />
      </div>
      <Skeleton className="mb-4 h-6 w-32" />
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <DashboardCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

function EmptySection({
  message,
  to,
  action,
}: {
  message: string;
  to: string;
  action: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" asChild>
        <Link to={to}>{action}</Link>
      </Button>
    </div>
  );
}

type CourseSummary = ReturnType<typeof getPublishedCourseAnalytics>[number];

const courseMetrics = [
  {
    label: "Current enrollments",
    value: (course: CourseSummary) => course.enrollmentCount,
  },
  {
    label: "Completed all lessons",
    value: (course: CourseSummary) => course.completedLearnerCount,
  },
  {
    label: "Completion rate",
    value: ({ lessonCount, completionRate }: CourseSummary) => {
      if (lessonCount === 0) return "No lessons yet";
      if (completionRate === null) return "No learners enrolled";
      const percent = Math.round(completionRate * 100);
      if (percent === 0 && completionRate > 0) return "<1%";
      if (percent === 100 && completionRate < 1) return ">99%";
      return `${percent}%`;
    },
  },
];

function byCompletionRate(a: CourseSummary, b: CourseSummary) {
  if (a.completionRate === b.completionRate)
    return a.title.localeCompare(b.title);
  return (a.completionRate ?? Infinity) - (b.completionRate ?? Infinity);
}

function CourseAnalytics({ courses }: { courses: CourseSummary[] }) {
  const [sortBy, setSortBy] = useState("enrollments");
  const sortedCourses =
    sortBy === "completion" ? [...courses].sort(byCompletionRate) : courses;

  return (
    <section className="@container mb-10" aria-labelledby="analytics-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="analytics-heading" className="text-xl font-semibold">
          Course analytics
        </h2>
        {courses.length > 0 && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Sort by
            <select
              className="h-10 max-w-full rounded-md border border-input bg-background px-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
            >
              <option value="enrollments">Most enrollments</option>
              <option value="completion">Lowest completion rate</option>
            </select>
          </label>
        )}
      </div>
      {courses.length === 0 ? (
        <EmptySection
          message="No published courses yet"
          to="/instructor"
          action="My Courses"
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <table
            className="block w-full text-left text-sm @2xl:table"
            aria-labelledby="analytics-heading"
          >
            <thead className="hidden border-b bg-muted/50 text-muted-foreground @2xl:table-header-group">
              <tr>
                <th scope="col" className="px-5 py-3 font-medium">
                  Course
                </th>
                {courseMetrics.map(({ label }) => (
                  <th
                    key={label}
                    scope="col"
                    className="px-3 py-3 text-right font-medium text-balance"
                  >
                    {label}
                  </th>
                ))}
                <th scope="col" className="sr-only">
                  Roster
                </th>
              </tr>
            </thead>
            <tbody className="block divide-y @2xl:table-row-group">
              {sortedCourses.map((course) => (
                <tr
                  key={course.courseId}
                  className="grid gap-2 px-4 pt-4 pb-2 @2xl:table-row"
                >
                  <th
                    scope="row"
                    className="font-medium wrap-anywhere @2xl:px-5 @2xl:py-4"
                  >
                    {course.title}
                  </th>
                  {courseMetrics.map(({ label, value }) => (
                    <td
                      key={label}
                      className="flex justify-between gap-3 text-right tabular-nums @2xl:table-cell @2xl:px-3"
                    >
                      <span className="text-left text-muted-foreground @2xl:hidden">
                        {label}
                      </span>{" "}
                      {value(course)}
                    </td>
                  ))}
                  <td className="text-right @2xl:px-5">
                    <Link
                      to={`/instructor/${course.courseId}?tab=students`}
                      aria-label={`View students for ${course.title}`}
                      className="inline-flex min-h-10 items-center gap-1 font-medium whitespace-nowrap underline-offset-4 hover:underline"
                    >
                      View students
                      <ChevronRight className="size-4" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Dashboard({
  loaderData,
}: Pick<Route.ComponentProps, "loaderData">) {
  const { inProgressCourses, completedCourses, courseAnalytics } = loaderData;
  const learningCourses =
    inProgressCourses.length > 0 || completedCourses.length > 0 ? (
      <LearningCourses loaderData={loaderData} />
    ) : null;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      {/* Breadcrumb */}
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Dashboard</span>
      </nav>

      <header
        className={
          courseAnalytics
            ? "mb-8 flex flex-wrap items-center justify-between gap-3"
            : "mb-8"
        }
      >
        <h1 className="text-3xl font-bold">My Dashboard</h1>
        {courseAnalytics && learningCourses && (
          <Button variant="outline" asChild>
            <a href="#my-learning">
              Go to My learning
              <ArrowDown />
            </a>
          </Button>
        )}
        {!courseAnalytics && (
          <p className="mt-1 text-muted-foreground">
            Track your learning progress
          </p>
        )}
      </header>

      {courseAnalytics ? (
        <>
          <CourseAnalytics courses={courseAnalytics} />
          <section id="my-learning" className="scroll-mt-6" tabIndex={-1}>
            <h2 className="mb-4 text-xl font-semibold">My learning</h2>
            {learningCourses ?? (
              <EmptySection
                message="No enrolled courses"
                to="/courses"
                action="Browse Courses"
              />
            )}
          </section>
        </>
      ) : (
        (learningCourses ?? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <GraduationCap className="mb-4 size-12 text-muted-foreground/50" />
            <h2 className="text-lg font-medium">No enrolled courses</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Browse the catalog to find courses and start learning.
            </p>
            <Link to="/courses" className="mt-4">
              <Button>Browse Courses</Button>
            </Link>
          </div>
        ))
      )}
    </div>
  );
}

function LearningCourses({
  loaderData,
}: Pick<Route.ComponentProps, "loaderData">) {
  const { inProgressCourses, completedCourses, courseAnalytics } = loaderData;
  const Heading = courseAnalytics ? "h3" : "h2";
  const headingClass = courseAnalytics
    ? "mb-4 text-lg font-semibold"
    : "mb-4 text-xl font-semibold";

  return (
    <div className="space-y-8">
      {/* In Progress Courses */}
      {inProgressCourses.length > 0 && (
        <section>
          <Heading className={headingClass}>In Progress</Heading>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {inProgressCourses.map((course) => (
              <Card
                key={course.enrollmentId}
                className="flex flex-col overflow-hidden pt-0"
              >
                <Link
                  to={`/courses/${course.courseSlug}`}
                  className="aspect-video overflow-hidden"
                >
                  <CourseImage
                    src={course.coverImageUrl}
                    alt={course.courseTitle}
                    className="h-full w-full object-cover transition-transform hover:scale-105"
                  />
                </Link>
                <CardHeader>
                  <Link
                    to={`/courses/${course.courseSlug}`}
                    className="text-lg font-semibold leading-tight hover:text-primary"
                  >
                    {course.courseTitle}
                  </Link>
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {course.courseDescription}
                  </p>
                </CardHeader>
                <CardContent className="flex-1">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">
                      {course.completedLessons} / {course.totalLessons} lessons
                    </span>
                    <span className="font-medium">{course.progress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${course.progress}%` }}
                    />
                  </div>
                </CardContent>
                <CardFooter>
                  {course.nextLessonId ? (
                    <Link
                      to={`/courses/${course.courseSlug}/lessons/${course.nextLessonId}`}
                      className="w-full"
                    >
                      <Button className="w-full" variant="outline">
                        <PlayCircle className="mr-2 size-4" />
                        Continue Learning
                      </Button>
                    </Link>
                  ) : (
                    <Link
                      to={`/courses/${course.courseSlug}`}
                      className="w-full"
                    >
                      <Button className="w-full" variant="outline">
                        <BookOpen className="mr-2 size-4" />
                        View Course
                      </Button>
                    </Link>
                  )}
                </CardFooter>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Completed Courses */}
      {completedCourses.length > 0 && (
        <section>
          <Heading className={headingClass}>Completed</Heading>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {completedCourses.map((course) => (
              <Card
                key={course.enrollmentId}
                className="flex flex-col overflow-hidden pt-0"
              >
                <Link
                  to={`/courses/${course.courseSlug}`}
                  className="relative aspect-video overflow-hidden"
                >
                  <CourseImage
                    src={course.coverImageUrl}
                    alt={course.courseTitle}
                    className="h-full w-full object-cover transition-transform hover:scale-105"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                    <CheckCircle2 className="size-12 text-white" />
                  </div>
                </Link>
                <CardHeader>
                  <Link
                    to={`/courses/${course.courseSlug}`}
                    className="text-lg font-semibold leading-tight hover:text-primary"
                  >
                    {course.courseTitle}
                  </Link>
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {course.courseDescription}
                  </p>
                </CardHeader>
                <CardContent className="flex-1">
                  <div className="flex items-center gap-2 text-sm text-green-600">
                    <CheckCircle2 className="size-4" />
                    <span>Completed — {course.totalLessons} lessons</span>
                  </div>
                </CardContent>
                <CardFooter>
                  <Link to={`/courses/${course.courseSlug}`} className="w-full">
                    <Button className="w-full" variant="outline">
                      <BookOpen className="mr-2 size-4" />
                      Review Course
                    </Button>
                  </Link>
                </CardFooter>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your dashboard.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Link to="/courses">
            <Button variant="outline">Browse Courses</Button>
          </Link>
          <Link to="/">
            <Button>Go Home</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
