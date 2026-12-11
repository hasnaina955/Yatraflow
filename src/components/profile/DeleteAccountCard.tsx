// J6 (#1142): the Profile danger card. The user types their account email to
// enable the button. The pure state machine lives in src/lib/accountDeletion.ts.
import { useEffect, useReducer, useState } from 'react'
import { AlertTriangle, Mail, Trash2 } from 'lucide-react'
import { InlineIcon } from '../icons'
import { Field } from '../ui'
import { deleteMyAccount, readSessionEmail } from '../../store/store'
import {
  ACCOUNT_DELETED_ROUTE, SELLER_KEEP_LINE, deleteCardReducer, deleteCardView,
} from '../../lib/accountDeletion'

export function DeleteAccountCard({ profileEmail, isSeller, onNavigate }: {
  /** The profile's copy of the email, shown until the session email loads. */
  profileEmail: string
  /** A creator, or anyone with a published plan. Their sold plans stay. */
  isSeller: boolean
  onNavigate: (route: string) => void
}) {
  const [state, dispatch] = useReducer(deleteCardReducer, { step: 'idle' })
  // The server checks the Auth email, so the card checks the same one.
  const [sessionEmail, setSessionEmail] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void readSessionEmail().then(email => { if (live) setSessionEmail(email) }).catch(() => {})
    return () => { live = false }
  }, [])
  const accountEmail = sessionEmail ?? profileEmail
  const view = deleteCardView(state, accountEmail)
  const typed = 'typed' in state ? state.typed : ''

  async function submit() {
    if (!view.canSubmit) return
    dispatch({ type: 'submit' })
    const result = await deleteMyAccount(typed)
    dispatch({ type: 'answer', result })
    if (result.kind === 'done') onNavigate(ACCOUNT_DELETED_ROUTE)
  }

  return (
    <div className="prof-delete" data-step={state.step}>
      <div className="prof-delete-head">
        <span className="prof-delete-mark" aria-hidden="true"><AlertTriangle size={16} /></span>
        <div className="prof-delete-copy">
          <h3 className="prof-sub-title">Delete account</h3>
          <p className="prof-head-note">Removes your profile and the trips you own. You cannot undo this.</p>
          {isSeller && <p className="prof-head-note prof-delete-seller">{SELLER_KEEP_LINE}</p>}
        </div>
      </div>

      {!view.open && (
        <button type="button" className="btn btn-outline btn-sm prof-delete-open" onClick={() => { dispatch({ type: 'open' }) }}>
          <InlineIcon icon={Trash2} size={14} gap={6} />Delete account
        </button>
      )}

      {view.open && !view.done && (
        <form className="prof-delete-confirm" aria-busy={view.loading}
          onSubmit={e => { e.preventDefault(); void submit() }}>
          <Field label="Account email" hint={`Type ${accountEmail} to confirm.`}
            error={view.mismatch ? 'This email does not match your account.' : undefined}>
            <input className="input" type="email" autoComplete="off" spellCheck={false} inputMode="email"
              value={typed} disabled={view.loading}
              onChange={e => { dispatch({ type: 'type', typed: e.target.value }) }} />
          </Field>

          {view.error && <p className="prof-delete-error" role="alert">{view.error}</p>}
          {view.refusal && (
            <p className="prof-delete-error" role="alert">
              {view.refusal.message}{' '}Email{' '}
              <a href={`mailto:${view.refusal.contact}`} className="prof-delete-contact">
                <InlineIcon icon={Mail} size={13} gap={4} />{view.refusal.contact}
              </a>.
            </p>
          )}

          <div className="prof-delete-actions">
            <button type="submit" className="btn btn-danger btn-sm" disabled={!view.canSubmit || view.loading}>
              {view.loading ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={view.loading}
              onClick={() => { dispatch({ type: 'cancel' }) }}>Cancel</button>
          </div>
          <div className="sr-only" role="status" aria-live="polite">{view.loading ? 'Deleting your account.' : ''}</div>
        </form>
      )}

      {view.done && <p className="prof-delete-done" role="status">{view.done}</p>}
    </div>
  )
}
