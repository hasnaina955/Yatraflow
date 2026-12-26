// ============ Auth page ============
import { useEffect, useRef, useState } from 'react'
import { InlineIcon } from '../components/icons'
import { Lock, Mail, RefreshCw, TriangleAlert, Users } from 'lucide-react'
import { SegmentedTabs } from '../components/page/SegmentedTabs'
import { useDb, currentUser, login, loginWithGoogle, signup } from '../store/store'
import { isSupabaseConfigured } from '../lib/supabase'
import { isAdultSignup } from '../lib/ageGate'
import { isReservedEmailDomain, looksLikeEmail } from '../lib/emailShape'
import { currentQuery, replaceRoute } from '../lib/router'
import { ACCOUNT_DELETED_NOTICE } from '../lib/accountDeletion'
import { authNext, inviteEmailRedirect, isInviteNext } from '../lib/authNext'
import { isNative } from '../lib/native'
import { browserSessionStorage } from '../lib/browserStorage'
import { clearPendingPrivacyConsent } from '../lib/privacyConsent'
import { readWebOAuthError } from '../lib/oauthCallback'
import { creatorClaimEmailRedirect } from '../lib/routes'
import { appLink } from '../lib/appLink'
import { passwordMeter } from '../lib/passwordMeter'
import { MISSING_BACKEND_MESSAGE } from '../lib/authErrors'
import { calcPrefillForAuth, calcPrefillBannerText, calcPrefillEmailRedirect, buildCalcPrefillPath } from '../lib/calcPrefill'
import { Field } from '../components/ui'
import { SecretInput } from '../components/SecretInput'
import { DobPicker } from '../components/DobPicker'
import { AuthCoverArt } from '../components/AuthCover'

/** Post-login destination: the `next` param when the auth page was entered
 *  from a deep link (an invite), else My Trips. The param is
 *  attacker-controllable input, so it is validated as a same-app route:
 *  must start with a single "/" and contain only path characters — no
 *  scheme ("https:"), no protocol-relative "//host", no query injection. */
function nextRoute(): string {
  return authNext(currentQuery().get('next'))
}

/** The two tabs of the form. Each tab names the panel it controls. */
const AUTH_TABS = [
  { key: 'login', label: 'Log in', id: 'auth-tab-login', controls: 'auth-panel' },
  { key: 'signup', label: 'Create account', id: 'auth-tab-signup', controls: 'auth-panel' },
] as const

/** The message shown after sign-up when the new account waits for its email
 *  link. The store reports that state as a field, and this page owns the copy.
 *  tests/auth-notice.test.ts pins the field. */
const CONFIRM_EMAIL_COPY = 'Check your email to confirm your account, then log in.'

/** The cover panel copy. The headline is the locked main line. */
const COVER_HEADLINE = 'Plan Indian trips together — not in a chaotic group chat.'
const COVER_LINE = 'Every stop, hour and rupee in one plan your group can actually follow.'
const COVER_CHIPS = ['Free to plan', 'Works offline', 'Made for India'] as const

function GoogleMark() {
  return (
    <svg className="auth-google-mark" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.69 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.05l3.01-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  )
}

/** The page shows one consent line, under the submit button. Each way in
 *  names it with aria-describedby. Google can create an account from either
 *  tab, so the full declaration shows wherever Google shows. Only email login
 *  on its own (the native log in tab) is always for a returning user (#1237). */
const CONSENT_ID = 'auth-consent'

function ConsentLine({ canCreateAccount }: { canCreateAccount: boolean }) {
  const terms = <a className="text-link" {...appLink('/terms')}>Terms</a>
  const privacy = <a className="text-link" {...appLink('/privacy')}>Privacy Policy</a>
  return (
    <p id={CONSENT_ID} className="hint-text auth-consent">
      {canCreateAccount ? (
        <>
          By continuing, you confirm that you’re 18 or older and agree to our {terms}.{' '}
          You consent to the use of your personal data to create and manage your account,
          provide YatraFlow’s services and send you product updates by email, as explained in our {privacy}.
        </>
      ) : (
        <>By logging in, you confirm you’re 18 or older. See our {terms} and {privacy}.</>
      )}
    </p>
  )
}

export function AuthPage({ onNavigate }: { onNavigate: (r: string) => void }) {
  const db = useDb()
  const me = currentUser(db)
  const [mode, setMode] = useState<'login' | 'signup'>(currentQuery().get('mode') === 'signup' ? 'signup' : 'login')
  const [signupVisit, setSignupVisit] = useState(0)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(() =>
    isNative || typeof window === 'undefined'
      ? null
      : readWebOAuthError(window.location.search, window.location.hash),
  )
  /** Success or info copy for the form, such as "check your email". It is kept
   *  apart from `error`: a new error clears it, and a new notice clears an error. */
  // J6: the account deletion lands here with ?deleted=1 and a short notice.
  const [notice, setNotice] = useState<string | null>(() => currentQuery().get('deleted') === '1' ? ACCOUNT_DELETED_NOTICE : null)
  const [outgoingMessage, setOutgoingMessage] = useState<{ error: string | null; notice: string | null } | null>(null)
  /** Field-scoped errors. The form-level `error` above is for failures with
   *  no single field to blame (bad credentials, network); a field's own
   *  failure (empty name, short password) belongs on that field, marked and
   *  focused (review finding 5 — the password check used to post to the
   *  form-level alert instead). */
  const [nameErr, setNameErr] = useState<string | null>(null)
  // #1235 — a reserved example address is named on the email field itself.
  const [emailErr, setEmailErr] = useState<string | null>(null)
  const [passwordErr, setPasswordErr] = useState<string | null>(null)
  const [dob, setDob] = useState('')
  const [dobErr, setDobErr] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const dobRef = useRef<HTMLInputElement>(null)
  // Today as YYYY-MM-DD (local): the date input's max, so the picker cannot
  // offer a future day.
  const now = new Date()
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  /** The form-level alert, for failures no single field owns. */
  const errRef = useRef<HTMLDivElement>(null)

  const [saving, setSaving] = useState(false)
  const [googleSaving, setGoogleSaving] = useState(false)
  /** Counts the submits. The password hides again at each one (#1233). */
  const [submitCount, setSubmitCount] = useState(0)
  // A calculator visitor arrives here from /new with their estimate stashed
  // (src/lib/calcPrefill.ts). The sentence names only what the row carries,
  // and it is read once on mount. The row is NOT cleared: the create form
  // reads the same one after sign-up.
  const [pendingCalc] = useState(() => nextRoute() === '/new' ? calcPrefillForAuth(currentQuery().toString()) : calcPrefillForAuth(''))
  const calcBanner = pendingCalc ? calcPrefillBannerText(pendingCalc) : null
  // The invite cue shows on the log in form only, and only for an invite route.
  const inviteRoute = isInviteNext(nextRoute())
  // The live password hint. Sign-up only: log in never counts characters.
  const meter = passwordMeter(password)

  // Navigation changes the URL synchronously. A repeated effect must not
  // read the new URL and send the member on from the invite to My trips.
  const redirected = useRef(false)
  useEffect(() => {
    if (!me || redirected.current) return
    redirected.current = true
    const next = nextRoute()
    onNavigate(pendingCalc?.calc ? buildCalcPrefillPath(pendingCalc) : next)
  }, [me, onNavigate, pendingCalc])

  // A form-level failure has no single field to blame, and the submit is the
  // last control in the card — so without this the next Tab leaves the form and
  // a screen reader hears an alert the keyboard never reaches. CreateTrip's
  // F-15 rule focuses its alert for exactly this case.
  useEffect(() => {
    if (error) errRef.current?.focus()
  }, [error])

  useEffect(() => {
    if (isNative) return
    const oauthErr = readWebOAuthError(window.location.search, window.location.hash)
    if (!oauthErr) return
    clearPendingPrivacyConsent(browserSessionStorage())
    const cleanParams = new URLSearchParams(window.location.search)
    cleanParams.delete('error')
    cleanParams.delete('error_description')
    cleanParams.delete('error_code')
    const qs = cleanParams.toString()
    replaceRoute(qs ? `/auth?${qs}` : '/auth')
  }, [])

  useEffect(() => {
    if (!isNative || !googleSaving) return
    const clearBusy = () => {
      if (document.visibilityState === 'visible') setGoogleSaving(false)
    }
    document.addEventListener('visibilitychange', clearBusy)
    window.addEventListener('focus', clearBusy)
    return () => {
      document.removeEventListener('visibilitychange', clearBusy)
      window.removeEventListener('focus', clearBusy)
    }
  }, [googleSaving])

  async function startGoogleAuth() {
    setError(null)
    setNotice(null)
    setOutgoingMessage(null)
    // #1237 — no tick comes before Google. The one consent line under the
    // submit button carries the declaration of 18 or older.
    setGoogleSaving(true)
    const failSafe = setTimeout(() => setGoogleSaving(false), 10000)
    const r = await loginWithGoogle(nextRoute())
    if (!r.ok) {
      clearTimeout(failSafe)
      setError(r.error ?? 'Google sign-in failed.')
      setGoogleSaving(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitCount(count => count + 1)
    setError(null)
    setNotice(null)
    setOutgoingMessage(null)
    setNameErr(null)
    setEmailErr(null)
    setPasswordErr(null)
    setDobErr(null)
    setSaving(true)
    // Safety net: if the session never materialises (e.g. hydration failure),
    // re-enable the form so the user isn't stuck on a disabled button.
    const failSafe = setTimeout(() => setSaving(false), 10000)
    // #1235 — a reserved example address is refused before any request. A
    // request that is never sent gives the browser no password to save.
    if (email.trim() && isReservedEmailDomain(email)) {
      clearTimeout(failSafe)
      setEmailErr('Enter your own email address. "name@example.com" is a placeholder, not a real address.')
      setSaving(false)
      emailRef.current?.focus()
      return
    }
    // The form sets noValidate, so the browser shows no bubble of its own. A
    // filled email field with the wrong shape gets the form error line here.
    if (email.trim() && !looksLikeEmail(email)) {
      clearTimeout(failSafe)
      setError('Enter a valid email address.')
      setSaving(false)
      return
    }
    if (mode === 'login') {
      // The server answers an empty request with its own text. The page
      // asks for the fields first, so an empty form never reaches the server.
      if (!email.trim() || !password) {
        clearTimeout(failSafe)
        setError('Enter your email and password.')
        setSaving(false)
        return
      }
      const r = await login(email, password)
      if (!r.ok) { clearTimeout(failSafe); setError(r.error ?? 'Login failed'); setSaving(false); return }
    } else {
      if (!name.trim()) {
        clearTimeout(failSafe)
        setNameErr('Tell us your name.')
        setSaving(false)
        // Field-level error + focus, matching CreateTrip's F-15 rule: the
        // message goes on the field that failed, and focus follows it, so
        // nobody has to hunt for what broke.
        nameRef.current?.focus()
        return
      }
      if (password.length < 8) {
        clearTimeout(failSafe)
        setPasswordErr('Passwords need at least 8 characters.')
        setSaving(false)
        // Field-level, like the name check above: the message goes on the
        // field that failed and focus follows it.
        passwordRef.current?.focus()
        return
      }
      // Adults-only signup (see lib/ageGate for the why). The date of birth
      // is checked here and never stored.
      if (!isAdultSignup(dob, new Date())) {
        clearTimeout(failSafe)
        setDobErr('You need to be 18 or older to create an account.')
        setSaving(false)
        // Field-level, like the checks above: the message goes on the field
        // that failed and focus follows it.
        dobRef.current?.focus()
        return
      }
      const emailRedirectTo = creatorClaimEmailRedirect(nextRoute(), window.location.origin)
      const calcRedirectTo = !emailRedirectTo && nextRoute() === '/new'
        ? calcPrefillEmailRedirect(pendingCalc, window.location.origin)
        : undefined
      const inviteRedirect = inviteEmailRedirect(nextRoute(), window.location.origin)
      const r = await signup(name, email, password, emailRedirectTo ?? calcRedirectTo ?? inviteRedirect)
      if (!r.ok) { clearTimeout(failSafe); setError(r.error ?? 'Signup failed'); setSaving(false); return }
      // The account waits for its email link. That is a notice, not a failure.
      if (r.needsConfirmation) {
        clearTimeout(failSafe)
        setNotice(emailRedirectTo ? 'Check your email to confirm your account and return to your creator profile.' : CONFIRM_EMAIL_COPY)
        setSaving(false)
        return
      }
    }
    // Deliberately do NOT navigate here. The store hydrates asynchronously on
    // the auth event; navigating before `me` is set makes the router fall
    // through to the landing page. The `me` effect below navigates once the
    // session is actually visible to the app.
  }

  // The tab row is SegmentedTabs in its tablist variant. It gives role="tab",
  // aria-selected, a roving tabindex, and the arrow, Home and End keys. The form
  // sits in one panel whose label follows the active tab. Every switch clears
  // every message. A stale error never follows the user to the other form.
  function switchMode(key: string) {
    if (mode === 'login' && key === 'signup') setSignupVisit(visit => visit + 1)
    setMode(key === 'signup' ? 'signup' : 'login')
    if (error || notice) setOutgoingMessage({ error, notice })
    setError(null); setNotice(null); setNameErr(null); setEmailErr(null); setPasswordErr(null); setDobErr(null)
  }

  return (
    <div className="auth-wrap page-enter">
      <div className="auth-shell">
        {/* The cover is decoration plus the product line. On a phone only the
            art strip shows; the glass panel is desktop only. */}
        <div className="auth-cover">
          <AuthCoverArt />
          <div className="auth-cover-panel">
            <p className="auth-cover-title">{COVER_HEADLINE}</p>
            <p className="auth-cover-line">{COVER_LINE}</p>
            <ul className="auth-cover-chips">
              {COVER_CHIPS.map((chip, i) => <li key={chip} className={i === 0 ? 'auth-chip is-primary' : 'auth-chip'}>{chip}</li>)}
            </ul>
          </div>
        </div>
        <div className="card auth-card" data-mode={mode}>
          <h1 className="auth-crossfade">
            <span aria-hidden={mode !== 'login'} className="auth-login-copy">Welcome back</span>
            <span aria-hidden={mode !== 'signup'} className="auth-signup-copy">Create your account</span>
          </h1>
          <p className="muted small auth-description auth-crossfade">
            <span aria-hidden={mode !== 'login'} className="auth-login-copy">Log in to your trip plans.</span>
            <span aria-hidden={mode !== 'signup'} className="auth-signup-copy">Free to plan. No card needed.</span>
          </p>

          {/* What the visitor was pricing before they came here. Static content
              on arrival, so it is a plain paragraph — not a live region. */}
          {calcBanner && <p className="hub-note">{calcBanner}</p>}

          <SegmentedTabs semantics="tablist" className="tabbar tabbar-sunken auth-tabs" label="Login or sign up" items={AUTH_TABS} value={mode} onChange={switchMode} />

          {/* Say so up front: a build with no Supabase project compiled in can
              only ever fail, and "Failed to fetch" blames the wrong thing. */}
          {!isSupabaseConfigured && (
            <div className="err-text auth-backend-warning" role="status">
              <InlineIcon icon={TriangleAlert} size={13} gap={4} /><strong>This build has no backend configured.</strong>
              <div className="small auth-backend-detail">{MISSING_BACKEND_MESSAGE}</div>
            </div>
          )}

          {/* `role="tabpanel"` is not allowed on `<form>`, so the panel wrapper
              carries it (and the id the tablist's aria-controls points at); the
              form inside stays a plain form. */}
          <div id="auth-panel" role="tabpanel" aria-labelledby={mode === 'login' ? 'auth-tab-login' : 'auth-tab-signup'}>
          {/* Google sign-in is web-only until the Android shell has a verified
              App Link. A custom-scheme callback can be claimed by any app. */}
          {!isNative && (
          <div className="auth-oauth">
            <button
              type="button"
              className="btn btn-outline auth-google-btn"
              aria-describedby={CONSENT_ID}
              disabled={saving || googleSaving}
              onClick={startGoogleAuth}
            >
              {googleSaving ? <RefreshCw className="auth-spin" size={15} aria-hidden="true" /> : <GoogleMark />}
              <span>{googleSaving ? 'Opening Google…' : 'Continue with Google'}</span>
            </button>
            <div className="auth-divider" aria-hidden="true"><span>Or use email</span></div>
          </div>
          )}
          <form className="auth-form" onSubmit={submit} noValidate>
            {/* The sign-up fields enter together as one block (auth.css). */}
            <div className="auth-extra-clip" inert={mode !== 'signup'} aria-hidden={mode !== 'signup'}>
              <div className="auth-extra">
                <Field label="Your name" error={nameErr ?? undefined}>
                  <input className="input" name={mode === 'signup' ? 'name' : undefined} autoComplete="name" ref={nameRef} value={name}
                    onChange={e => { setName(e.target.value); if (nameErr) setNameErr(null) }} placeholder="e.g. Meera Nair" />
                </Field>
                <Field label="Date of birth" hint="Checked at signup. Never stored." error={dobErr ?? undefined}>
                  <DobPicker key={signupVisit} focusRef={dobRef} value={dob} max={todayISO}
                    onChange={v => { setDob(v); if (dobErr) setDobErr(null) }} />
                </Field>
              </div>
            </div>
            {/* #1235 — the placeholder is a prompt. An example address here read
                as a filled-in value, and a browser then saved it as a login. */}
            <Field label="Email" lead={<Mail size={15} aria-hidden="true" />} error={emailErr ?? undefined}>
              <input className="input input--placeholder-muted" type="email" name="email" autoComplete="email" spellCheck={false} value={email} ref={emailRef}
                onChange={e => { setEmail(e.target.value); if (emailErr) setEmailErr(null) }} placeholder="Your email" />
            </Field>
            <div className="auth-password">
              <Field label="Password" lead={<Lock size={15} aria-hidden="true" />} hint={meter.text} hideHintFromAssistiveTech={mode === 'login'} error={passwordErr ?? undefined}>
                {/* #1233 — the eye button shows and hides the password. A change of
                    tab, and each submit, hide it again. */}
                <SecretInput name="password" data-short={mode === 'signup' && meter.short ? 'true' : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : undefined} value={password} onChange={e => { setPassword(e.target.value); if (passwordErr) setPasswordErr(null) }} placeholder="••••••••" ref={passwordRef} hideKey={`${mode}|${signupVisit}|${submitCount}`} />
              </Field>
            </div>
            <div className="sr-only" role="status" aria-live="polite">{notice}</div>
            <div className="auth-message-clip" data-visible={Boolean(error || notice)} inert={!error && !notice} aria-hidden={!error && !notice}
              onTransitionEnd={e => { if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows' && !error && !notice) setOutgoingMessage(null) }}>
              <div className="auth-message-content" data-error={Boolean(error || outgoingMessage?.error)}>
                {(notice || outgoingMessage?.notice) && <div className="hub-note auth-submit-notice" aria-hidden="true">{notice || outgoingMessage?.notice}</div>}
                {(error || outgoingMessage?.error) && <div className="err-text auth-submit-error" role="alert" tabIndex={-1} ref={errRef}><InlineIcon icon={TriangleAlert} size={13} gap={4} />{error || outgoingMessage?.error}</div>}
              </div>
            </div>
            <button type="submit" className="btn btn-primary auth-submit" aria-describedby={CONSENT_ID} disabled={saving || googleSaving}>
              {saving && <RefreshCw className="auth-spin" size={15} aria-hidden="true" />}
              <span className="auth-crossfade">
                <span aria-hidden={mode !== 'login'} className="auth-login-copy">{saving ? 'Signing in…' : 'Log in'}</span>
                <span aria-hidden={mode !== 'signup'} className="auth-signup-copy">{saving ? 'Creating account…' : 'Create account'}</span>
              </span>
            </button>
            <ConsentLine canCreateAccount={!isNative || mode === 'signup'} />
            <div className="auth-reset-clip" inert={mode !== 'login'} aria-hidden={mode !== 'login'}>
              <p className="hint-text auth-reset-help">
                Forgot your password? Resets aren’t self-serve yet.{' '}
                <a className="text-link" href="mailto:support@yatraflow.in?subject=Reset%20my%20YatraFlow%20password">Mail support and we’ll reset it</a>.
              </p>
            </div>
          </form>
          </div>

          <p className="hint-text auth-sample-note">
            Three sample trips arrive in My Trips on first sign-in. Delete them any time.
          </p>

          {/* Only an invite route earns this line. On a plain log in it would be false. */}
          {inviteRoute && (
            <div className="auth-invite-clip" inert={mode !== 'login'} aria-hidden={mode !== 'login'}>
              <div>
                <div className="auth-invite-cue">
                  <Users size={16} aria-hidden="true" />
                  <span>Log in to return to your invite and confirm the trip.</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
