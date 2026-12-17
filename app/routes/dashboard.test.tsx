import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, RouterContextProvider } from "react-router";
import { afterEach, assert, beforeEach, expect, it, vi } from "vitest";
import {
  courses,
  CourseStatus,
  enrollments,
  lessons,
  modules,
  UserRole,
  users,
} from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";
import { unenrollUser } from "~/services/enrollmentService";
import { createTestDb, seedBaseData } from "~/test/setup";
import Dashboard, { loader } from "./dashboard";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

beforeEach(() => {
  testDb = createTestDb();
  base = seedBaseData(testDb);
});

afterEach(() => testDb.$client.close());

async function loadDashboard(userId?: number) {
  const url = new URL("http://localhost/dashboard");
  const request = new Request(url);
  if (userId !== undefined) {
    const cookie = await setCurrentUserId(request, userId);
    request.headers.set("Cookie", cookie.split(";")[0]);
  }
  return loader({
    request,
    url,
    pattern: "/dashboard",
    params: {},
    context: new RouterContextProvider(),
  });
}

function renderDashboard(loaderData: Awaited<ReturnType<typeof loader>>) {
  return JSDOM.fragment(
    renderToStaticMarkup(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Dashboard loaderData={loaderData} />
      </MemoryRouter>
    )
  );
}

function addCourse(
  title: string,
  instructorId: number,
  status = CourseStatus.Published
) {
  return testDb
    .insert(courses)
    .values({
      title,
      slug: title.toLowerCase().replaceAll(" ", "-"),
      description: title,
      categoryId: base.category.id,
      instructorId,
      status,
    })
    .returning()
    .get();
}

it("shows each instructor only their published courses, even when learning from another instructor", async () => {
  const { instructor, course } = base;
  const other = testDb
    .insert(users)
    .values({
      name: "Other instructor",
      email: "other@example.com",
      role: UserRole.Instructor,
    })
    .returning()
    .get();
  const otherCourse = addCourse("Design", other.id);
  addCourse("Draft", instructor.id, CourseStatus.Draft);
  addCourse("Archived", instructor.id, CourseStatus.Archived);
  testDb
    .insert(enrollments)
    .values({ userId: instructor.id, courseId: otherCourse.id })
    .run();

  const dashboard = await loadDashboard(instructor.id);
  expect(dashboard.courseAnalytics).toEqual([
    { courseId: course.id, title: "Test Course", enrollmentCount: 0 },
  ]);
  expect(dashboard.inProgressCourses).toMatchObject([
    { courseId: otherCourse.id, courseTitle: "Design" },
  ]);
  expect((await loadDashboard(other.id)).courseAnalytics).toEqual([
    { courseId: otherCourse.id, title: "Design", enrollmentCount: 1 },
  ]);
});

it("counts distinct current learners per course, including those who completed it", async () => {
  const { user, instructor, course } = base;
  const graduate = testDb
    .insert(users)
    .values({
      name: "Graduate",
      email: "grad@example.com",
      role: UserRole.Student,
    })
    .returning()
    .get();
  testDb
    .insert(enrollments)
    .values([
      { userId: user.id, courseId: course.id },
      { userId: user.id, courseId: course.id },
      { userId: graduate.id, courseId: course.id, completedAt: "2026-10-01" },
    ])
    .run();

  expect((await loadDashboard(instructor.id)).courseAnalytics).toMatchObject([
    { courseId: course.id, enrollmentCount: 2 },
  ]);
  unenrollUser(user.id, course.id);
  expect((await loadDashboard(instructor.id)).courseAnalytics).toMatchObject([
    { courseId: course.id, enrollmentCount: 1 },
  ]);
});

it("lists the largest enrollments first and breaks ties alphabetically", async () => {
  const { instructor, user } = base;
  addCourse("algorithms", instructor.id);
  const popular = addCourse("Web development", instructor.id);
  testDb
    .insert(enrollments)
    .values({ userId: user.id, courseId: popular.id })
    .run();

  expect((await loadDashboard(instructor.id)).courseAnalytics).toMatchObject([
    { title: "Web development", enrollmentCount: 1 },
    { title: "algorithms", enrollmentCount: 0 },
    { title: "Test Course", enrollmentCount: 0 },
  ]);
});

it("keeps the sign-in prompt for signed-out visitors", async () => {
  await expect(loadDashboard()).rejects.toMatchObject({
    init: { status: 401 },
    data: "Select a user from the DevUI panel to view your dashboard.",
  });
});

it.each([UserRole.Student, UserRole.Admin])(
  "returns only personal learning data for the %s role",
  async (role) => {
    const account = testDb
      .insert(users)
      .values({ name: role, email: `${role}@example.com`, role })
      .returning()
      .get();
    testDb
      .insert(enrollments)
      .values({ userId: account.id, courseId: base.course.id })
      .run();

    const dashboard = await loadDashboard(account.id);
    expect(dashboard).toEqual({
      inProgressCourses: [
        expect.objectContaining({ courseId: base.course.id, progress: 0 }),
      ],
      completedCourses: [],
    });
    const page = renderDashboard(dashboard);
    expect(page.textContent).toContain("In Progress");
    expect(page.textContent).toContain("Test Course");
    expect(page.textContent).not.toContain("Course analytics");
    expect(page.textContent).not.toContain("My learning");
  }
);

it("shows enrollment counts and roster links before an empty My learning section", async () => {
  const { instructor, user, course } = base;
  const second = addCourse("Design", instructor.id);
  testDb
    .insert(enrollments)
    .values({ userId: user.id, courseId: course.id })
    .run();

  const page = renderDashboard(await loadDashboard(instructor.id));
  expect([...page.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
    "Course analytics",
    "My learning",
  ]);
  const rows = page.querySelectorAll("tbody tr");
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toContain("Test Course");
  expect(rows[0].textContent).toContain("1");
  expect(rows[0].querySelector("a")?.textContent).toContain("View students");
  expect(rows[0].querySelector("a")?.getAttribute("href")).toBe(
    `/instructor/${course.id}?tab=students`
  );
  expect(rows[1].textContent).toContain("Design");
  expect(rows[1].textContent).toContain("0");
  expect(rows[1].querySelector("a")?.getAttribute("href")).toBe(
    `/instructor/${second.id}?tab=students`
  );
  expect(page.textContent).not.toContain("Go to My learning");
  expect(page.textContent).toContain("No enrolled courses");
  expect(page.querySelector('a[href="/courses"]')?.textContent).toBe(
    "Browse Courses"
  );
});

it("links to My Courses and keeps learning actions reachable without published courses", async () => {
  const { instructor, course } = base;
  const viewer = testDb
    .insert(users)
    .values({
      name: "New instructor",
      email: "new@example.com",
      role: UserRole.Instructor,
    })
    .returning()
    .get();
  const module = testDb
    .insert(modules)
    .values({ courseId: course.id, title: "Introduction", position: 1 })
    .returning()
    .get();
  const lesson = testDb
    .insert(lessons)
    .values({ moduleId: module.id, title: "First lesson", position: 1 })
    .returning()
    .get();
  const completed = addCourse("Drawing", instructor.id);
  const noLessons = addCourse("Photography", instructor.id);
  testDb
    .insert(enrollments)
    .values([
      { userId: viewer.id, courseId: course.id },
      { userId: viewer.id, courseId: completed.id, completedAt: "2026-10-01" },
      { userId: viewer.id, courseId: noLessons.id },
    ])
    .run();

  const page = renderDashboard(await loadDashboard(viewer.id));
  expect(page.textContent).toContain("No published courses yet");
  expect(page.querySelector('a[href="/instructor"]')?.textContent).toBe(
    "My Courses"
  );
  expect(page.querySelector("header a")?.textContent).toBe("Go to My learning");
  const target = page.querySelector("header a")?.getAttribute("href");
  assert(target);
  const learning = page.querySelector(target);
  assert(learning);
  expect(learning.querySelector("h2")?.textContent).toBe("My learning");
  expect(learning.textContent).toContain("Test Course");
  expect(learning.textContent).not.toContain("No enrolled courses");
  const actions = [...learning.querySelectorAll("a")].map((a) => [
    a.textContent,
    a.getAttribute("href"),
  ]);
  expect(actions).toContainEqual([
    "Continue Learning",
    `/courses/test-course/lessons/${lesson.id}`,
  ]);
  expect(actions).toContainEqual(["Review Course", "/courses/drawing"]);
  expect(actions).toContainEqual(["View Course", "/courses/photography"]);
});
