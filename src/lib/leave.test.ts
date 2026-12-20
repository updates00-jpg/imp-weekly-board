import { describe, expect, it } from 'vitest'
import type { LeavePeriod, Profile } from '../types'
import { attachLeaveProfiles, canManageLeave, leaveLabel } from './leave'

const admin: Profile = { id: 'p1', username: 'IMP-1', role: 'admin', active: true }
const member: Profile = { id: 'p3', username: 'IMP-3', role: 'member', active: true }
const leave = (profile_id: string, leave_type: LeavePeriod['leave_type'] = 'sick'): LeavePeriod => ({
  id: 'l1', profile_id, leave_type, start_date: '2026-12-21', end_date: '2026-12-23', note: null, created_by: 'p1', created_at: '',
})

describe('leaveLabel', () => {
  it('shows the type when it is visible and "Absent" when it is hidden', () => {
    expect(leaveLabel(leave('p4', 'sick'))).toBe('Sick leave')
    expect(leaveLabel(leave('p4', null))).toBe('Absent')
  })
})

describe('canManageLeave', () => {
  it('lets admins manage anyone and members only themselves', () => {
    expect(canManageLeave(leave('p4'), admin)).toBe(true)
    expect(canManageLeave(leave('p3'), member)).toBe(true)
    expect(canManageLeave(leave('p4'), member)).toBe(false)
    expect(canManageLeave(leave('p3'), null)).toBe(false)
  })
})

describe('attachLeaveProfiles', () => {
  it('fills in names from the profile list and leaves unknown people empty', () => {
    const [known, unknown] = attachLeaveProfiles([leave('p3'), leave('p9')], [admin, member])
    expect(known.profile?.username).toBe('IMP-3')
    expect(unknown.profile).toBeNull()
  })
})
