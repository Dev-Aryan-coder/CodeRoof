# CodeRoof — Web Frontend

React + Vite web app for CodeRoof accounts, daily **CodeRoof AI** usage tracking, mock plan upgrades, and device-code sign-in for the CodeRoof IDE extension.

> **Note:** Demo build — payments on the Plans page are mocked (`POST /api/plans/change`).

## Tech Stack

- **React 18**
- **Vite 6**
- Hash-based routing (`src/hooks/useRoute.js`) — no router library
- Plain CSS with light + dark theme (`src/styles/app.css`)
- Connects to the Spring Boot backend via `src/services/api.js`; the login token is kept in `localStorage`

## Pages & Routes

| Route | Page | Description |
|---|---|---|
| `#/` | `HomePage` | Landing page and overview |
| `#/login` | `AuthPage` | Sign in with email & password |
| `#/signup` | `AuthPage` | Create a new CodeRoof account |
| `#/connect?code=...` | `ConnectPage` | Approve or deny a device-code sign-in from the IDE extension |
| `#/dashboard` | `DashboardPage` | Account info, today's quota usage, 14-day history, and active IDE sign-ins |
| `#/plans` | `PlansPage` | View plans & daily limits and switch plans (mock payment) |

## Project Structure

```text
coderoof-frontend/
├── index.html
├── vite.config.js
├── .env.example
├── public/
│   └── coderoof-logo.jpg
└── src/
    ├── App.jsx
    ├── main.jsx
    ├── styles/app.css
    ├── services/api.js
    ├── hooks/
    │   ├── useMe.js
    │   └── useRoute.js
    ├── components/
    │   ├── layout/Navbar/Navbar.jsx
    │   └── features/QuotaCard/QuotaCard.jsx
    └── pages/
        ├── Home/HomePage.jsx
        ├── Auth/AuthPage.jsx
        ├── Connect/ConnectPage.jsx
        ├── Dashboard/DashboardPage.jsx
        └── Plans/PlansPage.jsx
```

## Setup & Running Locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure the backend URL:

   ```bash
   cp .env.example .env
   ```

   `.env.example`:

   ```env
   VITE_API_URL=http://localhost:8080
   ```

3. Start the dev server:

   ```bash
   npm run dev
   ```

   By default, Vite serves the app at `http://localhost:5173`.

## How the IDE sign-in works

1. In the IDE: **CodeRoof: Sign In to CodeRoof…** → the extension opens `#/connect?code=ABCD-1234` and copies the code.
2. Not logged in? The page sends you to log in / sign up and brings you back.
3. The page shows which IDE is asking (e.g. *Antigravity on LAPTOP*) and the code → **Approve** or **Deny**.
4. The IDE is signed in within ~2 seconds. It appears under **Signed-in IDEs** on the dashboard, where you can sign it out.

## Run the whole CodeRoof demo locally

| Part | Folder | Command | URL |
|---|---|---|---|
| Backend | Spring Boot `CodeRoof` project | `.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local"` (Java 21+, Groq keys in `.env`) | http://localhost:8080 |
| Website | `coderoof-frontend` | `npm run dev` | http://localhost:5173 |
| Extension | `coderoof-extension` | **F5** in Antigravity, or install the `.vsix` | — |

Demo path: sign up on the website → **CodeRoof: Sign In** in the IDE → Approve → chat in Antigravity → answers get auto-labelled → **Export PDF** (agreed answers only). To show the limit, set `PLAN_FREE_DAILY=3` in the backend `.env`, restart, and upgrade on the Plans page after the warning.

## Build & Preview

```bash
npm run build
npm run preview
```

## Related Repositories

- **IDE Extension:** https://github.com/Dev-Aryan-coder/CodeRoof.git
- **Web Backend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_backend.git
