import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, BellRing, CalendarDays, CalendarRange, ChevronDown, Check, ChevronLeft, ChevronRight, CircleAlert, UsersRound, LogOut, Plus, UserRound, Palmtree, X } from 'lucide-react'
import type { FormEvent } from 'react'
import { ArchiveModal } from './components/ArchiveModal'
import { LeaveModal, LeavePage } from './components/Leave'
import { Login } from './components/Login'
import { NotificationsModal } from './components/NotificationsModal'
import { PlanningBoard } from './components/PlanningBoard'
import { ShiftModal } from './components/ShiftModal'
import { TaskList } from './components/TaskList'
import { TaskModal } from './components/TaskModal'
import { AdminSummary, TeamStrip, TodaySummary } from './components/TodayWidgets'
import { EmptyState, TaskSection, TaskToolbar } from './components/ui'
import { addDays, formatDay, formatLongDay, formatWeekRange, startOfWeek, toIsoDate } from './date'
import { USERS } from './lib/constants'
import { compressTaskPhoto } from './lib/photos'
import { disablePush, flushPushNotifications, getPushState, syncPushSubscription, type PushState } from './lib/push'
import { ACTIVE, addIsoDays, isMineTask, isOverdue, sortByStart, taskImagePaths, taskOccursOnDate } from './lib/tasks'
import { supabase } from './supabase'
import { useBoardData } from './hooks/useBoardData'
import type { LeaveFormData, LeavePeriod, Profile, Shift, ShiftFormData, Task, TaskFormData, TaskStatus } from './types'
import type { Session } from '@supabase/supabase-js'






const EMPTY_FORM: TaskFormData = {
  title: '',
  description: '',
  task_date: toIsoDate(new Date()),
  end_date: toIsoDate(new Date()),
  start_time: '',
  end_time: '',
  multi_day: false,
  status: 'scheduled',
  priority: 'normal',
  task_kind: 'task',
  owner_id: '',
  assignee_ids: [],
}

const EMPTY_SHIFT: ShiftFormData = { profile_id: '', shift_type: 'duty', start_date: toIsoDate(new Date()), end_date: addIsoDays(toIsoDate(new Date()), 1), start_time: '07:30', end_time: '07:30' }

const EMPTY_LEAVE: LeaveFormData = { profile_id: '', leave_type: 'annual', start_date: toIsoDate(new Date()), end_date: toIsoDate(new Date()), note: '' }


function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [view, setView] = useState<'day' | 'week' | 'mine' | 'team'>('day')
  const [teamTab, setTeamTab] = useState<'board' | 'leave'>('board')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [notice, setNotice] = useState<{ text: string; kind: 'success' | 'error' } | null>(null)
  const lastTodayRef = useRef(toIsoDate(new Date()))
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [pushState, setPushState] = useState<PushState | null>(null)
  // Set by tapping a notification: open that task once it is loaded.
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('task'))
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [form, setForm] = useState<TaskFormData>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [shiftOpen, setShiftOpen] = useState(false)
  const [editingShift, setEditingShift] = useState<Shift | null>(null)
  const [shiftForm, setShiftForm] = useState<ShiftFormData>(EMPTY_SHIFT)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [editingLeave, setEditingLeave] = useState<LeavePeriod | null>(null)
  const [leaveForm, setLeaveForm] = useState<LeaveFormData>(EMPTY_LEAVE)
  const [taskPhotoFiles, setTaskPhotoFiles] = useState<File[]>([])
  const [removedTaskPhotoPaths, setRemovedTaskPhotoPaths] = useState<string[]>([])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const showSuccess = useCallback((text: string) => setNotice({ text, kind: 'success' }), [])
  const showError = useCallback((text: string) => setNotice({ text, kind: 'error' }), [])

  useEffect(() => {
    if (notice?.kind !== 'success') return
    const timer = window.setTimeout(() => setNotice(null), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const weekStart = useMemo(() => startOfWeek(selectedDate), [selectedDate])
  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart])

  const {
    profile,
    profiles,
    allTasks,
    archivedTasks,
    setArchivedTasks,
    shifts,
    setShifts,
    leavePeriods,
    setLeavePeriods,
    loadTasks,
    loadArchivedTasks,
    loadShifts,
    loadLeavePeriods,
    refreshAll,
    patchTask,
  } = useBoardData(session, weekStart, showError)

  // Tasks overlapping the selected week, derived from the single task list.
  const tasks = useMemo(() => {
    const from = toIsoDate(weekStart)
    const to = toIsoDate(weekEnd)
    return allTasks.filter((task) => task.task_date <= to && task.end_date >= from)
  }, [allTasks, weekStart, weekEnd])

  useEffect(() => {
    if (!session) return

    // Only follow the calendar when the day actually rolls over (e.g. the app stays
    // open past midnight) and the user was looking at "today". A user browsing
    // another day or week keeps their position.
    const followDayRollover = () => {
      const todayIso = toIsoDate(new Date())
      const previousToday = lastTodayRef.current
      if (todayIso === previousToday) return
      lastTodayRef.current = todayIso
      setSelectedDate((current) => toIsoDate(current) === previousToday ? new Date() : current)
    }

    const refresh = () => {
      followDayRollover()
      refreshAll()
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }

    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', handleVisibility)

    // Realtime keeps data fresh; the timer only watches for midnight.
    const dateCheckTimer = window.setInterval(followDayRollover, 60_000)

    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.clearInterval(dateCheckTimer)
    }
  }, [session, refreshAll])

  useEffect(() => {
    if (!session) return
    getPushState().then(setPushState).catch(() => setPushState('unsupported'))
    syncPushSubscription().catch((error) => console.warn('Could not refresh push subscription:', error))
  }, [session])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'open-task' && typeof event.data.taskId === 'string') {
        setPendingTaskId(event.data.taskId)
        refreshAll()
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [refreshAll])

  useEffect(() => {
    if (!pendingTaskId) return
    if (window.location.search.includes('task=')) {
      const url = new URL(window.location.href)
      url.searchParams.delete('task')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    }
    const task = allTasks.find((item) => item.id === pendingTaskId)
    if (!task) return
    setPendingTaskId(null)
    setSelectedDate(new Date(`${task.task_date}T12:00:00`))
    openEdit(task)
    // openEdit only reads the task it is given.
  }, [pendingTaskId, allTasks])

  async function signOut() {
    // Stop this phone's notifications first, so the next person signing in here does not get them.
    await disablePush().catch(() => undefined)
    await supabase.auth.signOut()
  }

  function openNew(date = selectedDate) {
    setEditing(null)
    setTaskPhotoFiles([])
    setRemovedTaskPhotoPaths([])
    setForm({
      ...EMPTY_FORM,
      task_date: toIsoDate(date),
      end_date: toIsoDate(date),
      owner_id: profile?.id || '',
      assignee_ids: profile?.id ? [profile.id] : [],
    })
    setFormOpen(true)
  }

  function openNewFor(target: Profile, date: Date) {
    setEditing(null)
    setTaskPhotoFiles([])
    setRemovedTaskPhotoPaths([])
    const iso = toIsoDate(date)
    setForm({
      ...EMPTY_FORM,
      task_date: iso,
      end_date: iso,
      owner_id: target.id,
      assignee_ids: [target.id],
    })
    setFormOpen(true)
  }


  function openShiftFor(target: Profile, date: Date) {
    const startDate = toIsoDate(date)
    setEditingShift(null)
    setShiftForm({ ...EMPTY_SHIFT, profile_id: target.id, start_date: startDate, end_date: addIsoDays(startDate, 1) })
    setShiftOpen(true)
  }

  function editShift(shift: Shift) {
    setEditingShift(shift)
    setShiftForm({
      profile_id: shift.profile_id,
      shift_type: shift.shift_type,
      start_date: shift.start_date,
      end_date: shift.end_date,
      start_time: shift.start_time.slice(0, 5),
      end_time: shift.end_time.slice(0, 5),
    })
    setShiftOpen(true)
  }

  async function deleteShift(shift: Shift): Promise<boolean> {
    if (!window.confirm(`Delete ${shift.shift_type === 'duty' ? 'Duty' : 'Stand By'} for ${shift.profile?.username || 'this employee'} on ${shift.start_date}?`)) return false
    setNotice(null)
    const previous = shifts
    setShifts((current) => current.filter((item) => item.id !== shift.id))
    const { error } = await supabase.from('shifts').delete().eq('id', shift.id)
    if (error) {
      setShifts(previous)
      showError(error.message || 'Could not delete Duty / Stand By.')
      return false
    }
    showSuccess(`${shift.shift_type === 'duty' ? 'Duty' : 'Stand By'} deleted.`)
    return true
  }

  async function saveShift(event: FormEvent) {
    event.preventDefault()
    if (!profile || saving) return
    setNotice(null)
    setSaving(true)
    try {
      const normalizedShift = {
        ...shiftForm,
        end_date: addIsoDays(shiftForm.start_date, 1),
        start_time: shiftForm.start_time || '07:30',
        end_time: shiftForm.end_time || '07:30',
      }

      let checkQuery = supabase
        .from('shifts')
        .select('id, shift_type')
        .eq('profile_id', normalizedShift.profile_id)
        .eq('start_date', normalizedShift.start_date)
      if (editingShift) checkQuery = checkQuery.neq('id', editingShift.id)
      const { data: existing, error: checkError } = await checkQuery.maybeSingle()
      if (checkError) throw checkError
      if (existing) {
        throw new Error(`This employee already has ${existing.shift_type === 'duty' ? 'Duty' : 'Stand By'} on this date.`)
      }

      if (editingShift) {
        const { error } = await supabase
          .from('shifts')
          .update(normalizedShift)
          .eq('id', editingShift.id)
        if (error) {
          if (error.code === '23505') throw new Error('This employee already has Duty or Stand By starting on this date.')
          throw error
        }
      } else {
        const { error } = await supabase.from('shifts').insert({ ...normalizedShift, created_by: profile.id })
        if (error) {
          if (error.code === '23505') throw new Error('This employee already has Duty or Stand By starting on this date.')
          throw error
        }
      }
      await loadShifts()
      setShiftOpen(false)
      setEditingShift(null)
      showSuccess(`${shiftForm.shift_type === 'duty' ? 'Duty' : 'Stand By'} ${editingShift ? 'updated' : 'saved'}.`)
    } catch (error: any) {
      showError(error.message || 'Could not save Duty / Stand By.')
    } finally {
      setSaving(false)
    }
  }

  function openEdit(task: Task) {
    setEditing(task)
    setTaskPhotoFiles([])
    setRemovedTaskPhotoPaths([])
    setForm({
      title: task.title,
      description: task.description || '',
      task_date: task.task_date,
      end_date: task.end_date || task.task_date,
      start_time: task.start_time?.slice(0, 5) || '',
      end_time: task.end_time?.slice(0, 5) || '',
      multi_day: (task.end_date || task.task_date) !== task.task_date,
      status: task.status,
      priority: task.priority,
      task_kind: task.task_kind || 'task',
      owner_id: task.owner_id || '',
      // Owner first, so "first assigned = responsible" survives a round trip.
      assignee_ids: [...new Set([...(task.owner_id ? [task.owner_id] : []), ...(task.assignees?.map((item) => item.id) || [])])],
    })
    setFormOpen(true)
  }

  async function saveTask(event: FormEvent) {
    event.preventDefault()
    if (!profile || saving) return
    setNotice(null)
    if (!form.title.trim()) {
      showError('Title is required.')
      return
    }
    const endDate = form.multi_day ? form.end_date : form.task_date
    if (endDate < form.task_date) { showError('End date cannot be before start date.'); return }
    if (!form.multi_day && form.start_time && form.end_time && form.end_time <= form.start_time) { showError('End time must be after start time. Use “Ends on a later day” for overnight tasks.'); return }
    setSaving(true)

    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      task_date: form.task_date,
      end_date: endDate,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      status: form.status,
      priority: form.priority,
      task_kind: 'task',
      // The first assigned person is the owner (the person responsible).
      owner_id: form.assignee_ids[0] || null,
    }

    try {
      let taskId = editing?.id
      if (editing) {
        const { error } = await supabase.from('tasks').update(payload).eq('id', editing.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('tasks')
          .insert({ ...payload, created_by: profile.id })
          .select('id')
          .single()
        if (error) throw error
        taskId = data.id
      }

      if (!taskId) throw new Error('Task could not be saved.')
      // Only touch the people who actually changed, so the task history records
      // real additions and removals instead of everyone being re-added on each save.
      const previousAssigneeIds = editing?.assignees?.map((item) => item.id) || []
      const removedAssigneeIds = previousAssigneeIds.filter((id) => !form.assignee_ids.includes(id))
      const addedAssigneeIds = form.assignee_ids.filter((id) => !previousAssigneeIds.includes(id))
      if (removedAssigneeIds.length) {
        const { error: deleteError } = await supabase.from('task_assignees').delete().eq('task_id', taskId).in('profile_id', removedAssigneeIds)
        if (deleteError) throw deleteError
      }
      if (addedAssigneeIds.length) {
        const { error: insertError } = await supabase.from('task_assignees').insert(
          addedAssigneeIds.map((profileId) => ({ task_id: taskId, profile_id: profileId })),
        )
        if (insertError) throw insertError
      }

      let warning = ''

      const previousImagePaths = taskImagePaths(editing)
      const keptImagePaths = previousImagePaths.filter((path) => !removedTaskPhotoPaths.includes(path))
      if (keptImagePaths.length + taskPhotoFiles.length > 3) throw new Error('A task can have a maximum of 3 photos.')

      const uploadedPaths: string[] = []
      try {
        for (const photoFile of taskPhotoFiles) {
          const compressed = await compressTaskPhoto(photoFile)
          const storagePath = `${taskId}/${crypto.randomUUID()}.jpg`
          const { error: uploadError } = await supabase.storage
            .from('task-images')
            .upload(storagePath, compressed, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false })
          if (uploadError) throw new Error(`Task saved, but photo upload failed: ${uploadError.message}`)
          uploadedPaths.push(storagePath)
        }

        const finalImagePaths = [...keptImagePaths, ...uploadedPaths].slice(0, 3)
        const photosChanged = finalImagePaths.join('|') !== previousImagePaths.join('|')
        if (photosChanged) {
          const { error: photoUpdateError } = await supabase.from('tasks').update({
            image_paths: finalImagePaths,
            image_path: finalImagePaths[0] || null,
          }).eq('id', taskId)
          if (photoUpdateError) throw photoUpdateError
        }

        if (removedTaskPhotoPaths.length) {
          const { error: removeStorageError } = await supabase.storage.from('task-images').remove(removedTaskPhotoPaths)
          if (removeStorageError) warning = `Task saved, but old photo cleanup failed: ${removeStorageError.message}`
        }
      } catch (photoError) {
        if (uploadedPaths.length) await supabase.storage.from('task-images').remove(uploadedPaths)
        throw photoError
      }

      await loadTasks()
      flushPushNotifications()
      setFormOpen(false)
      if (warning) showError(warning)
      else showSuccess(editing ? 'Task changes saved.' : 'Task created.')
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Task could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function openLeave(date = selectedDate) {
    const iso = toIsoDate(date)
    setEditingLeave(null)
    setLeaveForm({ ...EMPTY_LEAVE, profile_id: profile?.id || '', start_date: iso, end_date: iso })
    setLeaveOpen(true)
  }

  function editLeave(leave: LeavePeriod) {
    setEditingLeave(leave)
    setLeaveForm({
      profile_id: leave.profile_id,
      leave_type: leave.leave_type || 'other',
      start_date: leave.start_date,
      end_date: leave.end_date,
      note: leave.note || '',
    })
    setLeaveOpen(true)
  }

  async function saveLeave(event: FormEvent) {
    event.preventDefault()
    if (!profile || saving) return
    if (!leaveForm.profile_id) { showError('Select an employee.'); return }
    if (profile.role !== 'admin' && leaveForm.profile_id !== profile.id) { showError('You can only add or edit your own leave.'); return }
    if (leaveForm.end_date < leaveForm.start_date) { showError('Leave end date cannot be before start date.'); return }
    setSaving(true)
    const payload = {
      profile_id: leaveForm.profile_id,
      leave_type: leaveForm.leave_type,
      start_date: leaveForm.start_date,
      end_date: leaveForm.end_date,
      note: leaveForm.note.trim() || null,
    }
    const { error } = editingLeave
      ? await supabase.from('leave_periods').update(payload).eq('id', editingLeave.id)
      : await supabase.from('leave_periods').insert({ ...payload, created_by: profile.id })
    setSaving(false)
    if (error) {
      showError(/row-level security/i.test(error.message) ? 'You can only add or edit your own leave.' : error.message)
      return
    }
    await loadLeavePeriods()
    setLeaveOpen(false)
    setEditingLeave(null)
    showSuccess(editingLeave ? 'Leave period updated.' : 'Leave period created.')
  }

  async function deleteLeave(leave: LeavePeriod) {
    if (profile?.role !== 'admin') return
    const employee = leave.profile?.username || 'this employee'
    if (!window.confirm(`Delete leave for ${employee} (${leave.start_date} to ${leave.end_date})?`)) return

    const previous = leavePeriods
    setLeavePeriods((current) => current.filter((item) => item.id !== leave.id))
    const { error } = await supabase.from('leave_periods').delete().eq('id', leave.id)
    if (error) {
      setLeavePeriods(previous)
      showError(error.message)
      return
    }
    showSuccess('Leave period deleted.')
  }

  async function quickStatus(task: Task, status: TaskStatus) {
    const previousStatus = task.status
    patchTask(task.id, (item) => ({ ...item, status }))

    const { error } = await supabase.from('tasks').update({ status }).eq('id', task.id)
    if (error) {
      patchTask(task.id, (item) => ({ ...item, status: previousStatus }))
      showError(error.message)
      return
    }
    flushPushNotifications()
    showSuccess(status === 'completed' ? `“${task.title}” completed.` : status === 'in_progress' ? `“${task.title}” started.` : 'Task updated.')
  }

  async function removeTask(task: Task): Promise<boolean> {
    if (!window.confirm(`Move "${task.title}" to trash?`)) return false

    // Optimistic update: remove the card immediately instead of waiting for Realtime/refetch.
    patchTask(task.id, () => null)

    const { error } = await supabase
      .from('tasks')
      .update({ deleted_at: new Date().toISOString(), deleted_by: profile?.id })
      .eq('id', task.id)

    if (error) {
      await loadTasks()
      showError(error.message)
      return false
    }
    setFormOpen(false)
    flushPushNotifications()
    showSuccess('Task moved to trash.')
    loadArchivedTasks().catch((error) => showError(error.message || "Could not refresh trash."))
    return true
  }

  async function restoreTask(task: Task) {
    const { error } = await supabase
      .from('tasks')
      .update({ deleted_at: null, deleted_by: null })
      .eq('id', task.id)
    if (error) {
      showError(error.message)
      return
    }
    setArchivedTasks((current) => current.filter((item) => item.id !== task.id))
    await loadTasks()
    flushPushNotifications()
    showSuccess('Task restored.')
  }

  async function permanentlyDeleteTask(task: Task) {
    if (!window.confirm(`Permanently delete "${task.title}"? This cannot be undone.`)) return
    const { error } = await supabase.from('tasks').delete().eq('id', task.id)
    if (error) {
      showError(error.message)
      return
    }
    const imagePaths = taskImagePaths(task)
    if (imagePaths.length) {
      const { error: storageError } = await supabase.storage.from('task-images').remove(imagePaths)
      if (storageError) showError(`Task deleted, but photo cleanup failed: ${storageError.message}`)
    }
    setArchivedTasks((current) => current.filter((item) => item.id !== task.id))
    if (!imagePaths.length) showSuccess('Task permanently deleted.')
  }

  if (loading) return <div className="splash">Loading…</div>
  if (!session) return <Login users={USERS} />

  const todayIso = toIsoDate(new Date())
  const selectedIso = toIsoDate(selectedDate)
  const isViewingToday = selectedIso === todayIso
  const isCurrentWeek = toIsoDate(weekStart) === toIsoDate(startOfWeek(new Date()))
  const normalizedQuery = searchQuery.trim().toLowerCase()
  const matchesSearch = (task: Task) => !normalizedQuery || [
    task.title,
    task.description || '',
    task.owner?.username || '',
    ...(task.assignees?.map((item) => item.username) || []),
  ].some((value) => value.toLowerCase().includes(normalizedQuery))
  const matches = (task: Task) => matchesSearch(task) && (scope === 'all' || isMineTask(task, profile?.id))
  // Active tasks first (by time), finished ones sink to the bottom.
  const byActiveThenTime = (a: Task, b: Task) => Number(!ACTIVE(a)) - Number(!ACTIVE(b)) || (a.start_time || '').localeCompare(b.start_time || '')

  const filteredWeekTasks = tasks.filter(matches)
  const dayTasks = filteredWeekTasks.filter((task) => taskOccursOnDate(task, selectedIso)).sort(byActiveThenTime)
  const overdueTasks = allTasks.filter((task) => isOverdue(task, todayIso) && matches(task)).sort(sortByStart)

  const myAllTasks = allTasks.filter((task) => isMineTask(task, profile?.id))
  const myOpenToday = myAllTasks.filter((task) => ACTIVE(task) && taskOccursOnDate(task, todayIso))
  const myOverdue = myAllTasks.filter((task) => isOverdue(task, todayIso))
  const myDoneToday = myAllTasks.filter((task) => task.status === 'completed' && taskOccursOnDate(task, todayIso))
  const myNext = myAllTasks
    .filter((task) => ACTIVE(task) && task.end_date >= todayIso)
    .sort((a, b) => `${a.task_date} ${a.start_time || '23:59'}`.localeCompare(`${b.task_date} ${b.start_time || '23:59'}`))[0] || null

  const myListTasks = myAllTasks.filter(matchesSearch)
  const myLists = {
    overdue: myListTasks.filter((task) => isOverdue(task, todayIso)).sort(sortByStart),
    today: myListTasks.filter((task) => ACTIVE(task) && task.end_date >= todayIso && taskOccursOnDate(task, todayIso)).sort(sortByStart),
    upcoming: myListTasks.filter((task) => ACTIVE(task) && task.task_date > todayIso).sort(sortByStart),
    done: myListTasks.filter((task) => !ACTIVE(task)).sort((a, b) => b.end_date.localeCompare(a.end_date)).slice(0, 30),
  }

  const dayShifts = shifts.filter((shift) => shift.start_date === selectedIso)
  const dayLeaves = leavePeriods.filter((leave) => leave.start_date <= selectedIso && leave.end_date >= selectedIso)
  const teamDay = {
    duty: dayShifts.filter((shift) => shift.shift_type === 'duty'),
    standby: dayShifts.filter((shift) => shift.shift_type === 'standby'),
    leave: dayLeaves,
    present: Math.max(0, profiles.length - new Set(dayLeaves.map((leave) => leave.profile_id)).size),
  }

  const adminStats = profile?.role === 'admin' ? {
    active: allTasks.filter(ACTIVE).length,
    overdue: allTasks.filter((task) => isOverdue(task, todayIso)).length,
    thisWeek: tasks.filter(ACTIVE).length,
  } : null

  const showDateNav = view === 'day' || view === 'week' || (view === 'team' && teamTab === 'board')
  const stepDays = view === 'day' ? 1 : 7
  const atCurrent = view === 'day' ? isViewingToday : isCurrentWeek
  const title = view === 'day'
    ? (isViewingToday ? 'Today' : formatLongDay(selectedDate))
    : view === 'week' || view === 'team' ? formatWeekRange(weekStart, weekEnd) : 'My Tasks'
  const eyebrow = view === 'day' ? (isViewingToday ? formatLongDay(selectedDate) : 'Day') : view === 'week' ? 'Week' : view === 'team' ? 'Team' : 'IMP Weekly Board'

  const taskListProps = { todayIso, onEdit: openEdit, onStatus: quickStatus }

  function goTo(next: typeof view) {
    setView(next)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
        </div>
        <div className="topbar-actions">
          {pushState && pushState !== 'unsupported' && (
            <button className={`icon-button ${pushState === 'on' ? 'is-on' : ''}`} onClick={() => setNotificationsOpen(true)} aria-label={`Notifications ${pushState === 'on' ? 'on' : 'off'}`} title="Notifications">
              {pushState === 'on' ? <BellRing size={19} /> : <Bell size={19} />}
            </button>
          )}
          <button className="icon-button" onClick={signOut} aria-label={`Sign out ${profile?.username || ''}`} title="Sign out">
            <LogOut size={19} />
          </button>
        </div>
      </header>

      {notice && (
        <div className={`notice notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.kind === 'error' ? <CircleAlert size={18} /> : <Check size={18} />}
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss"><X size={18} /></button>
        </div>
      )}

      {showDateNav && (
        <div className="date-nav">
          <button onClick={() => setSelectedDate(addDays(selectedDate, -stepDays))} aria-label={view === 'day' ? 'Previous day' : 'Previous week'}>
            <ChevronLeft />
          </button>
          <button className={`today-button ${atCurrent ? 'is-current' : ''}`} onClick={() => setSelectedDate(new Date())} disabled={atCurrent}>
            {atCurrent ? (view === 'day' ? formatDay(selectedDate) : 'This week') : (view === 'day' ? 'Back to today' : 'Back to this week')}
          </button>
          <button onClick={() => setSelectedDate(addDays(selectedDate, stepDays))} aria-label={view === 'day' ? 'Next day' : 'Next week'}>
            <ChevronRight />
          </button>
        </div>
      )}

      <main>
        {view === 'day' && (<>
          {isViewingToday && profile && (
            <TodaySummary
              openToday={myOpenToday.length}
              overdue={myOverdue.length}
              doneToday={myDoneToday.length}
              next={myNext}
              todayIso={todayIso}
              onOpenMine={() => goTo('mine')}
              onOpenTask={openEdit}
            />
          )}
          <TeamStrip day={teamDay} onOpen={() => { setTeamTab('board'); goTo('team') }} />
          <TaskToolbar query={searchQuery} setQuery={setSearchQuery} scope={scope} setScope={setScope} />

          {isViewingToday && overdueTasks.length > 0 && (
            <TaskSection title="Overdue" count={overdueTasks.length} tone="danger">
              <TaskList tasks={overdueTasks} showDate {...taskListProps} />
            </TaskSection>
          )}

          <TaskSection title={isViewingToday ? 'Today' : formatDay(selectedDate)} count={dayTasks.filter(ACTIVE).length}>
            {dayTasks.length
              ? <TaskList tasks={dayTasks} selectedDate={selectedIso} {...taskListProps} />
              : <EmptyState text={normalizedQuery || scope === 'mine' ? 'No matching tasks.' : 'Nothing scheduled for this day.'} action={<button className="secondary-button" onClick={() => openNew()}><Plus size={17} /> Add task</button>} />}
          </TaskSection>
        </>)}

        {view === 'week' && (<>
          <TaskToolbar query={searchQuery} setQuery={setSearchQuery} scope={scope} setScope={setScope} />
          <div className="week-strip">
            {Array.from({ length: 7 }, (_, index) => {
              const date = addDays(weekStart, index)
              const dateIso = toIsoDate(date)
              const items = filteredWeekTasks.filter((task) => taskOccursOnDate(task, dateIso)).sort(byActiveThenTime)
              const leaves = leavePeriods.filter((leave) => leave.start_date <= dateIso && leave.end_date >= dateIso)
              const isToday = dateIso === todayIso
              const isPast = dateIso < todayIso
              return (
                <section className={`day-section ${isToday ? 'is-today' : ''} ${isPast ? 'is-past' : ''} ${items.length ? '' : 'is-empty'}`} key={dateIso}>
                  <div className="day-heading">
                    <button className="day-heading-title" onClick={() => { setSelectedDate(date); goTo('day') }}>
                      <span>{formatDay(date)}</span>
                      {isToday && <em>Today</em>}
                      {items.some(ACTIVE) && <strong title="Open tasks">{items.filter(ACTIVE).length}</strong>}
                    </button>
                    {!items.length && <span className="day-empty-label">No tasks</span>}
                    <button className="day-add" onClick={() => openNew(date)} aria-label={`Add task on ${formatLongDay(date)}`}><Plus size={18} /></button>
                  </div>
                  {leaves.length > 0 && <div className="day-leave-line"><Palmtree size={14} /> On leave: {leaves.map((leave) => leave.profile?.username).filter(Boolean).join(', ')}</div>}
                  {items.length > 0 && <TaskList tasks={items} selectedDate={dateIso} compact {...taskListProps} />}
                </section>
              )
            })}
          </div>
        </>)}

        {view === 'mine' && (<>
          <TaskToolbar query={searchQuery} setQuery={setSearchQuery} />
          {myLists.overdue.length > 0 && <TaskSection title="Overdue" count={myLists.overdue.length} tone="danger"><TaskList tasks={myLists.overdue} showDate {...taskListProps} /></TaskSection>}
          <TaskSection title="Today" count={myLists.today.length}>
            {myLists.today.length ? <TaskList tasks={myLists.today} selectedDate={todayIso} {...taskListProps} /> : <EmptyState text="Nothing left for today." />}
          </TaskSection>
          <TaskSection title="Upcoming" count={myLists.upcoming.length}>
            {myLists.upcoming.length ? <TaskList tasks={myLists.upcoming} showDate {...taskListProps} /> : <EmptyState text="No upcoming tasks." />}
          </TaskSection>
          {myLists.done.length > 0 && (
            <details className="done-section">
              <summary><span>Completed & cancelled</span><span className="section-count">{myLists.done.length}</span><ChevronDown size={18} /></summary>
              <TaskList tasks={myLists.done} showDate compact {...taskListProps} />
            </details>
          )}
        </>)}

        {view === 'team' && (<>
          <div className="segmented team-tabs" role="tablist" aria-label="Team view">
            <button role="tab" aria-selected={teamTab === 'board'} className={teamTab === 'board' ? 'active' : ''} onClick={() => setTeamTab('board')}>Planning board</button>
            <button role="tab" aria-selected={teamTab === 'leave'} className={teamTab === 'leave' ? 'active' : ''} onClick={() => setTeamTab('leave')}>Leave</button>
          </div>

          {teamTab === 'board' && (<>
            {adminStats && (
              <AdminSummary
                stats={adminStats}
                archivedCount={archivedTasks.length}
                onOpenArchive={() => setArchiveOpen(true)}
              />
            )}
            <PlanningBoard
              profiles={profiles}
              tasks={tasks}
              leaves={leavePeriods}
              shifts={shifts}
              weekStart={weekStart}
              onAssign={openNewFor}
              onAddShift={openShiftFor}
              onEditShift={editShift}
              onDeleteShift={deleteShift}
              onEdit={openEdit}
            />
          </>)}

          {teamTab === 'leave' && (
            <LeavePage leaves={leavePeriods} viewer={profile} onAdd={() => openLeave()} onEdit={editLeave} onDelete={deleteLeave} />
          )}
        </>)}
      </main>

      {view !== 'team' && <button className="fab" onClick={() => openNew(view === 'day' ? selectedDate : new Date())} aria-label="Add task"><Plus /></button>}

      <nav className="bottom-nav">
        <button className={view === 'day' ? 'active' : ''} onClick={() => goTo('day')} aria-current={view === 'day' ? 'page' : undefined}>
          <CalendarDays size={21} /><span>Today</span>
        </button>
        <button className={view === 'mine' ? 'active' : ''} onClick={() => goTo('mine')} aria-current={view === 'mine' ? 'page' : undefined}>
          <UserRound size={21} /><span>My Tasks</span>
          {myOverdue.length > 0 && <i className="nav-badge" aria-label={`${myOverdue.length} overdue`}>{myOverdue.length}</i>}
        </button>
        <button className={view === 'week' ? 'active' : ''} onClick={() => goTo('week')} aria-current={view === 'week' ? 'page' : undefined}>
          <CalendarRange size={21} /><span>Week</span>
        </button>
        <button className={view === 'team' ? 'active' : ''} onClick={() => goTo('team')} aria-current={view === 'team' ? 'page' : undefined}>
          <UsersRound size={21} /><span>Team</span>
        </button>
      </nav>

      {archiveOpen && (
        <ArchiveModal
          tasks={archivedTasks}
          onClose={() => setArchiveOpen(false)}
          onRestore={restoreTask}
          onDelete={permanentlyDeleteTask}
        />
      )}

      {formOpen && (
        <TaskModal
          form={form}
          setForm={setForm}
          profiles={profiles}
          editing={editing}
          onClose={() => setFormOpen(false)}
          onSubmit={saveTask}
          onDelete={editing ? () => removeTask(editing) : undefined}
          saving={saving}
          photoFiles={taskPhotoFiles}
          setPhotoFiles={setTaskPhotoFiles}
          removedPhotoPaths={removedTaskPhotoPaths}
          setRemovedPhotoPaths={setRemovedTaskPhotoPaths}
        />
      )}

      {shiftOpen && <ShiftModal form={shiftForm} setForm={setShiftForm} profiles={profiles} editing={Boolean(editingShift)} onClose={() => { setShiftOpen(false); setEditingShift(null) }} onSubmit={saveShift} saving={saving} />}

      {notificationsOpen && <NotificationsModal onClose={() => setNotificationsOpen(false)} onState={setPushState} showSuccess={showSuccess} showError={showError} />}
      {leaveOpen && <LeaveModal form={leaveForm} setForm={setLeaveForm} profiles={profiles} viewer={profile} editing={Boolean(editingLeave)} onClose={() => { setLeaveOpen(false); setEditingLeave(null) }} onSubmit={saveLeave} saving={saving} />}
    </div>
  )
}

export default App
