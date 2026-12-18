// @vitest-environment jsdom
import { eq } from "drizzle-orm";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, RouterContextProvider } from "react-router";
import {
  afterEach,
  assert,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import {
  courses,
  CourseStatus,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  simulatedPayouts,
  UserRole,
  users,
} from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";
import { redeemCoupon } from "~/services/couponService";
import { unenrollUser } from "~/services/enrollmentService";
import { createPurchase, createTeamPurchase } from "~/services/purchaseService";
import {
  markLessonComplete,
  markLessonInProgress,
} from "~/services/progressService";
import { createTestDb, seedBaseData } from "~/test/setup";
import { seed } from "../../scripts/seed";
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

async function mountDashboard(userId: number) {
  const dashboard = await loadDashboard(userId);
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onTestFinished(async () => {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  });
  await act(() =>
    root.render(
      <MemoryRouter>
        <Dashboard loaderData={dashboard} />
      </MemoryRouter>
    )
  );
  return container;
}

function lessonProgressButton(page: HTMLElement, courseTitle: string) {
  const button = [...page.querySelectorAll("button")].find(
    (button) =>
      button.getAttribute("aria-label") ===
      `View lesson progress for ${courseTitle}`
  );
  assert(button, `Missing lesson progress button for ${courseTitle}`);
  return button;
}

function addUser(name: string, role: UserRole) {
  return testDb
    .insert(users)
    .values({ name, email: `${name.toLowerCase()}@example.com`, role })
    .returning()
    .get();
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

function addModuleWithLesson(
  courseId: number,
  modulePosition = 1,
  title = "Lesson"
) {
  const module = testDb
    .insert(modules)
    .values({ courseId, title: "Module", position: modulePosition })
    .returning()
    .get();
  return testDb
    .insert(lessons)
    .values({ moduleId: module.id, title, position: 1 })
    .returning()
    .get();
}

it("rounds the instructor's 80% share of each discounted checkout before adding them", async () => {
  const { instructor, course, user } = base;
  const peer = addUser("Peer", UserRole.Student);
  testDb
    .update(courses)
    .set({ price: 5004 })
    .where(eq(courses.id, course.id))
    .run();
  createPurchase(user.id, course.id, 2502, "IN");
  createPurchase(peer.id, course.id, 2502, "IN");

  // Two $20.02 shares. Rounding once on the combined sales would give $40.03.
  expect((await loadDashboard(instructor.id)).simulatedEarnings).toEqual({
    awaitingPayoutCents: 4004,
    paidToDateCents: 0,
  });
});

it("subtracts each instructor's own completed payouts and adds new sales to their unpaid balance", async () => {
  const { instructor, course, user } = base;
  const other = addUser("Morgan", UserRole.Instructor);
  const design = addCourse("Design", other.id);
  createPurchase(user.id, course.id, 2000, "US");
  createPurchase(instructor.id, design.id, 5000, "US");
  testDb
    .insert(simulatedPayouts)
    .values([
      { instructorId: instructor.id, amountCents: 300, paidAt: "2026-10-01" },
      { instructorId: instructor.id, amountCents: 500, paidAt: "2026-11-01" },
      { instructorId: other.id, amountCents: 1200, paidAt: "2026-11-01" },
    ])
    .run();

  expect((await loadDashboard(instructor.id)).simulatedEarnings).toEqual({
    awaitingPayoutCents: 800,
    paidToDateCents: 800,
  });
  const peer = addUser("Peer", UserRole.Student);
  createPurchase(peer.id, course.id, 2000, "US");
  expect((await loadDashboard(instructor.id)).simulatedEarnings).toEqual({
    awaitingPayoutCents: 2400,
    paidToDateCents: 800,
  });
  expect((await loadDashboard(other.id)).simulatedEarnings).toEqual({
    awaitingPayoutCents: 2800,
    paidToDateCents: 1200,
  });
});

function earningsCards(page: DocumentFragment) {
  return [...page.querySelectorAll("dt")].map((label) => [
    label.textContent,
    label.nextElementSibling?.textContent,
  ]);
}

it("shows the full team order once above the course comparison, even after a seat is redeemed", async () => {
  const { instructor, course, user } = base;
  const buyer = addUser("Buyer", UserRole.Student);
  const { coupons } = createTeamPurchase(buyer.id, course.id, 7506, "IN", 3);

  const before = await loadDashboard(instructor.id);
  const page = renderDashboard(before);
  expect(page.textContent).toMatch(/Simulated earnings.*Test Course/);
  const balances = [
    ["Awaiting payout", "$60.05"],
    ["Paid to date", "$0.00"],
  ];
  expect(earningsCards(page)).toEqual(balances);
  expect(before.courseAnalytics?.[0].enrollmentCount).toBe(0);

  expect(redeemCoupon(coupons[0].code, user.id, "IN").ok).toBe(true);
  const after = await loadDashboard(instructor.id);
  expect(after.courseAnalytics?.[0].enrollmentCount).toBe(1);
  expect(earningsCards(renderDashboard(after))).toEqual(balances);
});

it("keeps earnings alongside the empty comparison after archiving the only course", async () => {
  const { instructor, course, user } = base;
  createPurchase(user.id, course.id, 4999, "US");
  testDb
    .insert(simulatedPayouts)
    .values({
      instructorId: instructor.id,
      amountCents: 1000,
      paidAt: "2026-11-01",
    })
    .run();
  testDb
    .update(courses)
    .set({ status: CourseStatus.Archived })
    .where(eq(courses.id, course.id))
    .run();

  const page = renderDashboard(await loadDashboard(instructor.id));
  expect(page.textContent).toMatch(
    /Simulated earnings.*No published courses yet/
  );
  expect(earningsCards(page)).toEqual([
    ["Awaiting payout", "$29.99"],
    ["Paid to date", "$10.00"],
  ]);
});

it("seeds repeatable earnings with money both paid and awaiting payout", async () => {
  async function seededBalances() {
    seed(testDb);
    const instructors = testDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, UserRole.Instructor))
      .orderBy(users.email)
      .all();
    return Promise.all(
      instructors.map(async ({ id }) => {
        const { simulatedEarnings } = await loadDashboard(id);
        assert(simulatedEarnings);
        expect(simulatedEarnings.awaitingPayoutCents).toBeGreaterThanOrEqual(0);
        return simulatedEarnings;
      })
    );
  }

  const balances = await seededBalances();
  expect(
    balances.some(
      ({ paidToDateCents, awaitingPayoutCents }) =>
        paidToDateCents > 0 && awaitingPayoutCents > 0
    )
  ).toBe(true);
  expect(await seededBalances()).toEqual(balances);
});

it("counts each learner who completed every current lesson once", async () => {
  const { instructor, user, course } = base;
  const graduate = addUser("Graduate", UserRole.Student);
  const first = addModuleWithLesson(course.id);
  const second = addModuleWithLesson(course.id, 2);
  testDb
    .insert(enrollments)
    .values([
      { userId: user.id, courseId: course.id },
      { userId: graduate.id, courseId: course.id },
      { userId: graduate.id, courseId: course.id },
    ])
    .run();
  const { Completed, InProgress } = LessonProgressStatus;
  testDb
    .insert(lessonProgress)
    .values([
      { userId: user.id, lessonId: first.id, status: Completed },
      { userId: user.id, lessonId: first.id, status: Completed },
      { userId: user.id, lessonId: second.id, status: InProgress },
      { userId: graduate.id, lessonId: first.id, status: Completed },
      { userId: graduate.id, lessonId: second.id, status: Completed },
    ])
    .run();

  expect((await loadDashboard(instructor.id)).courseAnalytics).toMatchObject([
    {
      courseId: course.id,
      enrollmentCount: 2,
      completedLearnerCount: 1,
      completionRate: 0.5,
    },
  ]);
});

it("updates the displayed completion figures as the curriculum and cohort change", async () => {
  const { instructor, user, course } = base;
  const peer = addUser("Peer", UserRole.Student);
  const first = addModuleWithLesson(course.id);
  testDb
    .insert(enrollments)
    .values([
      { userId: user.id, courseId: course.id, completedAt: "2026-10-01" },
      { userId: peer.id, courseId: course.id },
    ])
    .run();
  markLessonComplete(user.id, first.id);

  async function figures() {
    const page = renderDashboard(await loadDashboard(instructor.id));
    const row = page.querySelector("tbody tr");
    assert(row);
    return [...row.querySelectorAll("td")]
      .slice(0, 3)
      .map((cell) => cell.textContent);
  }

  const oneOfTwoComplete = [
    "Current enrollments 2",
    "Completed all lessons 1",
    "Completion rate 50%",
  ];
  expect(await figures()).toEqual(oneOfTwoComplete);
  const next = addModuleWithLesson(course.id, 2);
  expect(await figures()).toEqual([
    "Current enrollments 2",
    "Completed all lessons 0",
    "Completion rate 0%",
  ]);
  markLessonComplete(user.id, next.id);
  expect(await figures()).toEqual(oneOfTwoComplete);
  unenrollUser(user.id, course.id);
  expect(await figures()).toEqual([
    "Current enrollments 1",
    "Completed all lessons 0",
    "Completion rate 0%",
  ]);
});

it("reserves 0% and 100% for courses with no completions or all learners complete", async () => {
  const { instructor, course } = base;
  const nearlyFinished = addCourse("Writing", instructor.id);
  const first = addModuleWithLesson(course.id);
  const second = addModuleWithLesson(nearlyFinished.id);
  for (let index = 0; index < 201; index++) {
    const { id: userId } = addUser(`Learner${index}`, UserRole.Student);
    testDb
      .insert(enrollments)
      .values([
        { userId, courseId: course.id },
        { userId, courseId: nearlyFinished.id },
      ])
      .run();
    markLessonComplete(userId, index === 0 ? first.id : second.id);
  }

  const page = renderDashboard(await loadDashboard(instructor.id));
  const rows = page.querySelectorAll("tbody tr");
  expect(rows[0].textContent).toContain("Completion rate <1%");
  expect(rows[1].textContent).toContain("Completion rate >99%");
});

it("explains unavailable rates, checking for lessons before enrollments", async () => {
  const { instructor, course, user } = base;
  const empty = addCourse("Empty", instructor.id);
  const unstarted = addCourse("Unstarted", instructor.id);
  addModuleWithLesson(unstarted.id);
  testDb
    .insert(enrollments)
    .values({ userId: user.id, courseId: course.id })
    .run();

  const dashboard = await loadDashboard(instructor.id);
  expect(dashboard.courseAnalytics).toMatchObject([
    {
      courseId: course.id,
      enrollmentCount: 1,
      completedLearnerCount: 0,
      completionRate: null,
    },
    {
      courseId: empty.id,
      enrollmentCount: 0,
      completedLearnerCount: 0,
      completionRate: null,
    },
    {
      courseId: unstarted.id,
      enrollmentCount: 0,
      completedLearnerCount: 0,
      completionRate: null,
    },
  ]);
  const rows = renderDashboard(dashboard).querySelectorAll("tbody tr");
  expect(rows[0].textContent).toContain("No lessons yet");
  expect(rows[1].textContent).toContain("No lessons yet");
  expect(rows[2].textContent).toContain("No learners enrolled");
});

it("shows each instructor only their published courses, even when learning from another instructor", async () => {
  const { instructor, course } = base;
  const other = addUser("Morgan", UserRole.Instructor);
  const otherCourse = addCourse("Design", other.id);
  const draft = addCourse("Draft", instructor.id, CourseStatus.Draft);
  const archived = addCourse("Archived", instructor.id, CourseStatus.Archived);
  const learner = base.user;
  for (const { id, title } of [course, draft, archived, otherCourse]) {
    testDb
      .insert(enrollments)
      .values({ userId: learner.id, courseId: id })
      .run();
    const lesson = addModuleWithLesson(id, 1, `${title} introduction`);
    if (id !== course.id) markLessonComplete(learner.id, lesson.id);
  }
  testDb
    .insert(enrollments)
    .values({ userId: instructor.id, courseId: otherCourse.id })
    .run();

  const dashboard = await loadDashboard(instructor.id);
  expect(dashboard.courseAnalytics).toEqual([
    {
      courseId: course.id,
      title: "Test Course",
      enrollmentCount: 1,
      lessonCount: 1,
      completedLearnerCount: 0,
      completionRate: 0,
      lessons: [
        {
          lessonId: expect.any(Number),
          title: "Test Course introduction",
          reached: 0,
          completed: 0,
        },
      ],
    },
  ]);
  expect(dashboard.inProgressCourses).toMatchObject([
    { courseId: otherCourse.id, courseTitle: "Design" },
  ]);
  expect((await loadDashboard(other.id)).courseAnalytics).toEqual([
    {
      courseId: otherCourse.id,
      title: "Design",
      enrollmentCount: 2,
      lessonCount: 1,
      completedLearnerCount: 1,
      completionRate: 0.5,
      lessons: [
        {
          lessonId: expect.any(Number),
          title: "Design introduction",
          reached: 1,
          completed: 1,
        },
      ],
    },
  ]);
});

it("counts each current learner once per lesson, excluding those who have not started or have unenrolled", async () => {
  const { instructor, course, user } = base;
  const otherCourse = addCourse("Art", instructor.id);
  const graduate = addUser("Graduate", UserRole.Student);
  const newcomer = addUser("Newcomer", UserRole.Student);
  const lesson = addModuleWithLesson(course.id);
  testDb
    .insert(enrollments)
    .values([
      { courseId: course.id, userId: user.id },
      { courseId: course.id, userId: graduate.id },
      { courseId: course.id, userId: graduate.id },
      { courseId: course.id, userId: newcomer.id },
      { courseId: otherCourse.id, userId: graduate.id },
    ])
    .run();
  const { NotStarted, InProgress, Completed } = LessonProgressStatus;
  testDb
    .insert(lessonProgress)
    .values([
      { lessonId: lesson.id, userId: user.id, status: InProgress },
      { lessonId: lesson.id, userId: user.id, status: InProgress },
      { lessonId: lesson.id, userId: graduate.id, status: InProgress },
      { lessonId: lesson.id, userId: graduate.id, status: Completed },
      { lessonId: lesson.id, userId: graduate.id, status: Completed },
      { lessonId: lesson.id, userId: newcomer.id, status: NotStarted },
    ])
    .run();

  async function progress() {
    const { courseAnalytics } = await loadDashboard(instructor.id);
    return courseAnalytics?.find((c) => c.courseId === course.id)?.lessons;
  }

  expect(await progress()).toMatchObject([{ reached: 2, completed: 1 }]);
  unenrollUser(graduate.id, course.id);
  expect(await progress()).toMatchObject([{ reached: 1, completed: 0 }]);
  unenrollUser(user.id, course.id);
  expect(await progress()).toMatchObject([{ reached: 0, completed: 0 }]);
});

it("lists every lesson in current module and lesson order even without enrollments", async () => {
  const { instructor, course } = base;
  const last = addModuleWithLesson(course.id, 2, "Publish");
  const first = addModuleWithLesson(course.id, 1, "Outline");
  testDb
    .insert(lessons)
    .values({ moduleId: first.moduleId, title: "Draft", position: 2 })
    .run();

  async function titles() {
    const { courseAnalytics } = await loadDashboard(instructor.id);
    return courseAnalytics?.[0].lessons.map((lesson) => lesson.title);
  }

  expect(await titles()).toEqual(["Outline", "Draft", "Publish"]);
  testDb
    .update(modules)
    .set({ position: 0 })
    .where(eq(modules.id, last.moduleId))
    .run();
  testDb
    .update(lessons)
    .set({ position: 3 })
    .where(eq(lessons.id, first.id))
    .run();
  expect(await titles()).toEqual(["Publish", "Draft", "Outline"]);
});

it("expands and collapses one course's lesson progress using reached learners as the denominator", async () => {
  const { instructor, course, user } = base;
  const peer = addUser("Peer", UserRole.Student);
  const newcomer = addUser("Newcomer", UserRole.Student);
  const other = addCourse("Design", instructor.id);
  addModuleWithLesson(other.id, 1, "Typography");
  const lesson = addModuleWithLesson(course.id, 1, "Getting started");
  testDb
    .insert(enrollments)
    .values(
      [user, peer, newcomer].map(({ id }) => ({
        courseId: course.id,
        userId: id,
      }))
    )
    .run();
  markLessonComplete(user.id, lesson.id);
  markLessonInProgress(peer.id, lesson.id);

  const page = await mountDashboard(instructor.id);
  const toggle = lessonProgressButton(page, course.title);
  expect(toggle.textContent).toContain("View lesson progress");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(page.textContent).not.toContain("Getting started");

  await act(() => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const details = toggle.closest("tr")?.nextElementSibling;
  assert(details);
  expect(details.textContent).toContain("Getting started");
  expect(details.textContent).toContain("Reached 2");
  expect(details.textContent).toContain("Completed 1");
  expect(details.textContent).toContain("Still in progress 1 of 2 (50%)");
  expect(page.textContent).not.toContain("Typography");

  await act(() => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(page.textContent).not.toContain("Getting started");
});

it("distinguishes zero reach from full completion in the expanded curriculum", async () => {
  const { instructor, course, user } = base;
  addModuleWithLesson(course.id, 2, "Final project");
  const first = addModuleWithLesson(course.id, 1, "Welcome");
  testDb
    .insert(enrollments)
    .values({ courseId: course.id, userId: user.id })
    .run();
  markLessonComplete(user.id, first.id);

  const page = await mountDashboard(instructor.id);
  await act(() => lessonProgressButton(page, course.title).click());
  const [welcome, project] = page.querySelectorAll("ol[aria-label] li");
  expect(welcome.textContent).toContain("Welcome");
  expect(welcome.textContent).toContain("Reached 1");
  expect(welcome.textContent).toContain("Completed 1");
  expect(welcome.textContent).toContain("0 of 1 (0% still in progress)");
  expect(project.textContent).toContain("Final project");
  expect(project.textContent).toContain("Reached 0");
  expect(project.textContent).toContain("Completed 0");
  expect(project.textContent).toContain("Still in progress 0");
  expect(project.textContent).toContain("No learners reached this lesson");
  expect(project.textContent).not.toContain("%");
});

it("explains an empty curriculum when expanding a course without lessons", async () => {
  const page = await mountDashboard(base.instructor.id);
  const toggle = lessonProgressButton(page, base.course.title);
  await act(() => toggle.click());
  expect(toggle.closest("tr")?.nextElementSibling?.textContent).toBe(
    "No lessons yet"
  );
});

it("counts distinct current learners per course, including those who completed it", async () => {
  const { user, instructor, course } = base;
  const graduate = addUser("Graduate", UserRole.Student);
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
  expect(await loadDashboard(user.id)).toEqual({
    inProgressCourses: [],
    completedCourses: [],
  });
  expect((await loadDashboard(graduate.id)).completedCourses).toMatchObject([
    { courseId: course.id },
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

it("switches from most enrollments to lowest completion rate with unavailable rates last and back", async () => {
  const { instructor, course, user } = base;
  const peer = addUser("Peer", UserRole.Student);
  const art = addCourse("Art", instructor.id);
  const writing = addCourse("Writing", instructor.id);
  const design = addCourse("Design", instructor.id);
  const noLessons = addCourse("Visual design", instructor.id);
  const noLearners = addCourse("Basics", instructor.id);
  addModuleWithLesson(art.id);
  addModuleWithLesson(writing.id);
  addModuleWithLesson(noLearners.id);
  testDb
    .insert(enrollments)
    .values([
      { courseId: course.id, userId: user.id },
      { courseId: course.id, userId: peer.id },
      { courseId: art.id, userId: user.id },
      { courseId: writing.id, userId: user.id },
      { courseId: writing.id, userId: peer.id },
      { courseId: design.id, userId: user.id },
      { courseId: noLessons.id, userId: peer.id },
    ])
    .run();
  markLessonComplete(user.id, addModuleWithLesson(course.id).id);
  markLessonComplete(user.id, addModuleWithLesson(design.id).id);

  const container = await mountDashboard(instructor.id);
  const sort = container.querySelector("select");
  assert(sort);
  const titles = () =>
    [...container.querySelectorAll("tbody th")].map((cell) => cell.textContent);
  const byEnrollment = [
    "Test Course",
    "Writing",
    "Art",
    "Design",
    "Visual design",
    "Basics",
  ];
  expect(titles()).toEqual(byEnrollment);
  expect(sort.selectedOptions[0].textContent).toBe("Most enrollments");

  const selectOrder = async (label: string) => {
    const option = [...sort.options].find(
      (option) => option.textContent === label
    );
    assert(option);
    await act(() => {
      sort.value = option.value;
      sort.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await selectOrder("Lowest completion rate");
  expect(titles()).toEqual([
    "Art",
    "Writing",
    "Test Course",
    "Design",
    "Basics",
    "Visual design",
  ]);
  await selectOrder("Most enrollments");
  expect(titles()).toEqual(byEnrollment);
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
    const account = addUser(role, role);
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
    expect(page.querySelector("h2")?.textContent).toBe("In Progress");
    expect(page.textContent).toContain("Test Course");
    expect(page.textContent).not.toContain("Course analytics");
    expect(page.textContent).not.toContain("Simulated earnings");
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
  const viewer = addUser("Alex", UserRole.Instructor);
  const lesson = addModuleWithLesson(course.id);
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
  expect(earningsCards(page)).toEqual([
    ["Awaiting payout", "$0.00"],
    ["Paid to date", "$0.00"],
  ]);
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
