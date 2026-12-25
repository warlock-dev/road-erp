# Road Construction ERP — Phase 1

Offline-first, installable PWA built with **React + TypeScript + Vite + Tailwind + Firebase Auth + Cloud Firestore + Hosting**.
Designed around how road contractors in India actually work: integer **paise** money storage, Indian numbering (`₹12,34,567`), `DD-MM-YYYY` dates, April–March financial year, **no file/photo uploads**, **direct save with non-blocking red-flag alerts**, and **100% browser-side Excel/PDF/JSON backup**.

---

## What Is Included in Phase 1 & Phase 2
- **Phase 1 — Foundation:** Login & Roles (`owner`, `accountant`, `plant`, `munshi`, `store`), server-side `firestore.rules` (roles, period locks, `MISC_DEMAND` gating, append-only audit logs, soft-delete-only), offline-first multi-tab sync (`persistentLocalCache` + `writeBatch()` + `increment()`), Masters, Opening Balances, 2-step mobile-first Munshi Cashbook (Hindi+EN), Party Ledgers, Excel Importer v1 (Cashbook & Parties), Excel/PDF exports, and One-Click Full Backup (JSON + `.xlsx`).
- **Phase 2 — Subcontractors, Own-Staff Attendance & Weekly Pay:**
  - **Subcontracts (`SubcontractsScreen`):** Piece-rate work orders — **NO worker attendance tracked**. Record measured work (rate effective on measurement date; past work keeps old rate), material issued/returned, **material used per metre/foot**, chainage overlap alert, **RED paid-ahead warning**, rate revisions, and Excel/PDF export.
  - **Own-Staff Attendance (`AttendanceScreen`):** Strictly for own staff & direct day labour (`staff` / `labour`). Mobile-friendly `P / H / A` buttons, **variable daily khoraki** per person, **Copy Last Day**, auto-posting to Party Ledger & daily summary, **duplicate-site attendance alert**, and Excel export.
  - **Weekly Payment Run (`PaymentRunScreen`):** `Old Due + This Week Earned − Advances = Payable`. Record paid amount, mode, and cash holder (auto-deducts from cashbook); balance carries forward. Printable sheet + Excel + PDF export.
  - **Excel Importer v2 (`ImportScreen`):** Adds **Attendance Grid (Days 1–31 across)** → expanded into daily rows (`P=1`, `H=0.5`, `A=0`) and **Subcontract Measurements** import.
- **Phase 3 — Diesel, Fleet, Fiori & Hire:**
  - **Diesel & Tank Stock (`FleetScreen`):** Pump purchases (credit → pump ledger, cash/UPI → cashbook expense), calculated site tank stock (`purchased − issued`), duplicate slip alert, negative stock alert.
  - **Machine Logs & Fiori (`FleetScreen`):** Stores exact integer `readingTenths` (`3522.7 → 35227`) and `runningMinutes` (`6 hr 48 min → 408 min`) — eliminating the Excel HH.MM bug. Auto-calculates `HH:MM`, `L/hr`, and **Balance Hours** (strictly only when a machine's norm is configured in Masters). Dedicated **Fiori** fields (`trips`, `bags/trip`, auto cement bags), **Hire** charges (`hour` / `day` / `trip` / `month` auto-posted to owner ledger), overlapping meter-reading alert, high-burn alert, and Excel/PDF export.
  - **Excel Importer v3 (`ImportScreen`):** Adds **Diesel Purchases** and **Machine / JCB / Fiori Logs** import (normalizes `O963 → 0963`, checks bad dates, deterministic repeat-safe IDs).
- **Phase 4 — Material, Inventory, Transfers, HMP & Dispatch:**
  - **Procurement / Crusher Weighbridge (`PlantScreen`):** Auto-calculates `netKg = grossKg − tareKg`, posts supplier bill + stock IN + optional cash payment atomically, flags duplicate challan/RST slips.
  - **Stock Ledger & Two-Step Transfers (`PlantScreen`):** Calculated strictly from `stockMovements` (never overwritten). Physical count variance & shortage alerts, **Cement vs Fiori** cross-check, and Send → Confirm inter-site transfers (materials & tools/shuttering).
  - **Hot Mix Plant Daily Log (`PlantScreen`):** Tracks BM/BC/other, bitumen drums open/received/used/closing + physical drum variance & **days of cover** from actual usage, aggregates, mix MT, batches, `HH:MM`, breakdown mins, and plant/burner diesel. **No JMF formulas.**
  - **Dispatch Trips (`PlantScreen`):** Plant-out → site-in → **length laid (`m` / `ft`)**; width, thickness, weight & diesel optional.
  - **Excel Importer v4 (`ImportScreen`):** Adds **Crusher Weighbridge** import with automatic `gross − tare` mismatch flagging.
- **Phase 5 — DPR, Optional BOQ, Rent & RA Billing (`OperationsScreen`):**
  - Data-only Daily Progress Report (cumulative length, chainage, staff count, hindrance — zero photos!).
  - Completely optional BOQ / Extra / Reduced / Changed / Non-BOQ items (never overwrites field actuals).
  - Rent & Overheads (Room, Cement Store, Plant Land, Canteen) with monthly due posting to landlord ledger.
  - RA Billing with retention, TDS, GST-TDS, cess deductions, net certified, received, pending receivable & PDF export.
- **Phase 6 — Owner Profitability & Control Dashboards (`DashboardsScreen`):**
  - All projects side-by-side (material, diesel, machine, labour, subcontract, overhead/rent cost split, % billed, % physical progress, margin vs executed BOQ where entered), Weekly Cash Needed, Plant Bitumen Cover, Fleet Utilisation & Cross-Module Red-Flag Alerts.

---

## Simple Setup & Deploy Steps

### 1. Create Free Firebase Project (Spark Plan = ₹0/month)
1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Add project**.
2. Go to **Build → Authentication → Get Started** → enable **Email/Password** and **Google**.
3. Go to **Build → Firestore Database → Create database** → choose **Standard edition**, location **asia-south1 (Mumbai)**, start in production mode.
4. Go to **Project Settings → General → Your apps → Web (`</>`)** → register an app and copy the config values.

### 2. Configure Locally
```bash
cd road-erp
copy .env.example .env.local
# Edit .env.local and paste your Firebase Web App credentials
copy .firebaserc.example .firebaserc
# Replace YOUR_FIREBASE_PROJECT_ID in .firebaserc with your actual project ID
npm install
npm run dev
```
Open the URL shown (usually `http://localhost:5173`). Sign up with the **Owner email** — that first account automatically becomes **Owner**.

### 3. Deploy Rules, Indexes & Web App
```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes
npm run build
npx firebase-tools deploy --only hosting
```
*(In Firebase Console → Authentication → Settings → Authorized domains, verify your `*.web.app` domain and `localhost` are listed.)*

### 4. Run Tests
```bash
npm test              # Unit tests (paise math, Indian formatting, dates, FY, Excel/aliases/idempotency)
npm run test:rules    # Firestore Security Rules tests (requires Java 11+ / Temurin JDK for emulator)
```

---

## Sample Phase 1 Test Cases (Real Day on a Phone)
1. **First Login & Setup:** Sign up as Owner → open **Masters** → add 1 Project (`Amrapara` with sites `Amrapara, Pakuria`), 1 Cash Holder (`Ajit Munshi`), 1 Party (`Seraj Mistry` / `subcontractor`).
2. **Opening Balance:** Open **Opening** → set cut-off date → enter Ajit opening cash `₹5,000` and Seraj opening due `₹10,000` → Save.
3. **Offline Cash Entry on Phone:** Turn on Airplane Mode → open **Cashbook → New Cash Entry** → Step 1: `Advance`, `₹2,500`, `Cash`, `Ajit Munshi` → Step 2: `Amrapara`, `Subcontractor`, `Seraj Mistry`, `"Advance for puliya"` → Save. Verify badge shows **Offline** and entry appears immediately. Turn Airplane Mode off → badge turns **Synced**.
4. **Single-Entry Verification:** Open **Ledgers → Seraj Mistry** → confirm the `₹2,500` advance automatically reduced his due from `₹10,000` to `₹7,500`.
5. **Non-Blocking Alert Check:** Enter a `₹15,000` expense (above `₹10,000` default threshold) → verify it **saves directly** AND raises a warning in **Settings → Alerts**.
6. **Period Lock Check:** As Owner, set **Period Lock Until Date** to yesterday in **Settings → Company & Lock**. Verify an Accountant/Munshi is blocked from editing entries on/before yesterday.
7. **Excel Import Repeatability:** Open **Import** → upload a Cashbook `.xlsx` → map columns → preview (check skipped subtotal rows & flagged bad dates like `30/02/24` or `2055`) → Confirm. Re-import the exact same file → verify **0 duplicates added**.
8. **Download Reports & Backup:** Download Cashbook **Excel** & **PDF**, Party Ledger **Excel** & **PDF**, and click **Full Backup** (JSON + `.xlsx`).

---

## Deployment (GitHub Pages + Firebase)
- **GitHub Pages:** Workflow `.github/workflows/deploy-pages.yml` builds with `base: './'` on push to `main` using repo Secrets `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`.
- **Firebase Rules & Indexes:** `npx firebase-tools deploy --only firestore:rules,firestore:indexes`

## Open Items Still Pending Your Confirmation (Editable in Settings)
- Exact user list & whether `MISC_DEMAND` should be `Owner only` (current default) or `Owner + Accountant`.
- Exact cut-off date for live opening balances & whether older Excel rows import as read-only history or live ledgers.
- Current subcontractor rates, diesel norms per machine (left blank in Masters until you set them), and alias merge confirmations (e.g., Kamruddin JCB `₹60,000` duplicate check on `27-03-2025`).
- Alert thresholds (currently editable defaults: `₹10,000` cash threshold, `3` days back-dated).
