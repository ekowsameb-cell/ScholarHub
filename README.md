# ScholarHub ERP

**Offline-first school management PWA for West African schools.**

Built by **Providers Consultancy**. ScholarHub runs a whole school from a single Progressive Web App:
admissions, attendance, grading (WAEC-aligned), fees & receipts, timetabling, staff payroll with
Ghana statutory compliance (GRA PAYE 2026 + SSNIT Act 766), an approvals workflow, and parent
messaging — all usable with intermittent connectivity.

> ⚠️ **Security notice:** A Firebase service-account key was previously committed to this repo. It has
> been removed from tracking and gitignored, but it remains in git history. **Rotate the key and purge
> history** before any production use — see [`SECURITY.md`](./SECURITY.md). Architecture and the
> security model are described in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Stack
- **Frontend:** React 19 + TypeScript + Vite 8, MUI 9, React Router 7, Lucide icons.
- **Backend:** Firebase (Firestore, Auth, Hosting) + Cloud Functions (notifications/approvals).
- **Offline:** writes land in a local store first, then mirror to Firestore when online.
- **Lint:** Oxlint.

## Roles
Owner · Admin · Headmaster · HOD · Teacher · Cashier · Parent — each with a dedicated dashboard.

## Run locally
```bash
npm install
cp .env.example .env          # fill VITE_FIREBASE_* from the Firebase console
npm run dev                   # http://localhost:5173
```
Build & preview:
```bash
npm run build                 # tsc -b && vite build -> dist/
npm run preview
npm run lint
```

## Sign-in and setting up a school
ScholarHub runs in one of two modes (`src/config.ts`):

- **Production (default):** staff and parents sign in with email and password (Firebase Auth). Each
  account carries `role` and `schoolId` claims, and Firestore is the shared record for every device
  in the school. `firestore.rules` keeps each school's data separate and lets parents see only their
  own children. Signing out clears the browser's copy (shared school computers).
- **Demo (`VITE_DEMO_MODE=true`):** the sample school and pick-a-profile sign-in, data kept in the browser.

Onboard a new school once, with credentials for the Firebase project:
```bash
cd functions && npm ci
gcloud auth application-default login
node scripts/bootstrap-owner.js --project scholar-hub-198c5 --school <school-id> \
     --name "<School name>" --email <owner email> --owner "<Owner full name>"
```
The Owner then opens the app, enters that email and presses **Set or reset password**. After that,
the Admin registers staff in the app, the Owner approves them, and the `syncUserAccount` function
creates their sign-in account; they too use **Set or reset password** the first time.

Security-rules tests (Firestore and Storage) run in the Firebase emulators (needs Java): `cd tests && npm ci && npm test`.

## Deploy
Push to `main` → GitHub Actions builds and deploys to Firebase Hosting
(`FirebaseExtended/action-hosting-deploy`, authenticated with the `FIREBASE_SERVICE_ACCOUNT` secret).
On each push to `main` the workflow deploys the Firestore rules, then Hosting. Until the
`FIREBASE_SERVICE_ACCOUNT` secret is set, the deploy step is skipped with a warning
instead of failing. Every pull request runs build, lint and a gitleaks secret scan (`.github/workflows/ci.yml`).

Cloud Functions deploy separately. The AI lesson-plan generator runs server-side, so the Gemini key
lives in Secret Manager, never in a `VITE_*` variable (those ship to every browser):
```bash
firebase functions:secrets:set GEMINI_API_KEY
firebase deploy --only functions
```

## Project layout
```
src/
  dbAdapter.ts      # single data-access gate (localStorage + Firestore sync)
  firebase.ts        # client SDK init (anon auth + offline persistence)
  context/AuthContext.tsx
  pages/            # 7 role dashboards + Messages + StaffProfile + AdminPanel
  components/        # Sidebar, Header, OfflineBanner, approval/salary portals…
  data/mockData.ts   # domain types + seed data
  services/          # aiService (lesson plans), smsService
  utils/             # payrollCompliance (GRA/SSNIT), reportGenerator, useRealtimeCollection
public/
  sw.js              # service worker (offline app shell)
  manifest.webmanifest
functions/           # Cloud Functions (server-only; holds firebase-admin)
```

## Status
Working product skeleton with real domain logic and compliance math. See `ARCHITECTURE.md` §8 for the
roadmap (server-side security rules, DAL/outbox sync hardening, IndexedDB migration, tests).
