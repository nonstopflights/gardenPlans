import { useId, useRef, useState, type FormEvent } from 'react'
import type { Auth } from './auth'

export function SignIn({ auth, onSignedIn }: { auth: Auth; onSignedIn: () => void }) {
  const [passphrase, setPassphrase] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const errorId = useId()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const problem = await auth.login(passphrase)
    setBusy(false)
    if (problem === null) {
      onSignedIn()
      return
    }
    setError(problem)
    field.current?.focus()
    field.current?.select()
  }

  return (
    <main className="signin">
      <form className="card signin-card" onSubmit={submit} noValidate>
        <div className="signin-mark" aria-hidden="true">
          <SproutMark />
        </div>
        <h1>Garden</h1>
        <p className="muted">Willow Street plan for 2027</p>
        <label className="field">
          <span>Passphrase</span>
          <input
            ref={field}
            type="password"
            name="passphrase"
            autoComplete="current-password"
            autoFocus
            value={passphrase}
            onChange={e => setPassphrase(e.target.value)}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        </label>
        {error && (
          <p id={errorId} className="field-error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" type="submit" disabled={busy}>
          Sign in
        </button>
      </form>
    </main>
  )
}

export function SproutMark() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21v-9" />
      <path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6Z" />
      <path d="M12 14c0-3-2.5-5-6-5 0 3 2.5 5 6 5Z" />
    </svg>
  )
}
