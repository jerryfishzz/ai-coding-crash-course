# Write Great Specs with This Skill

Can you check which course Sarah Chen is enrolled in?

---

I found an issue that instructors don't have a dashboard side menu, which seems to be missing from the original repo. When an instructor clicks the dashboard navigation on the home page, it will bring them to the dashboard page, but the side menu shows My courses. It will be good to also add the dashboard side menu for instructors.

Can you check if what I said is correct? If it is, show me a plan to solve it.

---

I wanna create an instructor analytics dashboard feature

---

What are "course totals" and "Students roster"?

---

For Q6, I think we should show this analytics in Dashboard, instead of in My courses, because it is the most straightforward place for instructors to access it. Normally an instructor is rarely enrolled in courses provided in this platform, but we can't exclude this possibility. So we will show their enrolled courses under dashboard. But for an instructor, the most important feature on dashboard is the analytics related to their courses. So we need to figure out a way that can show both features properly on the dashboard.

For rest of questions, yes.

---

Besides those features we talked about in the analytics on instructor's courses, I also want to include the following points:

- How much they're earning on the platform
- Lesson drop-off points

---

For Q1, it should show what instructors are owed or have received.

For Q2, yes.

---

Sorry before I answer those questions you just raised, I want to clarify one thing: in question one, you said "show what instructors are owed or have received". I didn't notice the word "owed" before. So in your later questions like Q3 and Q4, you both talked about owed. But how can an instructor owe money on this platform? They are typically the ones receiving payments, not making them.

---

For Q8, this Cadence is a learning project on AI. It doesn't need to have a real access to financial transactions or actual payments. What we need to do is simulate the financial data for instructors, showing what they are owed or have received based on the platform's internal calculations. Probably we need to create a mock data generator for this purpose so there will be enough data to display on the dashboard.

---

Mostly. Still have some details to ask:

- Since we add new items on analytics, do you have a plan to show them with proper UIs?
- For payments, does the current data structure support the analytics we want to show? Do you need to create new fields or tables to store the simulated financial data?

## Issues

**done** Instructors don't have dashboard side menu. I think this is absent from the original repo since I saw the video either doesn't show it.
