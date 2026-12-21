// #1197: a one-time privacy-policy notice for existing accounts.
// Acceptance is written only from the "I agree" button click handler.
import { useState } from 'react'
import { currentUser, acceptPrivacyPolicy, useDb } from '../store/store'
import {
  PRIVACY_POLICY_VERSION, isPrivacyPromptDismissed, dismissPrivacyPrompt, needsPrivacyAcceptance,
} from '../lib/privacyConsent'
import { appLink } from '../lib/appLink'
import { isNative, openExternal } from '../lib/native'
import { PUBLIC_ORIGIN } from '../lib/shareUrl'
import { Modal } from './ui'

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function PrivacyAcceptancePrompt() {
  const db = useDb()
  const me = currentUser(db)
  const [dismissed, setDismissed] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (dismissed || accepted || !me) return null
  // A profile restored from an offline snapshot saved before #1197 has no version field.
  // Unknown (undefined) is not "never accepted" (null): ask only after a fresh read.
  if ((me.profile.privacyPolicyVersion as string | null | undefined) === undefined) return null
  if (!needsPrivacyAcceptance(me.profile.privacyPolicyVersion, PRIVACY_POLICY_VERSION)) return null
  if (isPrivacyPromptDismissed(sessionStore(), PRIVACY_POLICY_VERSION, me.id)) return null
  const userId = me.id

  function later() {
    dismissPrivacyPrompt(sessionStore(), PRIVACY_POLICY_VERSION, userId)
    setDismissed(true)
  }

  function close() {
    if (busy) return
    later()
  }

  async function onAgree() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const result = await acceptPrivacyPolicy()
    setBusy(false)
    if (result.ok) setAccepted(true)
    else setFailed(true)
  }

  const policy = appLink('/privacy')

  return (
    <Modal open onClose={close} title="Privacy policy" initialFocus=".confirm-actions .btn-outline">
      <p className="muted" style={{ marginTop: 0 }}>We keep a record of the policy version you accept.</p>
      <p>
        <a
          className="text-link"
          {...policy}
          target="_blank"
          rel="noopener noreferrer"
          onClick={event => {
            if (!isNative) { policy.onClick(event); return }
            event.preventDefault()
            openExternal(`${PUBLIC_ORIGIN}/privacy`)
          }}
        >
          Read the privacy policy
        </a>
      </p>
      {failed && <p className="err-text" role="alert">We could not save your choice. Try again.</p>}
      <div className="confirm-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-disabled={busy}
          aria-busy={busy}
          onClick={() => { if (busy) return; void onAgree() }}
        >
          I agree
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          aria-disabled={busy}
          onClick={() => { if (busy) return; later() }}
        >
          Later
        </button>
      </div>
    </Modal>
  )
}
