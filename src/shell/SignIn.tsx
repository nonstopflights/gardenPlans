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
        <img src="/seed-packet.svg" width="44" height="44" alt="" />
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
