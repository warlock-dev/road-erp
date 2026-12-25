/**
 * Phase 5 & Phase 6 pure helpers (BOQ, DPR, Rent, RA Billing, Profitability & KPIs).
 * Strictly integer paise for money, mm for lengths, zero invented norms or JMF!
 */

export interface RaDeductions {
  grossPaise: number;
  retentionPaise: number;
  tdsPaise: number;
  gstTdsPaise: number;
  cessPaise: number;
  otherDedPaise: number;
}

export function calcRaNetPaise(d: RaDeductions): number {
  const ded =
    (d.retentionPaise || 0) +
    (d.tdsPaise || 0) +
    (d.gstTdsPaise || 0) +
    (d.cessPaise || 0) +
    (d.otherDedPaise || 0);
  return Math.max(0, Math.round((d.grossPaise || 0) - ded));
}

export function calcRaPendingPaise(netPaise: number, receivedPaise: number): number {
  return Math.round((netPaise || 0) - (receivedPaise || 0));
}

export function calcBoqValuePaise(qtyScaled: number, ratePaise: number): number {
  if (qtyScaled <= 0 || ratePaise <= 0) return 0;
  return Math.round((qtyScaled * ratePaise) / 1000);
}

export function calcPhysicalProgressPct(
  cumulativeLengthMm: number,
  plannedLengthM: number | undefined
): number | null {
  if (!plannedLengthM || plannedLengthM <= 0) return null;
  const pct = (cumulativeLengthMm / (plannedLengthM * 1000)) * 100;
  return Math.round(pct * 10) / 10;
}

export function calcBilledPct(
  grossBilledPaise: number,
  orderValuePaise: number | undefined
): number | null {
  if (!orderValuePaise || orderValuePaise <= 0) return null;
  return Math.round((grossBilledPaise / orderValuePaise) * 1000) / 10;
}

export interface ProjectCostBreakdown {
  materialPaise: number;
  dieselPaise: number;
  machinePaise: number;
  labourPaise: number;
  subcontractPaise: number;
  overheadPaise: number;
  miscDemandPaise: number;
  totalCostPaise: number;
}

export function calcProjectMarginPaise(
  boqExecutedValuePaise: number,
  totalCostPaise: number
): number | null {
  if (boqExecutedValuePaise <= 0) return null;
  return Math.round(boqExecutedValuePaise - totalCostPaise);
}
