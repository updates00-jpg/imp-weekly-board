import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CalendarDays,
  CalendarRange,
  Camera,
  ChevronDown,
  Image as ImageIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  UsersRound,
  LogOut,
  Plus,
  Pencil,
  Search,
  ArchiveRestore,
  Trash2,
  UserRound,
  Palmtree,
  X,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { supabase, usernameToEmail } from './supabase'
import type { LeaveFormData, LeavePeriod, Profile, Shift, ShiftFormData, ShiftType, Task, TaskFormData, TaskPriority, TaskStatus } from './types'
import { addDays, formatDay, formatLongDay, formatWeekRange, isSameDay, startOfWeek, toIsoDate } from './date'

const USERS = Array.from({ length: 15 }, (_, index) => `IMP-${index + 1}`)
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

const LEAVE_LABELS = { annual: 'Annual leave', sick: 'Sick leave', training: 'Training', other: 'Other absence' } as const

const STATUS_LABELS: Record<TaskStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
}


const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}

const ACTIVE = (task: Task) => task.status !== 'completed' && task.status !== 'cancelled'
const isMineTask = (task: Task, profileId?: string) => Boolean(profileId) && (task.owner_id === profileId || Boolean(task.assignees?.some((item) => item.id === profileId)))
const sortByStart = (a: Task, b: Task) => `${a.task_date} ${a.start_time || '00:00'}`.localeCompare(`${b.task_date} ${b.start_time || '00:00'}`)

function mapTaskRows(rows: any[] | null): Task[] {
  return (rows || []).map((row: any) => ({
    ...row,
    assignees: (row.task_assignees || []).map((item: any) => item.profile).filter(Boolean),
  })) as Task[]
}

function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(year, month - 1, day, 12))
}

function addIsoDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return toIsoDate(new Date(year, month - 1, day + days, 12))
}

function localTimestamp(date: string, time: string, endBoundary = false): number {
  const [year, month, day] = date.split('-').map(Number)
  const normalizedTime = time || (endBoundary ? '23:59:59' : '00:00:00')
  const [hour = 0, minute = 0, second = 0] = normalizedTime.split(':').map(Number)
  return new Date(year, month - 1, day, hour, minute, second, endBoundary && !time ? 999 : 0).getTime()
}

function intervalFor(entry: Pick<Task, 'task_date' | 'end_date' | 'start_time' | 'end_time'> | TaskFormData) {
  const start = localTimestamp(entry.task_date, entry.start_time || '', false)
  let end = localTimestamp(entry.end_date || entry.task_date, entry.end_time || '', true)
  // A zero-length explicit interval is invalid, but keep comparisons stable while editing.
  if (end < start) end = start
  return { start, end }
}

function intervalsOverlap(
  left: Pick<Task, 'task_date' | 'end_date' | 'start_time' | 'end_time'> | TaskFormData,
  right: Pick<Task, 'task_date' | 'end_date' | 'start_time' | 'end_time'> | TaskFormData,
): boolean {
  const a = intervalFor(left)
  const b = intervalFor(right)
  // Strict comparison allows one duty to start exactly when another one ends.
  return a.start < b.end && b.start < a.end
}

function taskOccursOnDate(task: Task, isoDate: string): boolean {
  const [year, month, day] = isoDate.split('-').map(Number)
  const dayStart = new Date(year, month - 1, day, 0, 0, 0, 0).getTime()
  const nextDayStart = new Date(year, month - 1, day + 1, 0, 0, 0, 0).getTime()
  const interval = intervalFor(task)
  return interval.start < nextDayStart && interval.end > dayStart
}

function taskImagePaths(task: Pick<Task, 'image_path' | 'image_paths'> | null | undefined): string[] {
  if (!task) return []
  if (Array.isArray(task.image_paths) && task.image_paths.length) return task.image_paths.filter(Boolean).slice(0, 3)
  return task.image_path ? [task.image_path] : []
}

async function compressTaskPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Select an image file.')
  if (file.size > 35 * 1024 * 1024) throw new Error('The original photo is too large (maximum 35 MB).')

  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Could not read this photo.'))
      img.src = objectUrl
    })

    // JPEG encoding is intentionally used here because iOS/Safari is more
    // predictable with canvas JPEG output than WebP encoding.
    const targetBytes = 3.2 * 1024 * 1024
    const maxSides = [1600, 1400, 1200, 1000, 850, 700, 600]
    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42, 0.34]

    const renderJpeg = async (maxSide: number, quality: number): Promise<Blob> => {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare the photo.')

      // JPEG has no alpha channel; fill white first so transparent PNGs do not turn black.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)

      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => blob ? resolve(blob) : reject(new Error('Could not compress the photo.')),
          'image/jpeg',
          quality,
        )
      })
    }

    let smallest: Blob | null = null
    for (const maxSide of maxSides) {
      for (const quality of qualities) {
        const blob = await renderJpeg(maxSide, quality)
        if (!smallest || blob.size < smallest.size) smallest = blob
        if (blob.size <= targetBytes) return blob
      }
    }

    if (smallest && smallest.size <= 4 * 1024 * 1024) return smallest
    throw new Error('This photo could not be reduced below 4 MB. Please choose another image.')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [personalTasks, setPersonalTasks] = useState<Task[]>([])
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [view, setView] = useState<'day' | 'week' | 'mine' | 'team'>('day')
  const [teamTab, setTeamTab] = useState<'board' | 'leave'>('board')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [notice, setNotice] = useState<{ text: string; kind: 'success' | 'error' } | null>(null)
  const lastTodayRef = useRef(toIsoDate(new Date()))
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [form, setForm] = useState<TaskFormData>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [adminTasks, setAdminTasks] = useState<Task[]>([])
  const [archivedTasks, setArchivedTasks] = useState<Task[]>([])
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [leavePeriods, setLeavePeriods] = useState<LeavePeriod[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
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

  const loadProfiles = useCallback(async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, role, active')
      .eq('active', true)
      .order('username')
    if (error) throw error
    setProfiles((data || []) as Profile[])
  }, [])

  const loadCurrentProfile = useCallback(async () => {
    if (!session) return
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, role, active')
      .eq('id', session.user.id)
      .single()
    if (error) throw error
    setProfile(data as Profile)
  }, [session])

  const weekStart = useMemo(() => startOfWeek(selectedDate), [selectedDate])
  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart])

  const loadPersonalTasks = useCallback(async () => {
    if (!session) {
      setPersonalTasks([])
      return
    }

    const { data, error } = await supabase
      .from('tasks')
      .select(`
        *,
        owner:profiles!tasks_owner_id_fkey(id, username, role, active),
        task_assignees(profile:profiles(id, username, role, active))
      `)
      .is('deleted_at', null)
      .order('task_date')
      .order('start_time', { nullsFirst: true })

    if (error) throw error
    setPersonalTasks(mapTaskRows(data))
  }, [session])

  const loadAdminTasks = useCallback(async () => {
    if (!session || profile?.role !== 'admin') {
      setAdminTasks([])
      return
    }

    const { data, error } = await supabase
      .from('tasks')
      .select(`
        id,
        title,
        description,
        task_date,
        end_date,
        start_time,
        end_time,
        status,
        priority,
        task_kind,
        owner_id,
        created_by,
        created_at,
        updated_at,
        deleted_at,
        image_path,
        image_paths,
        owner:profiles!tasks_owner_id_fkey(id, username, role, active),
        task_assignees(profile:profiles(id, username, role, active))
      `)
      .is('deleted_at', null)
      .order('task_date')

    if (error) throw error

    setAdminTasks(mapTaskRows(data))
  }, [session, profile?.role])

  const loadArchivedTasks = useCallback(async () => {
    if (!session || profile?.role !== 'admin') {
      setArchivedTasks([])
      return
    }

    const { data, error } = await supabase
      .from('tasks')
      .select(`
        *,
        owner:profiles!tasks_owner_id_fkey(id, username, role, active),
        task_assignees(profile:profiles(id, username, role, active))
      `)
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })

    if (error) throw error
    setArchivedTasks(mapTaskRows(data))
  }, [session, profile?.role])

  const loadTasks = useCallback(async () => {
    if (!session) return
    const from = toIsoDate(weekStart)
    const to = toIsoDate(weekEnd)
    const { data, error } = await supabase
      .from('tasks')
      .select(`
        *,
        owner:profiles!tasks_owner_id_fkey(id, username, role, active),
        task_assignees(profile:profiles(id, username, role, active))
      `)
      .is('deleted_at', null)
      .lte('task_date', to)
      .gte('end_date', from)
      .order('task_date')
      .order('start_time', { nullsFirst: true })
    if (error) throw error

    setTasks(mapTaskRows(data))
  }, [session, weekStart, weekEnd])


  const loadShifts = useCallback(async () => {
    if (!session) { setShifts([]); return }
    const from = toIsoDate(addDays(weekStart, -1))
    const to = toIsoDate(weekEnd)
    const { data, error } = await supabase
      .from('shifts')
      .select('*, profile:profiles!shifts_profile_id_fkey(id, username, role, active)')
      .gte('start_date', from)
      .lte('start_date', to)
      .order('start_date')
      .order('start_time')
    if (error) throw error
    setShifts((data || []) as Shift[])
  }, [session, weekStart, weekEnd])


  const loadLeavePeriods = useCallback(async () => {
    if (!session) { setLeavePeriods([]); return }
    // The dedicated Leave tab must show every leave record, not only records
    // overlapping the currently selected week. Day/week views filter this
    // complete list locally for the date being displayed.
    const { data, error } = await supabase
      .from('leave_periods')
      .select('*, profile:profiles!leave_periods_profile_id_fkey(id, username, role, active)')
      .order('start_date')
    if (error) throw error
    setLeavePeriods((data || []) as LeavePeriod[])
  }, [session])

  useEffect(() => {
    if (!session) {
      setProfile(null)
      setTasks([])
      return
    }
    Promise.all([loadCurrentProfile(), loadProfiles(), loadTasks(), loadPersonalTasks(), loadLeavePeriods(), loadShifts()]).catch((error) => {
      showError(error.message || 'Could not load data.')
    })
  }, [session, loadCurrentProfile, loadProfiles, loadTasks, loadPersonalTasks, loadLeavePeriods, loadShifts])


  useEffect(() => {
    if (profile?.role !== 'admin') {
      setAdminTasks([])
      return
    }
    Promise.all([loadAdminTasks(), loadArchivedTasks()]).catch((error) => showError(error.message || 'Could not load admin data.'))
  }, [profile?.role, loadAdminTasks, loadArchivedTasks])

  useEffect(() => {
    if (!session) return

    // Only follow the calendar when the day actually rolls over (e.g. the app stays
    // open past midnight) and the user was looking at "today". A user browsing
    // another day or week keeps their position.
    const followDayRollover = () => {
      const todayIso = toIsoDate(new Date())
      const previousToday = lastTodayRef.current
      if (todayIso === previousToday) return false
      lastTodayRef.current = todayIso
      setSelectedDate((current) => toIsoDate(current) === previousToday ? new Date() : current)
      return true
    }

    const refresh = () => {
      followDayRollover()
      Promise.all([loadTasks(), loadPersonalTasks(), loadLeavePeriods(), loadShifts()]).catch((error) => showError(error.message || 'Could not refresh tasks.'))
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
  }, [session, loadTasks, loadPersonalTasks, loadLeavePeriods, loadShifts])

  useEffect(() => {
    if (!session) return
    const channel = supabase
      .channel('weekly-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        loadTasks()
        loadPersonalTasks()
        if (profile?.role === 'admin') { loadAdminTasks(); loadArchivedTasks() }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_periods' }, () => { loadLeavePeriods() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts' }, () => { loadShifts() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, () => {
        loadTasks()
        loadPersonalTasks()
        if (profile?.role === 'admin') { loadAdminTasks(); loadArchivedTasks() }
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [session, profile?.role, loadTasks, loadPersonalTasks, loadAdminTasks, loadArchivedTasks, loadLeavePeriods, loadShifts])

  useEffect(() => {
    if (notice?.kind !== 'success') return
    const timer = window.setTimeout(() => setNotice(null), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  function showSuccess(text: string) { setNotice({ text, kind: 'success' }) }
  function showError(text: string) { setNotice({ text, kind: 'error' }) }

  /** Apply a change to a task in every local list so all views and counters agree immediately. */
  function patchTaskEverywhere(taskId: string, change: (task: Task) => Task | null) {
    const apply = (list: Task[]) => list.flatMap((item) => {
      if (item.id !== taskId) return [item]
      const next = change(item)
      return next ? [next] : []
    })
    setTasks(apply)
    setPersonalTasks(apply)
    setAdminTasks(apply)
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
      const { error: deleteError } = await supabase.from('task_assignees').delete().eq('task_id', taskId)
      if (deleteError) throw deleteError

      if (form.assignee_ids.length) {
        const { error: insertError } = await supabase.from('task_assignees').insert(
          form.assignee_ids.map((profileId) => ({ task_id: taskId, profile_id: profileId })),
        )
        if (insertError) throw insertError
      }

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
        const { error: photoUpdateError } = await supabase.from('tasks').update({
          image_paths: finalImagePaths,
          image_path: finalImagePaths[0] || null,
        }).eq('id', taskId)
        if (photoUpdateError) throw photoUpdateError

        if (removedTaskPhotoPaths.length) {
          const { error: removeStorageError } = await supabase.storage.from('task-images').remove(removedTaskPhotoPaths)
          if (removeStorageError) showError(`Task saved, but old photo cleanup failed: ${removeStorageError.message}`)
        }
      } catch (photoError) {
        if (uploadedPaths.length) await supabase.storage.from('task-images').remove(uploadedPaths)
        throw photoError
      }

      await Promise.all([loadTasks(), loadPersonalTasks(), profile.role === 'admin' ? loadAdminTasks() : Promise.resolve()])
      setFormOpen(false)
      showSuccess(editing ? 'Task changes saved.' : 'Task created.')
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
      leave_type: leave.leave_type,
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
    if (error) { showError(error.message); return }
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
    patchTaskEverywhere(task.id, (item) => ({ ...item, status }))

    const { error } = await supabase.from('tasks').update({ status }).eq('id', task.id)
    if (error) {
      patchTaskEverywhere(task.id, (item) => ({ ...item, status: previousStatus }))
      showError(error.message)
      return
    }
    showSuccess(status === 'completed' ? `“${task.title}” completed.` : status === 'in_progress' ? `“${task.title}” started.` : 'Task updated.')
  }

  async function removeTask(task: Task): Promise<boolean> {
    if (!window.confirm(`Move "${task.title}" to trash?`)) return false

    // Optimistic update: remove the card immediately instead of waiting for Realtime/refetch.
    patchTaskEverywhere(task.id, () => null)

    const { error } = await supabase
      .from('tasks')
      .update({ deleted_at: new Date().toISOString(), deleted_by: profile?.id })
      .eq('id', task.id)

    if (error) {
      await Promise.all([loadTasks(), loadPersonalTasks()])
      showError(error.message)
      return false
    }
    setFormOpen(false)
    showSuccess('Task moved to trash.')
    if (profile?.role === 'admin') loadArchivedTasks()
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
    await Promise.all([loadTasks(), loadPersonalTasks(), loadAdminTasks()])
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
  const overdueTasks = personalTasks.filter((task) => ACTIVE(task) && task.end_date < todayIso && matches(task)).sort(sortByStart)

  const myAllTasks = personalTasks.filter((task) => isMineTask(task, profile?.id))
  const myOpenToday = myAllTasks.filter((task) => ACTIVE(task) && taskOccursOnDate(task, todayIso))
  const myOverdue = myAllTasks.filter((task) => ACTIVE(task) && task.end_date < todayIso)
  const myDoneToday = myAllTasks.filter((task) => task.status === 'completed' && taskOccursOnDate(task, todayIso))
  const myNext = myAllTasks
    .filter((task) => ACTIVE(task) && task.end_date >= todayIso)
    .sort((a, b) => `${a.task_date} ${a.start_time || '23:59'}`.localeCompare(`${b.task_date} ${b.start_time || '23:59'}`))[0] || null

  const myListTasks = myAllTasks.filter(matchesSearch)
  const myLists = {
    overdue: myListTasks.filter((task) => ACTIVE(task) && task.end_date < todayIso).sort(sortByStart),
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
    active: adminTasks.filter(ACTIVE).length,
    overdue: adminTasks.filter((task) => ACTIVE(task) && task.end_date < todayIso).length,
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
        <button className="icon-button" onClick={() => supabase.auth.signOut()} aria-label={`Sign out ${profile?.username || ''}`} title="Sign out">
          <LogOut size={19} />
        </button>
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
            <LeavePage leaves={leavePeriods} onAdd={() => openLeave()} onEdit={editLeave} onDelete={deleteLeave} canDelete={profile?.role === 'admin'} />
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

      {leaveOpen && <LeaveModal form={leaveForm} setForm={setLeaveForm} profiles={profiles} editing={Boolean(editingLeave)} onClose={() => { setLeaveOpen(false); setEditingLeave(null) }} onSubmit={saveLeave} saving={saving} />}
    </div>
  )
}

/** Backdrop + Escape handling shared by every sheet. Forms opt out of backdrop dismissal so typed data is not lost by a stray tap. */
function Modal({ onClose, dismissOnBackdrop = false, children }: { onClose: () => void; dismissOnBackdrop?: boolean; children: ReactNode }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (dismissOnBackdrop && event.target === event.currentTarget) onClose() }}>
      {children}
    </div>
  )
}

function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return <div className="empty-state"><span>{text}</span>{action}</div>
}

function TaskSection({ title, count, tone, children }: { title: string; count?: number; tone?: 'danger'; children: ReactNode }) {
  return (
    <section className={`task-section ${tone ? `tone-${tone}` : ''}`}>
      <h2 className="section-title"><span>{title}</span>{count !== undefined && <span className="section-count">{count}</span>}</h2>
      {children}
    </section>
  )
}

function TaskToolbar({ query, setQuery, scope, setScope }: {
  query: string
  setQuery: (value: string) => void
  scope?: 'all' | 'mine'
  setScope?: (value: 'all' | 'mine') => void
}) {
  return (
    <section className="task-tools" aria-label="Task filters">
      <label className="search-box">
        <Search size={18} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tasks or IMP…" aria-label="Search tasks" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={16} /></button>}
      </label>
      {scope && setScope && (
        <div className="segmented scope-switch" aria-label="Show tasks for">
          <button type="button" className={scope === 'all' ? 'active' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Everyone</button>
          <button type="button" className={scope === 'mine' ? 'active' : ''} aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>Mine</button>
        </div>
      )}
    </section>
  )
}

function TodaySummary({ openToday, overdue, doneToday, next, todayIso, onOpenMine, onOpenTask }: {
  openToday: number
  overdue: number
  doneToday: number
  next: Task | null
  todayIso: string
  onOpenMine: () => void
  onOpenTask: (task: Task) => void
}) {
  const nextWhen = next
    ? `${next.task_date <= todayIso ? 'Today' : formatShortDate(next.task_date)}${next.start_time ? ` · ${next.start_time.slice(0, 5)}` : ''}`
    : ''
  return (
    <section className="today-summary" aria-label="My day">
      <div className="summary-stats">
        <button type="button" onClick={onOpenMine}><strong>{openToday}</strong><span>To do today</span></button>
        <button type="button" className={overdue ? 'is-warning' : ''} onClick={onOpenMine}><strong>{overdue}</strong><span>Overdue</span></button>
        <button type="button" onClick={onOpenMine}><strong>{doneToday}</strong><span>Done today</span></button>
      </div>
      {next ? (
        <button type="button" className="summary-next" onClick={() => onOpenTask(next)}>
          <span className="summary-next-label">Next</span>
          <span className="summary-next-title">{next.title}</span>
          <span className="summary-next-when">{nextWhen}</span>
          <ChevronRight size={18} />
        </button>
      ) : (
        <div className="summary-next is-clear"><Check size={16} /> You have no open tasks.</div>
      )}
    </section>
  )
}

function TeamStrip({ day, onOpen }: {
  day: { duty: Shift[]; standby: Shift[]; leave: LeavePeriod[]; present: number }
  onOpen: () => void
}) {
  const names = (items: { profile?: Profile | null }[]) => items.map((item) => item.profile?.username).filter(Boolean).join(', ')
  return (
    <button type="button" className="team-strip" onClick={onOpen} aria-label="Open team planning board">
      <span className="team-strip-item"><i className="tag tag-duty">D</i>{names(day.duty) || '—'}</span>
      <span className="team-strip-item"><i className="tag tag-standby">SB</i>{names(day.standby) || '—'}</span>
      <span className="team-strip-item"><i className="tag tag-leave">L</i>{names(day.leave) || '—'}</span>
      <span className="team-strip-present"><UsersRound size={15} />{day.present}</span>
      <ChevronRight size={17} />
    </button>
  )
}

function AdminSummary({ stats, archivedCount, onOpenArchive }: {
  stats: { active: number; overdue: number; thisWeek: number }
  archivedCount: number
  onOpenArchive: () => void
}) {
  return (
    <section className="admin-summary" aria-label="Administrator summary">
      <div><strong>{stats.thisWeek}</strong><span>Open this week</span></div>
      <div><strong>{stats.active}</strong><span>Open total</span></div>
      <div className={stats.overdue ? 'is-warning' : ''}><strong>{stats.overdue}</strong><span>Overdue</span></div>
      <button type="button" onClick={onOpenArchive}><ArchiveRestore size={17} /><span>Trash{archivedCount ? ` (${archivedCount})` : ''}</span></button>
    </section>
  )
}

function Login({ users }: { users: string[] }) {
  const [username, setUsername] = useState(() => localStorage.getItem('imp-last-user') || 'IMP-1')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { error: loginError } = await supabase.auth.signInWithPassword({
      email: usernameToEmail(username),
      password: pin,
    })
    if (loginError) {
      setError('Incorrect user or PIN.')
    } else {
      localStorage.setItem('imp-last-user', username)
    }
    setBusy(false)
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="app-mark">IMP</div>
        <h1>Weekly Board</h1>
        <p>Sign in with your user number and 6-digit PIN.</p>
        <label>
          User
          <select value={username} onChange={(e) => setUsername(e.target.value)}>
            {users.map((user) => <option key={user}>{user}</option>)}
          </select>
        </label>
        <label>
          PIN
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            minLength={6}
            autoComplete="current-password"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••••"
            required
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button" disabled={busy || pin.length !== 6}>
          {busy ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
    </div>
  )
}

function TaskPhoto({ path, compact = false }: { path: string; compact?: boolean }) {
  const [url, setUrl] = useState<string>('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    supabase.storage.from('task-images').createSignedUrl(path, 60 * 60).then(({ data, error }) => {
      if (!active) return
      if (!error && data?.signedUrl) setUrl(data.signedUrl)
    })
    return () => { active = false }
  }, [path])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Capture phase + stopPropagation: close only the photo, not the sheet behind it.
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  if (!url) return <div className={`task-photo-placeholder ${compact ? 'compact' : ''}`}><ImageIcon size={20} /></div>

  return (
    <>
      <img
        className={`task-photo ${compact ? 'compact' : ''}`}
        src={url}
        alt="Task attachment"
        loading="lazy"
        role="button"
        tabIndex={0}
        aria-label="Open task photo full screen"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            setOpen(true)
          }
        }}
      />
      {open && createPortal(
        <div
          className="photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Task photo"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="photo-lightbox-close"
            aria-label="Close photo"
            onClick={(event) => {
              event.stopPropagation()
              setOpen(false)
            }}
          >
            <X size={25} />
          </button>
          <img
            className="photo-lightbox-image"
            src={url}
            alt="Task attachment full size"
            onClick={(event) => event.stopPropagation()}
          />
          <div className="photo-lightbox-hint">Tap outside the photo to close</div>
        </div>,
        document.body,
      )}
    </>
  )
}

function LocalPhotoPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return url ? <img className="task-photo-editor-preview" src={url} alt="Selected task photo" /> : null
}

function TaskPhotoGallery({ paths, compact = false }: { paths: string[]; compact?: boolean }) {
  return (
    <div className={`task-photo-gallery ${compact ? 'compact' : ''}`}>
      {paths.slice(0, 3).map((path, index) => <TaskPhoto key={path} path={path} compact={compact} />)}
    </div>
  )
}

const NEXT_ACTION: Record<TaskStatus, { status: TaskStatus; label: string } | null> = {
  scheduled: { status: 'in_progress', label: 'Start' },
  blocked: { status: 'in_progress', label: 'Start' },
  in_progress: { status: 'completed', label: 'Done' },
  completed: { status: 'scheduled', label: 'Reopen' },
  cancelled: null,
}

function TaskList({
  tasks,
  compact = false,
  selectedDate,
  showDate = false,
  todayIso,
  onEdit,
  onStatus,
}: {
  tasks: Task[]
  compact?: boolean
  selectedDate?: string
  showDate?: boolean
  todayIso: string
  onEdit: (task: Task) => void
  onStatus: (task: Task, status: TaskStatus) => void
}) {
  return (
    <div className={`task-list ${compact ? 'is-compact' : ''}`}>
      {tasks.map((task) => {
        const action = NEXT_ACTION[task.status]
        const overdue = ACTIVE(task) && task.end_date < todayIso
        const photos = taskImagePaths(task)
        const people = task.assignees?.length ? task.assignees : task.owner ? [task.owner] : []
        const when = showDate
          ? `${formatShortDate(task.task_date)}${task.end_date !== task.task_date ? ` → ${formatShortDate(task.end_date)}` : ''}${task.start_time ? ` · ${task.start_time.slice(0, 5)}` : ''}`
          : formatTaskTime(task, selectedDate)
        return (
          <article className={`task-card status-${task.status} ${overdue ? 'is-overdue' : ''}`} key={task.id}>
            <button className="task-main" onClick={() => onEdit(task)} aria-label={`Open ${task.title}`}>
              <div className="task-topline">
                <span className="time"><Clock3 size={13} />{when}</span>
                {task.status !== 'scheduled' && <span className={`status-badge badge-${task.status}`}>{STATUS_LABELS[task.status]}</span>}
                {(task.priority === 'high' || task.priority === 'urgent') && <span className={`priority priority-${task.priority}`}>{PRIORITY_LABELS[task.priority]}</span>}
              </div>
              <h3>{task.title}</h3>
              {!compact && task.description && <p>{task.description}</p>}
              {photos.length > 0 && <TaskPhotoGallery paths={photos} compact={compact} />}
              <div className="task-meta">
                <UserRound size={13} />
                <span>{people.map((item) => item.username).join(', ') || 'Unassigned'}</span>
              </div>
            </button>
            {action && (
              <button className={`task-action action-${action.status}`} onClick={() => onStatus(task, action.status)} aria-label={`${action.label}: ${task.title}`}>
                {action.status === 'completed' ? <Check size={18} /> : action.status === 'in_progress' ? <ChevronRight size={18} /> : <ArchiveRestore size={16} />}
                <span>{action.label}</span>
              </button>
            )}
          </article>
        )
      })}
    </div>
  )
}

function ArchiveModal({
  tasks,
  onClose,
  onRestore,
  onDelete,
}: {
  tasks: Task[]
  onClose: () => void
  onRestore: (task: Task) => void
  onDelete: (task: Task) => void
}) {
  return (
    <Modal onClose={onClose} dismissOnBackdrop>
      <section className="task-modal archive-modal" role="dialog" aria-modal="true" aria-label="Trash">
        <header>
          <div>
            <h2>Trash</h2>
            <p>Deleted tasks can be restored or removed permanently.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X /></button>
        </header>
        <div className="archive-list">
          {tasks.length ? tasks.map((task) => (
            <article className="archive-item" key={task.id}>
              <div>
                <strong>{task.title}</strong>
                <span>{formatShortDate(task.task_date)} · {task.owner?.username || 'No owner'}</span>
              </div>
              <div className="archive-actions">
                <button className="restore-button" onClick={() => onRestore(task)}><ArchiveRestore size={16} /> Restore</button>
                <button className="delete-forever" onClick={() => onDelete(task)}><Trash2 size={16} /> Delete</button>
              </div>
            </article>
          )) : <EmptyState text="Trash is empty." />}
        </div>
      </section>
    </Modal>
  )
}

function TaskModal({
  form,
  setForm,
  profiles,
  editing,
  onClose,
  onSubmit,
  onDelete,
  saving,
  photoFiles,
  setPhotoFiles,
  removedPhotoPaths,
  setRemovedPhotoPaths,
}: {
  form: TaskFormData
  setForm: (next: TaskFormData) => void
  profiles: Profile[]
  editing: Task | null
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  onDelete?: () => void
  saving: boolean
  photoFiles: File[]
  setPhotoFiles: (files: File[]) => void
  removedPhotoPaths: string[]
  setRemovedPhotoPaths: (paths: string[]) => void
}) {
  const existingPhotoPaths = taskImagePaths(editing).filter((path) => !removedPhotoPaths.includes(path))
  const totalPhotos = existingPhotoPaths.length + photoFiles.length
  const remainingPhotoSlots = Math.max(0, 3 - totalPhotos)
  const orderedProfiles = [...profiles].sort((a, b) => Number(a.username.split('-')[1]) - Number(b.username.split('-')[1]))
  const [detailsOpen, setDetailsOpen] = useState(() => Boolean(form.description) || totalPhotos > 0)
  const safeClose = useCallback(() => { if (!saving) onClose() }, [saving, onClose])

  function addPhotoFiles(files: File[]) {
    if (!files.length || remainingPhotoSlots <= 0) return
    setPhotoFiles([...photoFiles, ...files.slice(0, remainingPhotoSlots)])
  }

  function toggleAssignee(id: string) {
    const included = form.assignee_ids.includes(id)
    setForm({
      ...form,
      assignee_ids: included
        ? form.assignee_ids.filter((item) => item !== id)
        : [...form.assignee_ids, id],
    })
  }

  return (
    <Modal onClose={safeClose}>
      <form className="task-modal" onSubmit={onSubmit} aria-label={editing ? 'Edit task' : 'New task'}>
        <header>
          <h2>{editing ? 'Edit task' : 'New task'}</h2>
          <button type="button" onClick={safeClose} aria-label="Close"><X /></button>
        </header>

        <label>
          What needs to be done?
          <input
            maxLength={60}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Check pump on line 2"
            autoFocus={!editing}
            required
          />
          {form.title.length > 45 && <small>{form.title.length}/60</small>}
        </label>

        {editing && (
          <div className="field-group">
            <span className="field-label">Status</span>
            <div className="segmented status-picker">
              {(['scheduled', 'in_progress', 'blocked', 'completed', 'cancelled'] as TaskStatus[]).map((value) => (
                <button type="button" key={value} className={`${form.status === value ? 'active' : ''} pick-${value}`} aria-pressed={form.status === value} onClick={() => setForm({ ...form, status: value })}>{STATUS_LABELS[value]}</button>
              ))}
            </div>
          </div>
        )}

        <div className="field-group">
          <span className="field-label">When</span>
          <div className="when-grid">
            <label>
              <span className="sub-label">{form.multi_day ? 'Start date' : 'Date'}</span>
              <input
                type="date"
                value={form.task_date}
                onChange={(e) => {
                  const taskDate = e.target.value
                  setForm({ ...form, task_date: taskDate, end_date: form.end_date < taskDate ? taskDate : form.end_date })
                }}
                required
              />
            </label>
            <label>
              <span className="sub-label">From</span>
              <input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            </label>
            <label>
              <span className="sub-label">To</span>
              <input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
            </label>
          </div>
          {form.multi_day && (
            <label className="end-date-field">
              <span className="sub-label">End date</span>
              <input type="date" value={form.end_date} min={form.task_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required />
            </label>
          )}
          <div className="when-options">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={form.multi_day}
                onChange={(e) => setForm({ ...form, multi_day: e.target.checked, end_date: e.target.checked ? (form.end_date > form.task_date ? form.end_date : addIsoDays(form.task_date, 1)) : form.task_date })}
              />
              <span>Ends on a later day</span>
            </label>
            <span className="hint">{form.start_time ? '' : 'No time = all day'}</span>
          </div>
        </div>

        <div className="field-group">
          <span className="field-label">Assigned to <span className="hint">first selected = responsible</span></span>
          <div className="assignee-chips">
            {orderedProfiles.map((item) => {
              const position = form.assignee_ids.indexOf(item.id)
              return (
                <button type="button" key={item.id} className={`assignee-chip ${position >= 0 ? 'active' : ''} ${position === 0 ? 'is-owner' : ''}`} aria-pressed={position >= 0} onClick={() => toggleAssignee(item.id)}>
                  {item.username.replace('IMP-', '')}
                </button>
              )
            })}
          </div>
          <small className="assignee-summary">{form.assignee_ids.length ? form.assignee_ids.map((id) => profiles.find((item) => item.id === id)?.username).filter(Boolean).join(', ') : 'Nobody assigned'}</small>
        </div>

        <div className="field-group">
          <span className="field-label">Priority</span>
          <div className="segmented priority-picker">
            {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((value) => (
              <button type="button" key={value} className={`${form.priority === value ? 'active' : ''} pick-${value}`} aria-pressed={form.priority === value} onClick={() => setForm({ ...form, priority: value })}>{PRIORITY_LABELS[value]}</button>
            ))}
          </div>
        </div>

        <button type="button" className={`details-toggle ${detailsOpen ? 'open' : ''}`} onClick={() => setDetailsOpen(!detailsOpen)} aria-expanded={detailsOpen}>
          <span>Description & photos {(form.description || totalPhotos) ? <em>{[form.description ? 'note' : '', totalPhotos ? `${totalPhotos} photo${totalPhotos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</em> : <em>optional</em>}</span>
          <ChevronDown size={18} />
        </button>

        {detailsOpen && (<>
          <label>
            Description
            <textarea
              maxLength={300}
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Details, location, part numbers…"
            />
            {form.description.length > 250 && <small>{form.description.length}/300</small>}
          </label>

          <section className="task-photo-editor" aria-label="Task photos">
            <div className="task-photo-editor-heading">
              <div><strong>Photos</strong><span>{totalPhotos}/3</span></div>
            </div>

            {(existingPhotoPaths.length > 0 || photoFiles.length > 0) && (
              <div className="task-photo-editor-grid">
                {existingPhotoPaths.map((path, index) => (
                  <div className="task-photo-editor-item" key={path}>
                    <TaskPhoto path={path} />
                    <button type="button" className="photo-item-remove" onClick={() => setRemovedPhotoPaths([...removedPhotoPaths, path])} aria-label={`Remove photo ${index + 1}`}>
                      <X size={16} />
                    </button>
                  </div>
                ))}
                {photoFiles.map((file, index) => (
                  <div className="task-photo-editor-item" key={`${file.name}-${file.lastModified}-${index}`}>
                    <LocalPhotoPreview file={file} />
                    <button type="button" className="photo-item-remove" onClick={() => setPhotoFiles(photoFiles.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove new photo ${index + 1}`}>
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {remainingPhotoSlots > 0 && (
              <div className="task-photo-actions">
                <label className="photo-picker-button camera-button">
                  <Camera size={18} /><span>Take photo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => {
                    addPhotoFiles(event.target.files ? Array.from(event.target.files) : [])
                    event.currentTarget.value = ''
                  }} />
                </label>
                <label className="photo-picker-button">
                  <ImageIcon size={18} /><span>Gallery</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
                    addPhotoFiles(event.target.files ? Array.from(event.target.files) : [])
                    event.currentTarget.value = ''
                  }} />
                </label>
              </div>
            )}

            {removedPhotoPaths.length > 0 && (
              <button type="button" className="restore-photo-button" onClick={() => setRemovedPhotoPaths([])}>Restore removed photos</button>
            )}
          </section>
        </>)}

        <footer className={onDelete ? 'has-delete' : ''}>
          {onDelete && <button type="button" className="delete-button" onClick={onDelete} disabled={saving} aria-label="Move task to trash"><Trash2 size={18} /></button>}
          <button type="button" className="secondary-button" onClick={safeClose} disabled={saving}>Cancel</button>
          <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create task'}</button>
        </footer>
      </form>
    </Modal>
  )
}

function ShiftModal({ form, setForm, profiles, editing, onClose, onSubmit, saving }: {
  form: ShiftFormData
  setForm: (next: ShiftFormData) => void
  profiles: Profile[]
  editing: boolean
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  saving: boolean
}) {
  return <Modal onClose={onClose}>
    <form className="task-modal shift-modal" onSubmit={onSubmit}>
      <header><div><h2>{editing ? 'Edit Duty / Stand By' : 'Add Duty / Stand By'}</h2><p>Starts on the selected date and ends the next day.</p></div><button type="button" onClick={onClose} aria-label="Close"><X /></button></header>
      <label>Employee<select value={form.profile_id} onChange={(e) => setForm({ ...form, profile_id: e.target.value })} required>
        <option value="">Select employee</option>{profiles.map((item) => <option key={item.id} value={item.id}>{item.username}</option>)}
      </select></label>
      <div className="segmented shift-type-picker">
        <button type="button" className={form.shift_type === 'duty' ? 'active' : ''} aria-pressed={form.shift_type === 'duty'} onClick={() => setForm({ ...form, shift_type: 'duty' })}><i className="tag tag-duty">D</i> Duty</button>
        <button type="button" className={form.shift_type === 'standby' ? 'active' : ''} aria-pressed={form.shift_type === 'standby'} onClick={() => setForm({ ...form, shift_type: 'standby' })}><i className="tag tag-standby">SB</i> Stand By</button>
      </div>
      <div className="form-grid">
        <label>Start date<input type="date" value={form.start_date} onChange={(e) => { const start_date = e.target.value; setForm({ ...form, start_date, end_date: addIsoDays(start_date, 1) }) }} required /></label>
        <label>Start time<input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required /></label>
        <label>Ends<input type="date" value={form.end_date} disabled /></label>
        <label>End time<input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} required /></label>
      </div>
      <footer><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save shift'}</button></footer>
    </form>
  </Modal>
}

function formatTaskTime(task: Task, day?: string) {
  const start = task.start_time?.slice(0, 5)
  const end = task.end_time?.slice(0, 5)
  if (!day || task.task_date === task.end_date) return start ? `${start}${end ? `–${end}` : ''}` : 'All day'
  if (day === task.task_date) return start ? `${start} → next day` : 'Starts'
  if (day === task.end_date) return end ? `continued → ${end}` : 'Ends'
  return 'Continues'
}


type BoardCell = { profile: Profile; date: Date; tasks: Task[]; shifts: Shift[]; leave: LeavePeriod | null }

function PlanningBoard({
  profiles,
  tasks,
  leaves,
  shifts,
  weekStart,
  onAssign,
  onAddShift,
  onEditShift,
  onDeleteShift,
  onEdit,
}: {
  profiles: Profile[]
  tasks: Task[]
  leaves: LeavePeriod[]
  shifts: Shift[]
  weekStart: Date
  onAssign: (profile: Profile, date: Date) => void
  onAddShift: (profile: Profile, date: Date) => void
  onEditShift: (shift: Shift) => void
  onDeleteShift: (shift: Shift) => Promise<boolean>
  onEdit: (task: Task) => void
}) {
  const [selected, setSelected] = useState<BoardCell | null>(null)
  const [boardMode, setBoardMode] = useState<'week' | 'day'>('week')
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
  const todayIso = toIsoDate(new Date())
  const todayIndex = days.findIndex((date) => toIsoDate(date) === todayIso)
  const [focusDayIndex, setFocusDayIndex] = useState(todayIndex >= 0 ? todayIndex : 0)
  const orderedProfiles = [...profiles].sort((a, b) => Number(a.username.split('-')[1]) - Number(b.username.split('-')[1]))

  useEffect(() => {
    const index = days.findIndex((date) => toIsoDate(date) === toIsoDate(new Date()))
    setFocusDayIndex(index >= 0 ? index : 0)
  }, [toIsoDate(weekStart)])

  function belongsTo(task: Task, profileId: string) {
    return task.owner_id === profileId || Boolean(task.assignees?.some((item) => item.id === profileId))
  }

  function cellFor(person: Profile, date: Date): BoardCell {
    const iso = toIsoDate(date)
    return {
      profile: person,
      date,
      tasks: tasks.filter((task) => belongsTo(task, person.id) && (task.task_kind || 'task') === 'task' && taskOccursOnDate(task, iso) && !['cancelled'].includes(task.status)),
      shifts: shifts.filter((shift) => shift.profile_id === person.id && shift.start_date === iso),
      leave: leaves.find((leave) => leave.profile_id === person.id && leave.start_date <= iso && leave.end_date >= iso) || null,
    }
  }

  function activeTaskCount(cell: BoardCell) {
    return cell.tasks.filter((task) => task.status !== 'completed' && task.status !== 'cancelled').length
  }

  function cellClass(cell: BoardCell) {
    const count = activeTaskCount(cell)
    if (cell.leave) return 'board-cell is-leave'
    if (count >= 5) return 'board-cell load-high'
    if (count >= 3) return 'board-cell load-medium'
    if (count >= 1) return 'board-cell load-low'
    return 'board-cell is-free'
  }

  function CellContent({ cell }: { cell: BoardCell }) {
    const shift = cell.shifts[0]
    const active = activeTaskCount(cell)
    const done = cell.tasks.length - active
    if (cell.leave) return <span className="board-icons"><i className="tag tag-leave">L</i></span>
    return <span className="board-icons">
      {shift && <i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i>}
      {active > 0 && <i className="task-count">{active}</i>}
      {active === 0 && done > 0 && <i className="task-count is-done"><Check size={11} /></i>}
    </span>
  }

  function weeklyCount(person: Profile) {
    return new Set(days.flatMap((date) => cellFor(person, date).tasks.map((task) => task.id))).size
  }

  function openDay(index: number) {
    setFocusDayIndex(index)
    setBoardMode('day')
  }

  const focusedDate = days[focusDayIndex]
  const focusedCells = orderedProfiles.map((person) => cellFor(person, focusedDate))

  return <section className="planning-board" aria-label="Weekly planning board">
    <div className="board-toolbar">
      <div className="board-mode-switch" aria-label="Board view">
        <button type="button" className={boardMode === 'week' ? 'active' : ''} onClick={() => setBoardMode('week')}>Week</button>
        <button type="button" className={boardMode === 'day' ? 'active' : ''} onClick={() => setBoardMode('day')}>Day Focus</button>
      </div>
      {boardMode === 'day' && <button type="button" className="board-back-week" onClick={() => setBoardMode('week')}><ChevronLeft size={16} /> Week</button>}
    </div>

    <div className="board-legend" aria-label="Board legend">
      <span><i className="tag tag-duty">D</i> Duty</span>
      <span><i className="tag tag-standby">SB</i> Stand By</span>
      <span><i className="tag tag-leave">L</i> Leave</span>
      <span><i className="task-count">2</i> Open tasks</span>
      <span><i className="legend-empty" /> Free</span>
    </div>

    {boardMode === 'week' ? <>
      <p className="board-help">Tap a cell to see details or assign work. Tap a day for the list view.</p>
      <div className="board-week-wrap">
        <div className="board-grid board-grid-compact" style={{ gridTemplateColumns: `66px repeat(7, minmax(0, 1fr))` }}>
          <div className="board-corner">IMP</div>
          {days.map((date, index) => <button type="button" className={`board-day ${isSameDay(date, new Date()) ? 'is-today' : ''}`} key={toIsoDate(date)} onClick={() => openDay(index)}>
            <strong>{date.toLocaleDateString('en-GB', { weekday: 'narrow' })}</strong><small>{date.getDate()}</small>
          </button>)}
          {orderedProfiles.map((person, rowIndex) => {
            const cells = days.map((date) => cellFor(person, date))
            return <div className="board-row-contents" key={person.id} style={{ display: 'contents' }}>
              <div className={`board-person ${rowIndex % 2 ? 'is-alt' : ''}`}><span>{person.username}</span><small>{weeklyCount(person)}</small></div>
              {cells.map((cell) => <button type="button" className={`${cellClass(cell)} ${rowIndex % 2 ? 'is-alt-row' : ''} ${isSameDay(cell.date, new Date()) ? 'is-today-col' : ''}`} key={`${person.id}-${toIsoDate(cell.date)}`} onClick={() => setSelected(cell)} aria-label={`Open ${person.username}, ${formatLongDay(cell.date)}`}><CellContent cell={cell} /></button>)}
            </div>
          })}
        </div>
      </div>
    </> : <>
      <div className="board-day-picker" aria-label="Select day">
        {days.map((date, index) => <button type="button" className={`${focusDayIndex === index ? 'active' : ''} ${isSameDay(date, new Date()) ? 'is-today' : ''}`} key={toIsoDate(date)} onClick={() => setFocusDayIndex(index)}>
          <span>{date.toLocaleDateString('en-GB', { weekday: 'short' })}</span><strong>{date.getDate()}</strong>
        </button>)}
      </div>
      <div className="board-focus-heading"><div><span>DAY FOCUS</span><h3>{formatLongDay(focusedDate)}</h3></div><small>Tap a person to assign or review</small></div>
      <div className="board-focus-list">
        {focusedCells.map((cell) => {
          const shift = cell.shifts[0]
          const count = activeTaskCount(cell)
          return <button type="button" key={cell.profile.id} className={`board-focus-row ${cell.leave ? 'is-leave' : count === 0 && !shift ? 'is-free' : ''}`} onClick={() => setSelected(cell)}>
            <strong>{cell.profile.username}</strong>
            <span className="board-focus-status">
              {cell.leave ? <><i className="tag tag-leave">L</i> {LEAVE_LABELS[cell.leave.leave_type]}</>
                : shift ? <><i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i> {shift.shift_type === 'duty' ? 'Duty' : 'Stand By'}</>
                : count === 0 ? <span className="muted">Free</span> : null}
            </span>
            <span className="board-focus-count">{count ? `${count} open` : ''}</span>
            <ChevronRight size={18} />
          </button>
        })}
      </div>
    </>}

    {selected && <Modal onClose={() => setSelected(null)} dismissOnBackdrop>
      <section className="task-modal board-detail-modal" role="dialog" aria-modal="true" aria-label={`${selected.profile.username}, ${formatLongDay(selected.date)}`}>
        <header><div><h2>{selected.profile.username}</h2><p>{formatLongDay(selected.date)}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Close"><X /></button></header>
        {selected.leave && <div className="board-detail-status leave-status"><i className="tag tag-leave">L</i> {LEAVE_LABELS[selected.leave.leave_type]} · {formatShortDate(selected.leave.start_date)} → {formatShortDate(selected.leave.end_date)}</div>}
        {selected.shifts.map((shift) => <div className="shift-detail shift-detail-managed" key={shift.id}>
          <i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i>
          <div><strong>{shift.shift_type === 'duty' ? 'Duty' : 'Stand By'}</strong><small>{formatShortDate(shift.start_date)} {shift.start_time.slice(0, 5)} → {formatShortDate(shift.end_date)} {shift.end_time.slice(0, 5)}</small></div>
          <div className="shift-detail-actions">
            <button type="button" className="icon-action" aria-label="Edit shift" onClick={() => { setSelected(null); onEditShift(shift) }}><Pencil size={16} /></button>
            <button type="button" className="icon-action danger" aria-label="Delete shift" onClick={async () => { const deleted = await onDeleteShift(shift); if (deleted) setSelected((current) => current ? { ...current, shifts: current.shifts.filter((item) => item.id !== shift.id) } : current) }}><Trash2 size={16} /></button>
          </div>
        </div>)}
        {selected.tasks.length ? <div className="board-detail-list">{selected.tasks.map((task) => <button type="button" key={task.id} onClick={() => { setSelected(null); onEdit(task) }}><span className={`status-dot dot-${task.status}`} /><div><strong>{task.title}</strong><small>{formatTaskTime(task, toIsoDate(selected.date))} · {STATUS_LABELS[task.status]}</small></div><ChevronRight size={18} /></button>)}</div> : selected.shifts.length ? null : <div className="empty-state compact-empty"><span>No entries for this day.</span></div>}
        <footer className="board-action-footer">
          <button className="primary-button" type="button" onClick={() => { const { profile, date } = selected; setSelected(null); onAssign(profile, date) }}><Plus size={18} /> Add task</button>
          {!selected.leave && selected.shifts.length === 0 && <button className="secondary-button" type="button" onClick={() => { const { profile, date } = selected; setSelected(null); onAddShift(profile, date) }}><Clock3 size={18} /> Add shift</button>}
        </footer>
      </section>
    </Modal>}
  </section>
}

function LeavePage({ leaves, onAdd, onEdit, onDelete, canDelete }: { leaves: LeavePeriod[]; onAdd: () => void; onEdit: (leave: LeavePeriod) => void; onDelete: (leave: LeavePeriod) => void; canDelete: boolean }) {
  const today = toIsoDate(new Date())
  const activeAndUpcoming = [...leaves]
    .filter((leave) => leave.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
  const past = [...leaves]
    .filter((leave) => leave.end_date < today)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))

  return <section className="leave-page">
    <div className="leave-page-header">
      <p>Current, upcoming and previous absences.</p>
      <button type="button" className="primary-button leave-add-button" onClick={onAdd}><Plus size={17} /> Add leave</button>
    </div>

    <div className="leave-section">
      <h3>Current & upcoming <span>{activeAndUpcoming.length}</span></h3>
      {activeAndUpcoming.length ? <LeaveList leaves={activeAndUpcoming} onEdit={onEdit} onDelete={onDelete} canDelete={canDelete} /> : <EmptyState text="No current or upcoming leave." />}
    </div>

    <div className="leave-section">
      <h3>Previous <span>{past.length}</span></h3>
      {past.length ? <LeaveList leaves={past} onEdit={onEdit} onDelete={onDelete} canDelete={canDelete} /> : <EmptyState text="No previous leave." />}
    </div>
  </section>
}

function LeaveList({ leaves, compact = false, onEdit, onDelete, canDelete = false }: { leaves: LeavePeriod[]; compact?: boolean; onEdit?: (leave: LeavePeriod) => void; onDelete?: (leave: LeavePeriod) => void; canDelete?: boolean }) {
  if (!leaves.length) return null
  return <div className="leave-list">{leaves.map((leave) => <article className="leave-card" key={leave.id}>
    <Palmtree size={18} />
    <div className="leave-card-content"><strong>{leave.profile?.username || 'Employee'} · {LEAVE_LABELS[leave.leave_type]}</strong>{!compact && <span>{formatShortDate(leave.start_date)} → {formatShortDate(leave.end_date)}{leave.note ? ` · ${leave.note}` : ''}</span>}</div>
    {!compact && onEdit && <div className="leave-card-actions">
      <button type="button" className="icon-action" onClick={() => onEdit(leave)} aria-label="Edit leave" title="Edit leave"><Pencil size={17} /></button>
      {canDelete && onDelete && <button type="button" className="icon-action danger" onClick={() => onDelete(leave)} aria-label="Delete leave" title="Delete leave"><Trash2 size={17} /></button>}
    </div>}
  </article>)}</div>
}

function LeaveModal({ form, setForm, profiles, editing, onClose, onSubmit, saving }: { form: LeaveFormData; setForm: (next: LeaveFormData) => void; profiles: Profile[]; editing: boolean; onClose: () => void; onSubmit: (event: FormEvent) => void; saving: boolean }) {
  return <Modal onClose={onClose}><form className="task-modal" onSubmit={onSubmit}>
    <header><div><h2>{editing ? 'Edit leave' : 'Add leave'}</h2><p>One entry can cover several days.</p></div><button type="button" onClick={onClose} aria-label="Close"><X /></button></header>
    <div className="form-grid">
      <label>Employee *<select value={form.profile_id} onChange={(e) => setForm({...form, profile_id:e.target.value})} required><option value="">Select employee</option>{profiles.map((p)=><option key={p.id} value={p.id}>{p.username}</option>)}</select></label>
      <label>Leave Type<select value={form.leave_type} onChange={(e)=>setForm({...form, leave_type:e.target.value as LeaveFormData['leave_type']})}>{Object.entries(LEAVE_LABELS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <label>From *<input type="date" value={form.start_date} onChange={(e)=>setForm({...form,start_date:e.target.value,end_date:form.end_date<e.target.value?e.target.value:form.end_date})} required /></label>
      <label>To *<input type="date" min={form.start_date} value={form.end_date} onChange={(e)=>setForm({...form,end_date:e.target.value})} required /></label>
    </div>
    <label>Note<textarea rows={3} maxLength={300} value={form.note} onChange={(e)=>setForm({...form,note:e.target.value})} /></label>
    <footer><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Leave'}</button></footer>
  </form></Modal>
}

export default App
