import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../supabase'
import { addDays, toIsoDate } from '../date'
import { fetchArchivedTasks, fetchLeavePeriods, fetchProfile, fetchProfiles, fetchShifts, fetchTasks } from '../data/api'
import { attachLeaveProfiles } from '../lib/leave'
import type { LeavePeriod, Profile, Shift, Task } from '../types'

/** Finished tasks are kept this many days back so My Tasks can show recent completions. */
const RECENT_DAYS = 30

/**
 * Loads and keeps in sync everything the board shows. Each kind of data is loaded once,
 * refreshed by Realtime (debounced, because one save touches several rows) and can be
 * patched locally for instant feedback.
 */
export function useBoardData(session: Session | null, weekStart: Date, onError: (message: string) => void) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [allTasks, setAllTasks] = useState<Task[]>([])
  const [archivedTasks, setArchivedTasks] = useState<Task[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [leavePeriods, setLeavePeriods] = useState<LeavePeriod[]>([])

  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])
  const report = useCallback((error: unknown) => {
    onErrorRef.current(error instanceof Error ? error.message : (error as { message?: string })?.message || 'Could not load data.')
  }, [])

  const userId = session?.user.id
  const isAdmin = profile?.role === 'admin'
  const weekStartIso = toIsoDate(weekStart)
  const weekEndIso = toIsoDate(addDays(weekStart, 6))
  const shiftsFromIso = toIsoDate(addDays(weekStart, -1))
  const recentIso = toIsoDate(addDays(new Date(), -RECENT_DAYS))
  // Browsing further back than the recent window widens it; otherwise it stays put and no refetch happens.
  const tasksFromIso = weekStartIso < recentIso ? weekStartIso : recentIso

  const loadTasks = useCallback(async () => {
    if (!userId) return
    setAllTasks(await fetchTasks(tasksFromIso))
  }, [userId, tasksFromIso])

  const loadArchivedTasks = useCallback(async () => {
    if (!userId || !isAdmin) { setArchivedTasks([]); return }
    setArchivedTasks(await fetchArchivedTasks())
  }, [userId, isAdmin])

  const loadShifts = useCallback(async () => {
    if (!userId) return
    setShifts(await fetchShifts(shiftsFromIso, weekEndIso))
  }, [userId, shiftsFromIso, weekEndIso])

  const loadLeavePeriods = useCallback(async () => {
    if (!userId) return
    setLeavePeriods(await fetchLeavePeriods())
  }, [userId])

  useEffect(() => {
    if (!userId) {
      setProfile(null)
      setProfiles([])
      setAllTasks([])
      setArchivedTasks([])
      setShifts([])
      setLeavePeriods([])
      return
    }
    Promise.all([fetchProfile(userId).then(setProfile), fetchProfiles().then(setProfiles)]).catch(report)
  }, [userId, report])

  useEffect(() => { loadTasks().catch(report) }, [loadTasks, report])
  useEffect(() => { loadArchivedTasks().catch(report) }, [loadArchivedTasks, report])
  useEffect(() => { loadShifts().catch(report) }, [loadShifts, report])
  useEffect(() => { loadLeavePeriods().catch(report) }, [loadLeavePeriods, report])

  const refreshAll = useCallback(() => {
    Promise.all([loadTasks(), loadArchivedTasks(), loadShifts(), loadLeavePeriods()]).catch(report)
  }, [loadTasks, loadArchivedTasks, loadShifts, loadLeavePeriods, report])

  useEffect(() => {
    if (!userId) return
    const timers = new Map<string, number>()
    const debounced = (key: string, run: () => Promise<unknown>) => () => {
      window.clearTimeout(timers.get(key))
      timers.set(key, window.setTimeout(() => { run().catch(report) }, 250))
    }
    const reloadTasks = debounced('tasks', () => Promise.all([loadTasks(), loadArchivedTasks()]))
    const channel = supabase
      .channel('weekly-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, reloadTasks)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, reloadTasks)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts' }, debounced('shifts', loadShifts))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_periods' }, debounced('leave', loadLeavePeriods))
      .subscribe()
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      supabase.removeChannel(channel)
    }
  }, [userId, loadTasks, loadArchivedTasks, loadShifts, loadLeavePeriods, report])

  // Realtime only delivers rows the reader may select, and members may now select only
  // their own leave. Poll the shared calendar while the app is visible so they still see
  // colleagues' new absences within a couple of minutes.
  useEffect(() => {
    if (!userId || isAdmin) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadLeavePeriods().catch(report)
    }, 120_000)
    return () => window.clearInterval(timer)
  }, [userId, isAdmin, loadLeavePeriods, report])

  const leavePeriodsWithProfiles = useMemo(() => attachLeaveProfiles(leavePeriods, profiles), [leavePeriods, profiles])

  /** Change (or with `null`, drop) one task locally so every view and counter updates at once. */
  const patchTask = useCallback((taskId: string, change: (task: Task) => Task | null) => {
    setAllTasks((list) => list.flatMap((item) => {
      if (item.id !== taskId) return [item]
      const next = change(item)
      return next ? [next] : []
    }))
  }, [])

  return {
    profile,
    profiles,
    allTasks,
    archivedTasks,
    setArchivedTasks,
    shifts,
    setShifts,
    leavePeriods: leavePeriodsWithProfiles,
    setLeavePeriods,
    loadTasks,
    loadArchivedTasks,
    loadShifts,
    loadLeavePeriods,
    refreshAll,
    patchTask,
  }
}
