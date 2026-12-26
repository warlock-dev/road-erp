import { describe, it, expect } from 'vitest';
import { computeAssetDeployment, computeStaffDeployment } from '../deploymentUtils';
import type { Asset, AttendanceRecord, MachineLog, Party, Project } from '../schema';

const projects: Project[] = [
  { id: 'pA', name: 'NH-114A', code: 'NH', status: 'active', sites: [], deleted: false, clientCreatedAt: '' },
  { id: 'pB', name: 'Dumka-Pakuria', code: 'DP', status: 'active', sites: [], deleted: false, clientCreatedAt: '' },
];

describe('deploymentUtils (Live Deployment Board)', () => {
  it('infers current site, since-date, last closing meter, and shift timeline from logs', () => {
    const asset: Asset = {
      id: 'a1', code: '0963', name: 'JCB 3DX #1', type: 'jcb', ownership: 'own',
      active: true, deleted: false, clientCreatedAt: '',
    };
    const logs: MachineLog[] = [
      { id: 'l1', date: '2026-12-01', fy: '2026-27', projectId: 'pA', assetId: 'a1', status: 'working', openReadingTenths: 1000, closeReadingTenths: 1060, runningMinutes: 360, dieselMl: 30000, createdBy: 'u', deleted: false, clientCreatedAt: '1' },
      { id: 'l2', date: '2026-12-05', fy: '2026-27', projectId: 'pA', assetId: 'a1', status: 'working', openReadingTenths: 1060, closeReadingTenths: 1120, runningMinutes: 360, dieselMl: 32000, createdBy: 'u', deleted: false, clientCreatedAt: '2' },
      { id: 'l3', date: '2026-12-10', fy: '2026-27', projectId: 'pB', assetId: 'a1', status: 'travel', openReadingTenths: 1120, closeReadingTenths: 1135, runningMinutes: 90, dieselMl: 18000, remarks: 'SHIFT: NH-114A -> Dumka-Pakuria | Paused work', createdBy: 'u', deleted: false, clientCreatedAt: '3' },
    ];
    const info = computeAssetDeployment(asset, logs, projects, '2026-12-20');
    expect(info.currentProjectId).toBe('pB');
    expect(info.currentProjectName).toBe('Dumka-Pakuria');
    expect(info.deployedSince).toBe('2026-12-10');
    expect(info.daysAtSite).toBe(10);
    expect(info.lastCloseTenths).toBe(1135);
    expect(info.timeline.length).toBe(2);
    expect(info.timeline[0].kind).toBe('shift');
  });

  it('prefers explicit currentProjectId and deployedSince after 1-click shift', () => {
    const asset: Asset = {
      id: 'a1', code: '0963', name: 'JCB 3DX #1', type: 'jcb', ownership: 'own',
      currentProjectId: 'pB', deployedSince: '2026-12-18',
      active: true, deleted: false, clientCreatedAt: '',
    };
    const info = computeAssetDeployment(asset, [], projects, '2026-12-20');
    expect(info.currentProjectId).toBe('pB');
    expect(info.deployedSince).toBe('2026-12-18');
    expect(info.daysAtSite).toBe(2);
  });

  it('computes staff deployment ignoring absent attendance rows', () => {
    const person: Party = {
      id: 'st1', name: 'Manoj Oraon', type: 'staff', openingBalancePaise: 0, openingDate: '',
      projectIds: ['pA'], active: true, deleted: false, clientCreatedAt: '',
    };
    const att: AttendanceRecord[] = [
      { id: '1', date: '2026-12-12', fy: '2026-27', projectId: 'pA', personId: 'st1', personName: 'Manoj', status: 'P', dayUnits: 2, wageRatePaise: 50000, wageEarnedPaise: 50000, khorakiPaise: 20000, createdBy: 'u', deleted: false, clientCreatedAt: '' },
      { id: '2', date: '2026-12-15', fy: '2026-27', projectId: 'pB', personId: 'st1', personName: 'Manoj', status: 'P', dayUnits: 2, wageRatePaise: 50000, wageEarnedPaise: 50000, khorakiPaise: 20000, createdBy: 'u', deleted: false, clientCreatedAt: '' },
      { id: '3', date: '2026-12-16', fy: '2026-27', projectId: 'pA', personId: 'st1', personName: 'Manoj', status: 'A', dayUnits: 0, wageRatePaise: 50000, wageEarnedPaise: 0, khorakiPaise: 0, createdBy: 'u', deleted: false, clientCreatedAt: '' },
    ];
    const info = computeStaffDeployment(person, att, projects, '2026-12-20');
    expect(info.currentProjectId).toBe('pB');
    expect(info.deployedSince).toBe('2026-12-15');
    expect(info.daysAtSite).toBe(5);
  });

  it('regression: does not inherit old project date when currentProjectId overrides inference', () => {
    const asset: Asset = {
      id: 'a1', code: '0963', name: 'JCB', type: 'jcb', ownership: 'own',
      currentProjectId: 'pB',
      active: true, deleted: false, clientCreatedAt: '',
    };
    const logs: MachineLog[] = [
      { id: 'l1', date: '2026-12-01', fy: '2026-27', projectId: 'pA', assetId: 'a1', status: 'working', runningMinutes: 120, dieselMl: 10000, createdBy: 'u', deleted: false, clientCreatedAt: '1' },
    ];
    const info = computeAssetDeployment(asset, logs, projects, '2026-12-20');
    expect(info.currentProjectId).toBe('pB');
    expect(info.deployedSince).toBe('');
    expect(info.daysAtSite).toBe(0);
  });
});
