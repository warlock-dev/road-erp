import type { RouteKey } from '../components/Layout';

export interface TourChapter {
  id: string;
  num: string;
  title: string;
  route: RouteKey;
  audience: string;
  summary: string;
  highlights: string[];
}

export const TOUR_CHAPTERS: TourChapter[] = [
  {
    id: 'overview',
    num: '1',
    title: 'Overview & Quick Shortcuts',
    route: 'home',
    audience: 'Everyone',
    summary:
      'Your command center for running multiple road projects side by side. Everything here uses sample in-memory data — nothing touches your real company records.',
    highlights: [
      'Use the top Project dropdown to switch between All Projects or one site.',
      'Press Ctrl+K (or tap Search) to jump straight to any party, slip, or machine.',
      'Toggle English / Hindi anytime in the bottom-left sidebar. Works offline too.',
    ],
  },
  {
    id: 'cashbook',
    num: '2',
    title: 'Cashbook & Daily Cash Close',
    route: 'cashbook',
    audience: 'Munshi · Owner',
    summary:
      'Fast 2-step entry for site expenses, advances, payments, top-ups, and cash handovers between holders — with automatic party ledger posting.',
    highlights: [
      'Notice the "Auto" badge on fuel/procurement/payment-run rows to prevent double-posting.',
      'Handovers create paired sender/receiver entries without inflating daily cash spend.',
      'Open Daily Cash Close to compare expected vs. actual cash in pocket.',
    ],
  },
  {
    id: 'attendance',
    num: '3',
    title: 'Own-Staff Attendance & Khoraki',
    route: 'attendance',
    audience: 'Munshi · Owner',
    summary:
      'Track attendance only for your own staff and directly hired labour (munshi, operators, drivers, night guards). Variable daily khoraki is entered per person.',
    highlights: [
      'Use P (Full), H (Half), or A (Absent) to auto-compute exact daily wages.',
      'Each day posts wage + khoraki automatically to the worker\'s ledger and site cost.',
      'Duplicate-site checks flag anyone marked present on two projects the same day.',
    ],
  },
  {
    id: 'subcontracts',
    num: '4',
    title: 'Subcontracts & Measurements',
    route: 'subcontracts',
    audience: 'Site · Owner',
    summary:
      'Manage PCC, guard wall, culvert, and bridge subcontractors by agreed rate per ft/m/km/no. Company-supplied cement and steel are tracked per unit laid.',
    highlights: [
      'Effective-dated rate revisions keep old measurements locked to their old rate.',
      'Check Raju Yadav (Mahespur) — paid ahead of measured work is flagged clearly.',
      'Overlapping chainages trigger a duplicate-length alert automatically.',
    ],
  },
  {
    id: 'fleet',
    num: '5',
    title: 'Diesel, Fleet & 1-Click Shift',
    route: 'fleet',
    audience: 'Plant · Owner',
    summary:
      'Track pump diesel purchases, site tank balance (in exact ml), machine hour meters, JCB balance hours, Fiori trips/bags, and hired machine charges.',
    highlights: [
      'Cash/UPI diesel purchases require a cash holder and auto-post to Cashbook.',
      'Hired machines automatically credit the owner\'s ledger based on hr/day/trip.',
      'Jump to Deployment (sidebar) to 1-click shift any machine or staff between sites.',
    ],
  },
  {
    id: 'plant',
    num: '6',
    title: 'Weighbridge, Stock, Transfers & HMP',
    route: 'plant',
    audience: 'Store · Plant',
    summary:
      'Full material trail from crusher Gross/Tare/Net weighbridge slips to site stock ledger, inter-site transfers, hot mix plant bitumen drums, and dispatch trips.',
    highlights: [
      'Stock balances are always computed from movements — never overwritten manually.',
      'Disputed material transfers automatically return stock to the sending project.',
      'HMP logs compare book bitumen closing drums against your physical drum count.',
    ],
  },
  {
    id: 'money',
    num: '7',
    title: 'Weekly Payment Run & Ledgers',
    route: 'paymentRun',
    audience: 'Accountant · Owner',
    summary:
      'Build the weekly payout list automatically: Old Due + Week Earned − Advances − Post-toDate Paid = Payable. Unpaid balances carry forward cleanly.',
    highlights: [
      'Partial payments deduct from the chosen holder\'s cashbook and update party ledgers.',
      'Payments made after the week\'s end date still reduce payable to prevent double-pay.',
      'Share clean payment slips directly on WhatsApp or export PDF / Excel.',
    ],
  },
  {
    id: 'dashboards',
    num: '8',
    title: 'Dashboards, 14 Exports & Recovery',
    route: 'dashboards',
    audience: 'Owner',
    summary:
      'Compare parallel projects side by side: cost breakdown, RA billing, receivables, margin, machine P&L, supplier reconciliation, and fraud alerts.',
    highlights: [
      'Click Reports & PDFs for 14 category PDF/Excel packs, or Binder PDF in the top bar.',
      'Use Settings → Recalculate for a read-only Dry Run & Items 1–3 damage scan.',
      'Tap Exit Tour anytime — your real database stays 100% untouched.',
    ],
  },
];
