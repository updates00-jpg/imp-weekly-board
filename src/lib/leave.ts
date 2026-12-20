import type { LeavePeriod, Profile } from '../types'
import { LEAVE_LABELS } from './constants'

/** The leave type for readers allowed to see it, otherwise just "Absent". */
export function leaveLabel(leave: Pick<LeavePeriod, 'leave_type'>): string {
  return leave.leave_type ? LEAVE_LABELS[leave.leave_type] : 'Absent'
}

/** Admins manage everyone's leave; members only their own (mirrors the database policies). */
export function canManageLeave(leave: Pick<LeavePeriod, 'profile_id'>, viewer: Pick<Profile, 'id' | 'role'> | null | undefined): boolean {
  return Boolean(viewer) && (viewer!.role === 'admin' || viewer!.id === leave.profile_id)
}

/** The calendar view has no join, so names come from the already loaded profile list. */
export function attachLeaveProfiles(leaves: LeavePeriod[], profiles: Profile[]): LeavePeriod[] {
  const byId = new Map(profiles.map((item) => [item.id, item]))
  return leaves.map((leave) => ({ ...leave, profile: leave.profile ?? byId.get(leave.profile_id) ?? null }))
}
