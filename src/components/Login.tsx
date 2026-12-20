import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase, usernameToEmail } from '../supabase'

export function Login({ users }: { users: string[] }) {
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
