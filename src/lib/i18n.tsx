import React, { createContext, useContext, useState, useEffect } from 'react';
import type { Lang } from './schema';

const EN = {
  appName: 'Road ERP',
  appSubtitle: 'Road Construction Management',
  home: 'Home',
  cashbook: 'Cashbook',
  ledgers: 'Ledgers',
  opening: 'Opening',
  masters: 'Masters',
  subcontracts: 'Subcontracts',
  attendance: 'Attendance',
  paymentRun: 'Weekly Pay',
  fleet: 'Diesel & Fleet',
  plant: 'Material & Plant',
  operations: 'DPR, BOQ & Billing',
  dashboards: 'Owner Dashboards',
  importExcel: 'Import',
  working: 'Working',
  no_work: 'No Work',
  breakdown: 'Breakdown',
  servicing: 'Servicing',
  travel: 'Travel',
  balanceHours: 'Balance Hrs',
  tankStock: 'Tank Stock',
  settings: 'Settings',
  pcc: 'PCC',
  guard_wall: 'Guard Wall',
  culvert: 'Culvert (Puliya)',
  box_culvert: 'Box Culvert',
  bridge: 'Bridge (Bada Pul)',
  earthwork: 'Earth Filling',
  marking: 'Road Marking',
  measurement: 'Measurement',
  material_issue: 'Material Issued',
  material_return: 'Material Returned',
  khoraki: 'Khoraki (Daily ₹)',
  wageRate: 'Daily Wage (₹)',
  present: 'Present',
  halfDay: 'Half',
  absent: 'Absent',
  paidAhead: 'PAID AHEAD',
  rateRevision: 'Rate Revision',
  payable: 'Payable',
  paidNow: 'Paid Now',
  carryForward: 'Carry Forward',
  printSheet: 'Print Sheet',
  online: 'Online',
  offline: 'Offline',
  pendingSync: 'pending',
  synced: 'Synced',
  signOut: 'Sign Out',
  allProjects: 'All Projects',
  periodLocked: 'Period locked up to',
  quickEntry: 'Quick Entry',
  newCashEntry: 'New Cash Entry',
  step1Title: 'Step 1: Type & Amount',
  step2Title: 'Step 2: Project, Party & Note',
  next: 'Next',
  back: 'Back',
  save: 'Save Entry',
  cancel: 'Cancel',
  delete: 'Delete',
  edit: 'Edit',
  exportExcel: 'Excel',
  exportPdf: 'PDF',
  fullBackup: 'Full Backup',
  date: 'Date',
  amount: 'Amount (₹)',
  mode: 'Mode',
  entryType: 'Entry Type',
  holder: 'Cash Holder',
  project: 'Project',
  party: 'Party / Person',
  category: 'Category',
  costBucket: 'Cost Head',
  particular: 'Particular / Note',
  counterpartHolder: 'Handover To',
  optional: 'Optional',
  none: 'None',
  search: 'Search...',
  noRecords: 'No records yet.',
  total: 'Total',
  openingBalance: 'Opening Balance',
  closingBalance: 'Closing Balance',
  todaySpent: "Today's Expense",
  cashInHand: 'Cash with Holders',
  totalPayable: 'Net Party Payable',
  activeAlerts: 'Open Alerts',
  add: 'Add',
  confirm: 'Confirm',
  resolved: 'Resolved',
  resolve: 'Resolve',
  // Entry types
  expense: 'Expense',
  advance: 'Advance',
  payment: 'Payment',
  topup: 'Top-up',
  handover_out: 'Handover Out',
  handover_in: 'Handover In',
  // Modes
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank',
  cheque: 'Cheque',
  // Cost buckets
  material: 'Material',
  diesel: 'Diesel',
  machine: 'Machine / Hire',
  labour: 'Labour / Staff',
  subcontract: 'Subcontractor',
  overhead: 'Overhead / Rent',
  misc_demand: 'Misc / Local Demand',
  transfer: 'Transfer',
  // Party types
  subcontractor: 'Subcontractor',
  crusher: 'Crusher',
  sand: 'Sand Supplier',
  cement: 'Cement Supplier',
  steel: 'Steel Supplier',
  bitumen: 'Bitumen Supplier',
  fuel_pump: 'Fuel Pump',
  hire_owner: 'Machine Hire Owner',
  landlord: 'Landlord',
  staff: 'Own Staff',
  other: 'Other',
};

const HI: Record<keyof typeof EN, string> = {
  appName: 'रोड ERP',
  appSubtitle: 'सड़क निर्माण प्रबंधन',
  home: 'होम',
  cashbook: 'रोकड़ बही',
  ledgers: 'खाता बही',
  opening: 'प्रारंभिक',
  masters: 'मास्टर',
  subcontracts: 'पेटीदार कार्य',
  attendance: 'हाज़िरी',
  paymentRun: 'साप्ताहिक भुगतान',
  fleet: 'डीज़ल व मशीन',
  plant: 'सामग्री व प्लांट',
  operations: 'DPR, BOQ व बिलिंग',
  dashboards: 'मालिक डैशबोर्ड',
  importExcel: 'इम्पोर्ट',
  working: 'चालू (काम)',
  no_work: 'काम बंद',
  breakdown: 'खराब',
  servicing: 'सर्विसिंग',
  travel: 'आवागमन',
  balanceHours: 'बैलेंस घंटे',
  tankStock: 'टैंक स्टॉक',
  settings: 'सेटिंग्स',
  pcc: 'PCC',
  guard_wall: 'गार्ड वॉल',
  culvert: 'पुलिया (कल्वर्ट)',
  box_culvert: 'बॉक्स कल्वर्ट',
  bridge: 'बड़ा पुल',
  earthwork: 'मिट्टी भराई',
  marking: 'रोड मार्किंग',
  measurement: 'माप (काम हुआ)',
  material_issue: 'सामग्री दी गई',
  material_return: 'सामग्री वापस',
  khoraki: 'खोराकी (आज ₹)',
  wageRate: 'दिहाड़ी दर (₹)',
  present: 'हाज़िर',
  halfDay: 'आधा',
  absent: 'गैर-हाज़िर',
  paidAhead: 'अग्रिम ज़्यादा दिया',
  rateRevision: 'दर संशोधन',
  payable: 'देय राशि',
  paidNow: 'अभी भुगतान',
  carryForward: 'बाकी आगे',
  printSheet: 'प्रिंट शीट',
  online: 'ऑनलाइन',
  offline: 'ऑफलाइन',
  pendingSync: 'बाकी',
  synced: 'सिंक हुआ',
  signOut: 'लॉग आउट',
  allProjects: 'सभी प्रोजेक्ट',
  periodLocked: 'अवधि लॉक:',
  quickEntry: 'तुरंत एंट्री',
  newCashEntry: 'नई रोकड़ एंट्री',
  step1Title: 'चरण 1: प्रकार और राशि',
  step2Title: 'चरण 2: प्रोजेक्ट, पार्टी और विवरण',
  next: 'आगे बढ़ें',
  back: 'पीछे',
  save: 'सेव करें',
  cancel: 'रद्द करें',
  delete: 'हटाएँ',
  edit: 'बदलें',
  exportExcel: 'एक्सेल',
  exportPdf: 'PDF',
  fullBackup: 'पूरा बैकअप',
  date: 'तारीख',
  amount: 'राशि (₹)',
  mode: 'माध्यम',
  entryType: 'प्रकार',
  holder: 'कैश होल्डर (मुंशी)',
  project: 'प्रोजेक्ट / साइट',
  party: 'पार्टी / व्यक्ति',
  category: 'श्रेणी',
  costBucket: 'खर्च मद',
  particular: 'विवरण / नोट',
  counterpartHolder: 'किसे दिया (हैंडओवर)',
  optional: 'वैकल्पिक',
  none: 'कोई नहीं',
  search: 'खोजें...',
  noRecords: 'अभी कोई रिकॉर्ड नहीं है।',
  total: 'कुल',
  openingBalance: 'प्रारंभिक बैलेंस',
  closingBalance: 'अंतिम बैलेंस',
  todaySpent: 'आज का खर्च',
  cashInHand: 'मुंशी के पास कैश',
  totalPayable: 'कुल पार्टी बकाया',
  activeAlerts: 'खुले अलर्ट',
  add: 'जोड़ें',
  confirm: 'पुष्टि करें',
  resolved: 'हल हुआ',
  resolve: 'हल करें',
  // Entry types
  expense: 'खर्च',
  advance: 'अग्रिम (एडवांस)',
  payment: 'भुगतान',
  topup: 'कैश प्राप्त (टॉप-अप)',
  handover_out: 'कैश दिया (हैंडओवर)',
  handover_in: 'कैश मिला (हैंडओवर)',
  // Modes
  cash: 'नकद (Cash)',
  upi: 'UPI',
  bank: 'बैंक',
  cheque: 'चेक',
  // Cost buckets
  material: 'सामग्री (Material)',
  diesel: 'डीज़ल',
  machine: 'मशीन / किराया',
  labour: 'लेबर / स्टाफ',
  subcontract: 'पेटीदार / ठेकेदार',
  overhead: 'अन्य खर्च / किराया',
  misc_demand: 'विविध / स्थानीय मांग',
  transfer: 'ट्रांसफर',
  // Party types
  subcontractor: 'पेटीदार / ठेकेदार',
  crusher: 'क्रशर',
  sand: 'बालू सप्लायर',
  cement: 'सीमेंट सप्लायर',
  steel: 'सरिया सप्लायर',
  bitumen: 'बिटुमेन सप्लायर',
  fuel_pump: 'पेट्रोल पंप',
  hire_owner: 'मशीन मालिक',
  landlord: 'ज़मीन/कमरा मालिक',
  staff: 'अपना स्टाफ',
  other: 'अन्य',
};

export type TranslationKey = keyof typeof EN;

interface I18nContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TranslationKey | string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (k) => k,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('road_erp_lang') : null;
    return saved === 'hi' ? 'hi' : 'en';
  });

  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('road_erp_lang', l);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (key: TranslationKey | string): string => {
    const dict = lang === 'hi' ? HI : EN;
    return (dict as Record<string, string>)[key] ?? (EN as Record<string, string>)[key] ?? key;
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
