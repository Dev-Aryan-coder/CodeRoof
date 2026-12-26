# CodeRoof presentation script

Full version: about 9 minutes. A 5-minute version and a 90-second version are near the end.

**SAY** is what you speak. **DO** is what you click. Say it in your own words; you don't need to memorise it.

| Part | Time |
|---|---|
| 1. The problem | 0:45 |
| 2. What CodeRoof is | 0:40 |
| 3. How it works inside | 1:00 |
| 4. Demo: record and decide | 1:45 |
| 5. Demo: the AI remembers | 0:50 |
| 6. Demo: reports | 0:50 |
| 7. Demo: understand and check code | 1:15 |
| 8. AI quota and privacy | 0:50 |
| 9. Website, plans and technology | 0:45 |
| 10. Close | 0:20 |

---

## Before you start

- [ ] Turn on Windows **Settings → Accessibility → Visual effects → Animation effects**.
- [ ] Five minutes early, open `https://coderoof-backend.onrender.com/api/health` and refresh until it says `"status":"ok"`.
- [ ] Open `https://coderoof.vercel.app` and log in with your Pro demo account.
- [ ] In Antigravity, open the demo project made by **CodeRoof: Create Demo Project**, with demo answers loaded.
- [ ] Set `coderoof.recap.intervalMinutes` to `0` so no popup interrupts you.
- [ ] Export the PDF and the Codebase Guide once, and keep both open as a backup.
- [ ] Zoom the editor to 125% and close other notifications.

---

## The full script

### 1. The problem (0:45)

**SAY:**
"Today many of us build software by chatting with an AI. In one project we may ask a hundred questions. Some answers are right, some are wrong, and sometimes we change our mind.

After a few days, three problems appear. First, we can't remember which answer we finally used. Second, a new chat doesn't know what we decided, so the AI suggests things we already rejected. Third, when a teacher, client or teammate asks for documentation, we have to scroll through the whole chat and write it by hand.

If we ask the AI to summarise the chat, it writes a new answer, and that can contain new mistakes."

### 2. What CodeRoof is (0:40)

**SAY:**
"CodeRoof solves this. It is an extension for the Antigravity editor, with a website and a server behind it.

It does four jobs. It **records** your AI chats. It **tracks** whether you agreed or disagreed with each answer. It **reminds** the AI of your decisions in every new chat. And it **exports** only the agreed answers as a PDF or Word report, word for word.

In one line: CodeRoof keeps only the AI answers you agreed with."

**DO:** Show the website's Home page. Change one sample answer from Agree to Disagree so the report beside it changes.

### 3. How it works inside (1:00)

**SAY:**
"When the AI finishes an answer, Antigravity runs a small CodeRoof hook. A hook is a script the editor starts by itself. It saves the question and answer into a file in your own project, so the chat is not slowed down.

Then CodeRoof has to know whether you agreed. It looks at three things.

One, **your next message**. If you write 'thanks, that works', the answer was good. If you write 'no, that's wrong', it wasn't.

Two, **your code**. If most of the answer's code appears in your file, you clearly used it, so it is marked agreed.

Three, **you**. You can always decide with one shortcut, and your choice is never overwritten.

To read your message, CodeRoof first uses simple built-in rules, which are instant and free. If they aren't sure, it can use a local AI on your computer, and then our CodeRoof AI if you signed in. If nobody is sure, it doesn't guess. It asks you."

### 4. Demo: record and decide (1:45)

**DO:** In the Antigravity chat, ask: *which database should I use for this?* Wait for the answer, then press **Ctrl+Alt+A**.

**SAY:** "The answer is already recorded. I press one shortcut and it is agreed. That used none of my AI quota."

**DO:** Ask: *add validation so the title cannot be empty*. Then reply: *thanks*.

**SAY:** "This time I didn't press anything. I only said thanks, and CodeRoof understood that I agreed."

**DO:** Open the CodeRoof **Menu → Decide now**.

**SAY:** "This is the dashboard, inside the editor. It opens on 'To decide', so I only see the answers that need me. I can accept all the suggestions with one click, or decide a whole chat together. I can also search, add notes and filter."

**DO:** Point at **Does this replace an earlier decision?** and click **Yes**.

**SAY:** "Here I first agreed to MySQL and later to Postgres. CodeRoof noticed both are about the database and asks if the new one replaces the old one. I say yes, so MySQL will not be in my report."

> **If the AI or internet is slow:** say "I'll use a recorded session", then **Menu → Load demo data** and continue from the dashboard.

### 5. Demo: the AI remembers (0:50)

**DO:** Open **Menu → Decisions the AI follows**.

**SAY:** "All my agreed decisions are in this short file. Antigravity's AI reads it at the start of every new chat."

**DO:** Start a **new chat** and ask: *set up the database connection*.

**SAY:** "This is a completely new chat, and I didn't mention any database. The decisions file tells it Postgres, because that is what I decided."

> If the AI ignores the file, show the file and say: "The AI gets this list in each chat, so I don't have to repeat it myself."

### 6. Demo: reports (0:50)

**DO:** Open **Menu → Export Report → PDF** and open the file.

**SAY:** "This is my report. It has only the answers I agreed with, grouped by topic, word for word. MySQL is not here, because I replaced it. No AI wrote this file, so nothing was changed or invented. I can also export Word and Markdown."

"There are three kinds of report. This one is for decisions. The **Code Report** collects every code explanation and review. The **Codebase Guide** explains a whole project."

### 7. Demo: understand and check code (1:15)

**SAY:** "CodeRoof also helps you understand the code the AI gave you. Many beginners have working code they can't explain."

**DO:** Type `/codeunderstand src/app.js` in the chat.

**SAY:** "CodeRoof first measures the file on my computer: its functions, length, repeated code and missing tests. Then the AI explains it step by step using those facts. There are similar commands to review code and to find missing tests."

**DO:** Type `/codebase-security` in the chat.

**SAY:** "The Pro commands work on the whole project. This demo has three problems we planted on purpose: a password in the code, an unsafe database query, and an API open to every website. CodeRoof looks for these on my computer, and it shows where the password is without printing it."

**DO:** Open the Codebase Guide PDF you exported earlier.

**SAY:** "This is the Codebase Guide. It explains how to run the project, what each file does, every problem with a fix, and the difficult words. A new team member can start from here."

### 8. AI quota and privacy (0:50)

**DO:** Open the website → **Features → Your AI quota**.

**SAY:** "A fair question is: does this use up my AI quota? Recording, deciding, the dashboard and exporting from the menu use **none** of it. Commands typed in the chat do use some, because the chat AI has to run them. The decisions file adds a few short lines to each chat.

For privacy, your chats and reports stay in your project folder. If you choose CodeRoof AI for labels, it receives only the first 500 characters of an answer and 300 characters of your reply, with code removed and secrets masked. Explaining files does send code, but it asks you every time. Every request is listed in a log you can open."

### 9. Website, plans and technology (0:45)

**DO:** Show the website **Dashboard**, then **Plans**.

**SAY:** "The website is live. Users download the extension, create an account, connect their editor with a code, and see their usage. Free gives 50 AI labels a day. Pro gives 1,000 a day and 300 file explanations a month. The checkout is a demo, so no real money is taken today.

The extension is written in TypeScript. The website uses React and runs on Vercel. The server uses Java Spring Boot with a PostgreSQL database on Render. CodeRoof AI runs through Groq, and its keys stay on our server, so users never need an API key. We have over 200 automated tests for the extension, and the server is tested on a real PostgreSQL database too."

### 10. Close (0:20)

**SAY:**
"AI gives us thousands of answers. The valuable part is knowing which ones we trusted. CodeRoof records them, remembers them, and turns them into documents you can share. Thank you. I'm happy to answer questions."

---

## 5-minute version

About 4 minutes of speaking and 1 minute of clicking. Open the demo project, with demo answers loaded, before you start.

**1. The problem (0:45)**

"Hello everyone. Today many of us build software by chatting with an AI. In one project we may ask a hundred questions. Some answers are right, some are wrong, and sometimes we change our mind.

Later, we can't remember which answer we used. A new chat doesn't know what we decided. And when someone asks for documentation, we have to scroll through the whole chat and write it by hand."

**2. Our idea (0:35)**

"Our project is CodeRoof. It is an extension for the Antigravity editor, with a website and a server.

It does four things. It records your AI chats. It tracks which answers you agreed with. It reminds the AI of your decisions in every new chat. And it exports only the agreed answers as a PDF or Word report."

**3. How it works (0:50)**

"When the AI finishes an answer, CodeRoof saves it in your project folder. Then it checks if you agreed, in three ways.

First, your reply. 'Thanks, that works' means you agreed. Second, your code. If most of the answer's code is in your file, you used it. Third, you can decide yourself with one shortcut, and your choice is never overwritten.

If CodeRoof isn't sure, it doesn't guess. It asks you."

**4. Live demo (1:35)**

DO: Open **CodeRoof Menu → Decide now**.

"This is the dashboard, inside the editor. It shows only the answers that need me. Here I first agreed to MySQL, and later to Postgres. CodeRoof asks if the new decision replaces the old one. I click yes."

DO: Click the Postgres row, then **Yes, the new answer replaces it**. Start a new chat and ask: *Which database should I use for this todo API? Answer in 3 short lines.*

"This is a completely new chat. The AI is given my decisions, so it can answer Postgres without me explaining again."

DO: Click **Export report → PDF** and open the file.

"And this is my report. Only the answers I agreed with, word for word. No AI rewrote it, so nothing was invented."

**5. More features, quota and privacy (0:40)**

"CodeRoof can also explain your code step by step, find missing tests and security problems, and create a guide to your whole project.

It uses none of your AI quota in the background. Only commands you type in the chat use some. Your chats and reports stay in your own project folder."

**6. Technology and close (0:35)**

"The extension is built with TypeScript, the website with React, and the server with Java Spring Boot and PostgreSQL. The website is live. There is a free plan and a Pro plan, and the payment page is a demo for now.

AI gives us thousands of answers. The valuable part is knowing which ones we trusted. CodeRoof keeps only the AI answers you agreed with. Thank you."

> If the AI is slow, skip the new chat question and show **Menu → Decisions the AI follows** instead.

---

## 90-second version

"When we build software with AI, we ask hundreds of questions. Some answers are right, some are wrong, and later nobody remembers which ones we used. A new chat doesn't know either.

CodeRoof is an extension for the Antigravity editor. It records your AI chats and tracks your decision on every answer. If you reply 'thanks, that works', it is marked agreed. If you use the code in your file, it is marked agreed. If CodeRoof isn't sure, it asks you.

Your agreed decisions are given to the AI in every new chat, so you don't have to repeat them. With one click you get a PDF or Word report with only the answers you agreed with, word for word.

It also explains your code step by step, finds missing tests and security problems, and can create a guide to your whole project.

It uses none of your AI quota in the background, and your chats stay on your computer. The website and server are live today. CodeRoof keeps only the AI answers you agreed with."

---

## Likely questions

**Does it use my AI quota?**
Not in the background. Recording, labels, the dashboard and menu exports use none. `/report-pdf` uses a little, because the chat AI starts it. `/codereview`, `/codeunderstand` and the `/codebase-` checks use it like a normal chat. The decisions file adds up to 40 short lines to each chat, and you can turn it off.

**Then whose AI does CodeRoof AI use?**
Ours. It runs on our server through Groq, with a daily limit per plan. It does not touch the user's editor quota.

**Why not just ask the AI to summarise the chat?**
A summary is a new answer. It can leave things out or invent them. CodeRoof copies the exact answer you agreed with.

**What if it labels an answer wrongly?**
Labels need at least 80% confidence. Below that, the answer waits for you. You can change any label, and your choice is never overwritten.

**Where is my data?**
In the `.coderoof` folder of your project. The server keeps your account and usage counts, not your chats or code.

**Is code ever sent to your server?**
Only when you use "Explain Files with CodeRoof AI". It asks each time and masks passwords and keys. The server doesn't save the code.

**Does it work offline?**
Recording, rules, local AI, the dashboard and reports work without our server. The editor's own AI and CodeRoof AI need the internet.

**Does it work in other editors?**
Chat recording is made for Antigravity today. The rest doesn't depend on Antigravity, so another editor mainly needs its own recorder. That is a next step.

**Are payments real?**
No, the checkout is a demo. Razorpay is planned. Limits for CodeRoof AI are really enforced by the server.

**Can Free users run the Pro commands?**
In this preview, yes, the `/codebase-` chat commands also run on Free, because they use the editor's own AI. The server does enforce Pro for CodeRoof AI file explanations.

**What was the hardest part?**
Deciding whether a person agreed without annoying them. That's why we combine the reply, the code and a "To decide" list, and never force a guess.

**What is next?**
Real payments, more editors, shared decisions for teams, and publishing in the extension store.

---

## If something goes wrong

| Problem | What to do |
|---|---|
| The chat AI is slow or offline | **Menu → Load demo data**, then show the dashboard and reports |
| An answer doesn't appear | **Menu → Sync chats now** |
| The website says the server is waking up | Keep talking, wait a minute, refresh |
| A command takes too long | Show the PDF you exported earlier |
| You are short of time | Skip part 7 and finish with 8 and 10 |

## Don't claim these

- "It never uses AI tokens." Say: "none in the background."
- "No code ever leaves the computer." Say: "only if you ask CodeRoof AI to explain files."
- "It records chats in every editor." Say: "in Antigravity today."
- "Payments work." Say: "the checkout is a demo."
