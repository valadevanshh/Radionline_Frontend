'use client';

import { useEffect, useState } from 'react';
import { RadiologyStore, UserAccount, XRayReport, CenterPageLevel } from './radiology-store';

export type CenterPage = 'reports' | 'invoices' | 'templates' | 'center_info';
export type ManagerPageKey = 'reports' | 'doctors' | 'centers';
export type ManagerAction = 'read' | 'write' | 'delete';

/** Manager login: what the Super Admin granted on a page. Other roles -> false.
 *  A Manager session without managerPermissions (account from before page access existed) keeps full rights. */
export function managerCan(session: UserAccount | null | undefined, page: ManagerPageKey, action: ManagerAction = 'read'): boolean {
  if (!session || session.role !== 'MANAGER') return false;
  const perms = session.managerPermissions;
  if (!perms) return true;
  return !!perms[page]?.[action];
}

/** Which Manager page a dashboard route belongs to. null = always open, 'deny' = never for Managers. */
export function managerPageForPath(pathname: string | null | undefined): ManagerPageKey | null | 'deny' {
  const p = (pathname || '').replace(/\/+$/, '') || '/dashboard';
  if (p === '/dashboard' || p.startsWith('/dashboard/approvals') || p.startsWith('/dashboard/profile')) return null;
  if (p.startsWith('/dashboard/all-reports') || p.startsWith('/dashboard/workspace') || p.startsWith('/dashboard/dicom-viewer')) return 'reports';
  if (p.startsWith('/dashboard/doctors')) return 'doctors';
  if (p.startsWith('/dashboard/radiology') || p.startsWith('/dashboard/center-info')) return 'centers';
  return p.startsWith('/dashboard') ? 'deny' : null;
}

const RANK: Record<CenterPageLevel, number> = { none: 0, read: 1, write: 2 };

/** The stored session, kept in sync with login / refresh events. */
export function useSession(): UserAccount | null {
  const [session, setSession] = useState<UserAccount | null>(null);
  useEffect(() => {
    setSession(RadiologyStore.getSession());
    const onChange = () => setSession(RadiologyStore.getSession());
    window.addEventListener('radionline_session_changed', onChange);
    return () => window.removeEventListener('radionline_session_changed', onChange);
  }, []);
  return session;
}

/** Show the Diagnostic Center column / filter only when the user works with more than one centre.
 *  Unknown (old session without the flag) -> keep showing it. */
export function showCenterColumn(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  if (typeof session.multiCenter === 'boolean') return session.multiCenter;
  return session.role !== 'CENTER';
}

/** Centre login: level on a page for one centre (or the best level over all centres). */
export function centerLevel(session: UserAccount | null | undefined, page: CenterPage, centerId?: string): CenterPageLevel {
  if (!session || session.role !== 'CENTER') return 'none';
  const centers = session.centers;
  if (!centers || centers.length === 0) {
    // Session from before multi-centre support: primary centre with full rights
    if (!centerId || centerId === session.centerId) return session.centerId ? 'write' : 'none';
    return 'none';
  }
  if (centerId) {
    const c = centers.find((x) => x.centerId === centerId);
    return (c?.permissions?.[page] as CenterPageLevel) || 'none';
  }
  let best: CenterPageLevel = 'none';
  for (const c of centers) {
    const lv = (c.permissions?.[page] as CenterPageLevel) || 'none';
    if (RANK[lv] > RANK[best]) best = lv;
  }
  return best;
}

export function hasCenterLevel(session: UserAccount | null | undefined, page: CenterPage, level: CenterPageLevel, centerId?: string) {
  return RANK[centerLevel(session, page, centerId)] >= RANK[level];
}

/** Centres where a centre login has at least `level` on `page`. */
export function centerIdsWith(session: UserAccount | null | undefined, page: CenterPage, level: CenterPageLevel): string[] {
  if (!session || session.role !== 'CENTER') return [];
  if (!session.centers || session.centers.length === 0) return session.centerId ? [session.centerId] : [];
  return session.centers.filter((c) => RANK[(c.permissions?.[page] as CenterPageLevel) || 'none'] >= RANK[level]).map((c) => c.centerId);
}

/** "Upload Image" button: Super Admin, Manager (goes to approval), centre login with Reports = write somewhere. */
export function canUploadCase(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  if (session.role === 'SUPER_ADMIN') return true;
  if (session.role === 'MANAGER') return managerCan(session, 'reports', 'write');
  if (session.role === 'CENTER') {
    if (session.postpaidDue?.frozen) return false;
    return hasCenterLevel(session, 'reports', 'write');
  }
  return false;
}

/** Centre users cannot open reports while their centre is frozen (doctors unaffected). */
export function canViewCenterReports(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  if (session.role === 'CENTER' && session.postpaidDue?.frozen) return false;
  return true;
}

/** Row Edit: Super Admin, Manager (approval), centre login with Reports = write on the case's centre.
 *  Centre may edit Completed cases too (staged for Super Admin approval). Doctors stay locked. */
export function isCompletedLocked(
  session: UserAccount | null | undefined,
  report: { status?: string | null } | null | undefined
): boolean {
  if (!session || !report) return false;
  if (session.role !== 'DOCTOR') return false;
  return String(report.status || '') === 'Completed';
}

export function canEditCase(
  session: UserAccount | null | undefined,
  report: Pick<XRayReport, 'radiologyCenterId'> & { status?: string | null }
): boolean {
  if (!session) return false;
  if (session.role === 'SUPER_ADMIN') return true;
  if (session.role === 'MANAGER') return managerCan(session, 'reports', 'write');
  if (isCompletedLocked(session, report)) return false;
  if (session.role === 'CENTER') return hasCenterLevel(session, 'reports', 'write', report.radiologyCenterId);
  return false;
}

/** PACS workspace (eye): doctors and Super Admin may open / edit reports after creation. */
export function canOpenPacsWorkspace(session: UserAccount | null | undefined): boolean {
  return session?.role === 'DOCTOR' || session?.role === 'SUPER_ADMIN';
}

/** Centre login: image icon to view uploaded study images and history attachments. */
export function canViewCaseImages(session: UserAccount | null | undefined): boolean {
  if (!session || session.role !== 'CENTER') return false;
  if (!canViewCenterReports(session)) return false;
  return hasCenterLevel(session, 'reports', 'read');
}

/** Delete: only Super Admin and Manager (Manager's delete waits for Super Admin approval). */
export function canDeleteRecords(session: UserAccount | null | undefined): boolean {
  return session?.role === 'SUPER_ADMIN' || managerCan(session, 'reports', 'delete');
}

/** Templates: create / edit — strictly limited to doctors only. */
export function canWriteTemplates(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  return session.role === 'DOCTOR';
}

/** Super Admin / Manager (Doctors -> write) can add or edit templates on behalf of a doctor.
 *  Manager saves are staged for Super Admin approval by the API. */
export function canManageTemplatesForDoctors(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  return session.role === 'SUPER_ADMIN' || managerCan(session, 'doctors', 'write');
}

/** Who may open the Templates page. */
export function canViewTemplatesPage(session: UserAccount | null | undefined): boolean {
  if (!session) return false;
  return session.role === 'DOCTOR' || session.role === 'SUPER_ADMIN' || managerCan(session, 'doctors', 'read');
}

/** Refresh the stored session from /auth/me (centre links / permissions may have changed). */
export async function refreshSession(fetchMe: () => Promise<UserAccount>): Promise<void> {
  try {
    const me = await fetchMe();
    const cur = RadiologyStore.getSession();
    if (!me || !cur || me.email?.toLowerCase() !== cur.email?.toLowerCase()) return;
    const next = { ...cur, ...me };
    if (JSON.stringify(next) !== JSON.stringify(cur)) RadiologyStore.setSession(next);
  } catch {
    /* offline / old API: keep the stored session */
  }
}
