import { describe, expect, it, vi } from 'vitest';
import { buildTourSandboxData } from '../tourData';
import { TOUR_CHAPTERS } from '../tourChapters';
import { isCashInflow } from '../schema';
import { isTourModeWriteBlocked, setTourWriteInterceptor } from '../firestoreService';

describe('Interactive Tour Sandbox', () => {
  it('defines 8 English chapters covering all major modules', () => {
    expect(TOUR_CHAPTERS).toHaveLength(8);
    for (const ch of TOUR_CHAPTERS) {
      expect(ch.title.length).toBeGreaterThan(3);
      expect(ch.summary.length).toBeGreaterThan(15);
      expect(ch.highlights.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('builds consistent in-memory holder, party, and tank balances', () => {
    const data = buildTourSandboxData();
    expect(data.projects.length).toBe(2);
    expect(data.parties.length).toBeGreaterThan(5);
    expect(data.alerts.length).toBe(3);

    const balMap = new Map(data.summaryBalances.map((b) => [b.id, b.balancePaise]));

    // Every holder summary matches opening + active cash inflows - outflows
    for (const h of data.cashHolders) {
      let expected = h.openingPaise;
      for (const ce of data.cashEntries) {
        if (ce.deleted || ce.holderId !== h.id) continue;
        expected += isCashInflow(ce.entryType) ? ce.amountPaise : -ce.amountPaise;
      }
      expect(balMap.get(`holder_${h.id}`)).toBe(expected);
    }

    // Every party summary matches opening + partyLedger earned - paid
    for (const p of data.parties) {
      let expected = p.openingBalancePaise;
      for (const pl of data.partyLedger) {
        if (pl.deleted || pl.partyId !== p.id) continue;
        expected += pl.direction === 'earned_or_billed' ? pl.amountPaise : -pl.amountPaise;
      }
      expect(balMap.get(`party_${p.id}`)).toBe(expected);
    }

    // Raju Yadav is intentionally paid ahead (-₹42,000) for Chapter 4 demo
    expect(balMap.get('party_tour_pt_raju')).toBe(-4200000);
  });

  it('hard-blocks writes while tour interceptor is armed', () => {
    const spy = vi.fn();
    setTourWriteInterceptor(spy);
    expect(isTourModeWriteBlocked('Save Cash Entry')).toBe(true);
    expect(spy).toHaveBeenCalledWith('Save Cash Entry');

    setTourWriteInterceptor(null);
    expect(isTourModeWriteBlocked('Save Cash Entry')).toBe(false);
  });
});
