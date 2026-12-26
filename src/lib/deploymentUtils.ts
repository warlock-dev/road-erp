/**
 * Live Deployment Board helpers (pure functions, unit-tested).
 * Computes where every machine & own-staff member is sitting today,
 * since when, last closing meter, and complete site-to-site movement timeline.
 */

import { daysBetween } from './dates';
import type { Asset, AttendanceRecord, MachineLog, Party, Project } from './schema';

export interface DeploymentTimelineItem {
  date: string;
  projectId: string;
  projectName: string;
  kind: 'work' | 'shift';
  dieselMl?: number;
  note?: string;
}

export interface AssetDeploymentInfo {
  asset: Asset;
  currentProjectId: string;
  currentProjectName: string;
  deployedSince: string;
  daysAtSite: number;
  lastLogDate: string;
  lastCloseTenths?: number;
  timeline: DeploymentTimelineItem[];
}

export interface StaffDeploymentInfo {
  person: Party;
  currentProjectId: string;
  currentProjectName: string;
  deployedSince: string;
  daysAtSite: number;
  lastPresentDate: string;
}

export function computeAssetDeployment(
  asset: Asset,
  machineLogs: MachineLog[],
  projects: Project[],
  todayISO: string
): AssetDeploymentInfo {
  const projName = (pid: string) =>
    projects.find((p) => p.id === pid)?.name || (pid ? pid : 'Unassigned');

  const logs = machineLogs
    .filter((l) => !l.deleted && l.assetId === asset.id)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.clientCreatedAt || '').localeCompare(b.clientCreatedAt || '');
    });

  // Build site-change timeline from logs
  const timeline: DeploymentTimelineItem[] = [];
  let prevProj = '';
  for (const l of logs) {
    const isShift =
      l.status === 'travel' && (l.remarks || '').toUpperCase().startsWith('SHIFT:');
    if (isShift || l.projectId !== prevProj) {
      timeline.push({
        date: l.date,
        projectId: l.projectId,
        projectName: projName(l.projectId),
        kind: isShift ? 'shift' : 'work',
        dieselMl: l.dieselMl || undefined,
        note: l.remarks || undefined,
      });
      prevProj = l.projectId;
    }
  }

  const latest = logs[logs.length - 1];
  const latestWithMeter = [...logs]
    .reverse()
    .find((l) => l.closeReadingTenths !== undefined || l.openReadingTenths !== undefined);

  const currentProjectId = asset.currentProjectId || latest?.projectId || '';
  let deployedSince = asset.deployedSince || '';
  if (!deployedSince && latest && !asset.currentProjectId) {
    // Walk back while at same inferred project
    let since = '';
    for (let i = logs.length - 1; i >= 0; i--) {
      if (logs[i].projectId === currentProjectId) {
        since = logs[i].date;
      } else {
        break;
      }
    }
    deployedSince = since;
  }

  const daysAtSite = deployedSince ? Math.max(0, daysBetween(deployedSince, todayISO)) : 0;

  return {
    asset,
    currentProjectId,
    currentProjectName: projName(currentProjectId),
    deployedSince,
    daysAtSite,
    lastLogDate: latest?.date || '',
    lastCloseTenths: latestWithMeter?.closeReadingTenths ?? latestWithMeter?.openReadingTenths,
    timeline: timeline.reverse(),
  };
}

export function computeStaffDeployment(
  person: Party,
  attendance: AttendanceRecord[],
  projects: Project[],
  todayISO: string
): StaffDeploymentInfo {
  const projName = (pid: string) =>
    projects.find((p) => p.id === pid)?.name || (pid ? pid : 'Unassigned');

  const presentRows = attendance
    .filter((a) => !a.deleted && a.personId === person.id && a.dayUnits > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const latest = presentRows[presentRows.length - 1];
  const currentProjectId =
    person.currentProjectId || latest?.projectId || person.projectIds[0] || '';

  let deployedSince = person.deployedSince || '';
  if (!deployedSince && latest && !person.currentProjectId) {
    let since = '';
    for (let i = presentRows.length - 1; i >= 0; i--) {
      if (presentRows[i].projectId === currentProjectId) {
        since = presentRows[i].date;
      } else {
        break;
      }
    }
    deployedSince = since;
  }

  const daysAtSite = deployedSince ? Math.max(0, daysBetween(deployedSince, todayISO)) : 0;

  return {
    person,
    currentProjectId,
    currentProjectName: projName(currentProjectId),
    deployedSince,
    daysAtSite,
    lastPresentDate: latest?.date || '',
  };
}
