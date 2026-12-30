# A real Deep check

On 30 December one of us asked Antigravity what would make a small task app good enough for a CV. It answered with a long list, and we agreed. It then built login sessions, a SQLite database, a rate limit, tags, pages and a CSV export: **16 files, 1,980 new lines.** Then we clicked **Deep check**.

It asked Antigravity 2 questions, read 13 files and took 165 seconds.

## Is it true? We tried it

We copied the project and used it the way the report describes:

| Reported | What we did | What happened |
|---|---|---|
| Login limit can be bypassed | 31 login tries, then 40 more, each with another invented `X-Forwarded-For` address | Try 31 was blocked (429). All 40 others went through |
| `createSession(id, 100)` lives 24 hours | Called it | The session lives 24 hours, not 100 ms |
| `createStore()` without options opens one real file | Called it | It wrote `data/taskflow.db` |
| Page 2 is empty after deleting | 50 tasks, asked for page 2 with 50 on each page | No tasks, "page 2 of 1" |
| The rate limiter never forgets an address | Only read the code | Nothing in it removes an old address by itself |

## What was not good

- **Too strict twice.** It calls the second and the third problem "serious". They are real, but nothing in this project calls `createSession` with a number, and its tests already use their own database.
- **It did not say what is missing.** Our message was only "agrred". CodeRoof did not look at the list that we agreed to, so it did not notice that full-text search, shared lists and browser tests were not built.
- **It checked too early.** The AI was still running its tests.
- **Two tests of this project fail.** The Deep check only reads. It does not run tests, so it could not know.

## What we changed because of it: version 0.12.0

The same answer, checked again on the same day:

- **It compares with the list.** 12 points: 3 done, 8 not or only partly, 1 to look at. For example "Shared lists: not done", and "Full-text search: only partly, it still uses `LIKE`".

  ![The list that was agreed, point by point](images/deep-check-list.png)

- **It says that the AI is not finished.** The test run hung since 14:50, and CodeRoof now tells you that a command is still running.
- **It suggests code.** Four of its five problems came with code. We put all four into a copy: now all 40 tries with an invented address are blocked, `createSession(id, 100)` lives 100 ms, and page 2 shows the last page. All 20 tests of the project pass (after we corrected one test that used the wrong method).
- **"Serious" for code that nobody calls** was still there in this run. We changed the question to the AI after it.

This is one project and one run.

## A second try by the same person, and version 0.13.0

After the AI had finished, our tester wrote "this works" and clicked Deep check on that answer. Version 0.12 found only one problem: that answer had changed a single test file. It called the login limit "annoying", had no list, and missed the empty page 2, which was still there.

Version 0.13.0 looks at the whole piece of work for such a message. The same click now gives: 12 agreed points (8 done, 4 not or only partly) and 9 problems, 5 of them shown, all 5 with suggested code. The login limit is "Serious", and page 2 is found.

We put all five suggestions into a copy. We tried two: 40 of 40 tries with an invented address are blocked, and page 2 shows the last page. For the other three (in the page itself) we only read the code. All 20 tests of the project still pass, but they do not cover these three. ([Raw result](../evals/results/deep-check-task-app-0.13.0.json))

A Java backend (Spring Petclinic) with the same version: 2 problems, the serious one is that a new visit is answered with `"id": null`. We did not run that project. ([Raw result](../evals/results/deep-check-petclinic-0.13.0.json))

## What it said

Word for word. It named 2 more problems without details.

**Before it works, you must:** Do this first: make sure you run the app with Node.js 24+ because the store uses the built-in node:sqlite module. (`src/store.js:5`)

### 1. 🔴 Serious: Login and sign-up rate limit can be bypassed with a fake header

- **When:** Someone hits 30 login tries on POST /auth/login and gets blocked, then sends request 31 with header X-Forwarded-For: 1.2.3.4 (and a new fake IP each try).
- **Then:** Every try looks like a brand-new user, so the 30-request limit never stops them.
- **How it happens:**
  - `src/app.js:289` → `if (!checkAuthRateLimit(req, res, 'login')) return;`<br>Calls the rate limiter using a key built from the request.
  - `src/app.js:67` → `const forwarded = req.headers['x-forwarded-for'];`<br>Reads X-Forwarded-For straight from the caller without checking for a trusted proxy.
  - `src/app.js:69` → `? forwarded.split(',')[0].trim()`<br>Trusts the first IP in the header, which the caller can change every time.
  - `src/rateLimit.js:17` → `buckets.set(key, timestamps);`<br>Creates a fresh counter for each fake IP and allows the request.
- **Repair:** Only trust X-Forwarded-For behind a known reverse proxy; otherwise use req.socket?.remoteAddress.

### 2. 🔴 Serious: Old callers passing a number to createSession get a 24-hour session instead

- **When:** Existing code or a test calls store.createSession(user.id, 100) to make a session that expires in 100 ms.
- **Then:** The 100 ms value is silently ignored and the session stays valid for 24 hours.
- **How it happens:**
  - `src/store.js:241` → `function createSession(userId, { userAgent = '', ttlMs = SESSION_TTL_MS } = {}) {`<br>Expects an options object instead of the old number argument, so reading ttlMs from 100 falls back to SESSION_TTL_MS.
  - `src/store.js:246` → `const expiresAt = Date.now() + ttlMs;`<br>Sets expiry to 24 hours from now instead of 100 ms.
- **Repair:** Accept a number as the second argument as well as an options object, or update every caller and test.

### 3. 🔴 Serious: Calling createStore() or createApp() now shares one real database file

- **When:** Existing code or tests call createApp() or createStore() with no dbPath, expecting a fresh empty store each time like before.
- **Then:** Every call shares data/taskflow.db, so duplicate sign-ups fail with 409 and test data mixes into the real database.
- **How it happens:**
  - `src/app.js:195` → `store = createStore(),`<br>Builds the default store with no dbPath option.
  - `src/store.js:8` → `const DEFAULT_DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'taskflow.db');`<br>Points the default store at the shared file on disk instead of memory.
  - `src/store.js:122` → `function createStore({ dbPath = DEFAULT_DB_PATH } = {}) {`<br>Opens that shared file whenever dbPath is omitted.
  - `src/store.js:219` → `if (err && String(err.message).includes('UNIQUE constraint failed')) return null;`<br>A second run registering the same email hits the leftover row and fails to create the user.
- **Repair:** Pass dbPath: ':memory:' (or a temp file) in tests and isolate test runs from data/taskflow.db.

### 4. 🟠 Annoying: Rate limiter memory grows forever

- **When:** Many different IP addresses or spoofed X-Forwarded-For values hit /auth/login or /auth/register over time.
- **Then:** Old keys stay in memory even after their window expires, so memory keeps climbing.
- **How it happens:**
  - `src/rateLimit.js:3` → `const buckets = new Map();`<br>Keeps one entry per client key in memory.
  - `src/rateLimit.js:8` → `if (i > 0) timestamps.splice(0, i);`<br>Removes expired timestamps from the array, but never deletes the empty key from buckets.
  - `src/rateLimit.js:17` → `buckets.set(key, timestamps);`<br>Adds every new key to buckets with no cleanup or size cap.
- **Repair:** Delete keys from buckets when their timestamp array is empty and periodically sweep expired entries.

### 5. 🟠 Annoying: Deleting the last task on page 2 returns an empty list with page 2 of 1

- **When:** A user has 51 tasks (limit=50), views page 2, and deletes that 1 task (or requests GET /todos?page=2 with only 50 tasks left).
- **Then:** The API returns an empty list even though 50 tasks still exist, and headers say page 2 of 1.
- **How it happens:**
  - `src/store.js:364` → `const offset = (page - 1) * limit;`<br>Computes offset 50 without checking whether page 2 still exists.
  - `src/store.js:366` → `` .prepare(`SELECT t.* FROM todos t WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`) ``<br>Queries past the 50 remaining rows and gets no rows back.
  - `src/store.js:376` → `const totalPages = Math.max(1, Math.ceil(total / limit));`<br>Computes totalPages as 1 while page is still 2.
  - `src/store.js:377` → `return { items, total, page, limit, totalPages };`<br>Returns empty items with page: 2 and totalPages: 1.
- **Repair:** Clamp page to totalPages before computing offset and running the query.

**Small things:** Analytics uses the server time zone instead of the user's time zone · Spoofed X-Forwarded-Proto header makes HTTP cookies stop working
