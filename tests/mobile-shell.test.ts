// Mobile / Android-shell UX invariants (native-shell pass).
// Static source checks: they read the shipped files as text, so a regression
// in any of these shell-only rules fails CI without a device, an emulator or a
// browser. The recurring theme is website parity — every bottom-chrome rule
// here exists to prove the web build renders exactly what it rendered before.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CREATE_PATH, CREATE_ROUTE } from '../src/lib/routes'
import { navDestinations } from '../src/components/BottomNav'
import { readCssSource } from '../scripts/css-source-graph.mjs'

const css = readCssSource('src/styles.css')
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
/** `app` with the route constants spelled out — the create route is an imported
 *  constant since #398, and the reachability checks below look for the
 *  destinations themselves. */
const appResolved = app.split('CREATE_ROUTE').join(CREATE_ROUTE).split('CREATE_PATH').join(CREATE_PATH)
const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')

const source = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

it('the Android device smoke test expects the installed application ID', () => {
  const build = source('android/app/build.gradle')
  const smoke = source('android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java')
  const applicationId = build.match(/^\s*applicationId\s+"([^"]+)"/m)?.[1]
  expect(applicationId).toBeTruthy()
  expect(smoke).toContain('getTargetContext()')
  expect(smoke).toContain(`assertEquals("${applicationId}", appContext.getPackageName())`)
})

/** Every declaration block in `cssText` whose selector is exactly `selector`. */
function rules(cssText: string, selector: string): string[] {
  const out: string[] = []
  let from = 0
  for (;;) {
    const at = cssText.indexOf(selector + ' {', from)
    if (at === -1) return out
    let depth = 0
    let end = at
    for (let i = cssText.indexOf('{', at); i < cssText.length; i++) {
      if (cssText[i] === '{') depth++
      else if (cssText[i] === '}' && --depth === 0) { end = i + 1; break }
    }
    if (end <= at) return out
    out.push(cssText.slice(at, end))
    from = end
  }
}

// 1 ---------------------------------------------------------------------------

describe('bottom navigation is the phone primary nav (shell and phone web)', () => {
  const nav = source('src/components/BottomNav.tsx')

  it('ships the four primary destinations for everyone, Profile last', () => {
    const dests = navDestinations().map(d => d.to)
    expect(dests).toEqual(['/', '/trips', '/explore', '/profile'])
    expect(dests[dests.length - 1]).toBe('/profile')
  })

  it('uses real buttons and marks the current page for assistive tech', () => {
    expect(nav).toContain('<button')
    expect(nav).toContain('type="button"')
    expect(nav).toContain("aria-current={active ? 'page' : undefined}")
    expect(nav).toContain('role="navigation"')
    expect(nav).toContain('aria-label="Primary"')
  })

  it('keeps the trip workspace under My trips and leaves other routes unlit', () => {
    expect(nav).toContain("path.startsWith('/mytrips/')")
    expect(nav).toContain('return null')
  })

  it('mounts behind the shared showTabBar gate in App.tsx', () => {
    expect(app).toContain("import { BottomNav } from './components/BottomNav'")
    // Row 27a: signed in, native shell or phone web. #1064: the centre slot
    // carries the universal Add control.
    expect(app).toContain('const tabBar = showTabBar({ native: isNative, phoneWidth: phoneWeb, signedIn: signedInShell })')
    expect(app).toContain('{tabBar && <BottomNav route={route} onNavigate={navigate} unread={unread} centre={addSlot} web={!isNative} hide={barHide} noFade={noBarFade} />}')
    // The web pill draws only the round Add on the full-screen phone Map.
    expect(app).toContain('<UniversalAdd variant="pill" mapOnly')
  })

  it('hides the website top bar for the signed-in shell', () => {
    // The signed-in app drops the floating topnav entirely — its controls
    // (theme, notifications, account) relocate to the Profile page. The
    // topnav stays for signed-out users (login entry) and the web.
    expect(app).toContain('(!isNative || !signedInShell) &&')
    // And the relocated controls actually landed in Profile:
    const profile = source('src/pages/Profile.tsx')
    // The theme toggle now lives in the Display and appearance section, so the
    // gate reads that section's label rather than the old standalone card title.
    expect(profile).toContain('Display and appearance')
    expect(profile).toContain('setTheme(!dark)')
    expect(profile).toContain('notificationsFor(me.id)')
    expect(profile).toContain('feedbackHref()')
    expect(profile).toContain('logout()')
  })

  it('hides the website footer for the signed-in shell, beside the top bar and the bottom bar', () => {
    // #1055: the footer had no platform gate, so the native Day view ended
    // with the website's Plan, Help, Creators and Company groups. The
    // signed-in shell keeps the bottom bar and no website chrome.
    expect(app).toContain('(!isNative || !signedInShell) &&')
    expect(app).toContain('{tabBar && <BottomNav')
    const at = app.indexOf('<footer className="footer">')
    expect(at).toBeGreaterThan(-1)
    // The gate opens directly above the element, so the footer is its first
    // and only child.
    const gateBody = '{!isNative && !showOfflinePack && ('
    const gate = app.lastIndexOf(gateBody, at)
    expect(gate, 'the footer needs a !isNative gate').toBeGreaterThan(-1)
    expect(app.slice(gate + gateBody.length, at).trim()).toBe('')
    // The gate closes after the element, so no part of the footer leaks out.
    const elementEnd = app.indexOf('</footer>', at)
    expect(elementEnd).toBeGreaterThan(at)
    expect(app.slice(elementEnd, elementEnd + 40)).toMatch(/<\/footer>\s*\)/)
  })

  it('gates the hamburger, card drawer and fallback tray identically — no dead control in the shell', () => {
    expect(css).toContain('html.native-shell .nav-links { display: none; }')
    // Signed-in phone web gets the card drawer; signed-out/tablet web keeps
    // the fallback tray; native shell renders neither.
    expect(app).toContain('{mobileNav && !isNative && !showPhoneChrome && (')
    expect(app).toContain('{showPhoneChrome && (')
    expect(app).toMatch(/\{!isNative && \(\s*<button\s+className="mobile-nav-btn"/)
    const drawer = source('src/components/PhoneChrome.tsx')
    expect(drawer).toContain('My trips')
    expect(drawer).toContain('Plan a trip')
    expect(drawer).toContain('Explore')
    expect(drawer).toContain('Creator hub')
    // the tray and drawer keep every destination reachable
    for (const dest of ['/trips', '/new', '/explore', '/creator-hub', '/profile']) {
      expect(appResolved + drawer, `${dest} must stay reachable`).toContain(dest)
    }
  })

  it('offers How it works and the calculator hub to a signed-out web visitor, in the topnav and the tray', () => {
    // The topnav pair sits behind the signed-out gate and the web gate. The
    // hub is a static page, so it is a plain href with no pill key.
    const pill = app.slice(app.indexOf('<PillNav activeKey={route}'), app.indexOf('</PillNav>'))
    expect(pill).toContain('{showSignedOutNav && !me && !sessionUserId && !isNative && <>')
    expect(pill).toContain('data-pill-key="/how-it-works"')
    expect(pill).toMatch(/<a className="nav-link topnav-extra" href="\/trip-cost-calculators\/">Calculators<\/a>/)
    expect(pill).not.toMatch(/data-pill-key="\/trip-cost-calculators/)
    // The tray is web-only already, so its pair needs only the signed-out gate.
    const trayAt = app.indexOf('<div className="mobile-menu"')
    const tray = app.slice(trayAt, app.indexOf('</div>', trayAt))
    expect(tray).toContain('{showSignedOutNav && !me && !sessionUserId && <>')
    expect(tray).toContain("{...appLink('/how-it-works')}")
    expect(tray).toMatch(/<a className="nav-link" href="\/trip-cost-calculators\/">/)
  })

  it('shows the signed-out items at once with no stored session, and waits for hydrate when one may be stored', () => {
    // The hint is read once at mount. With no stored session, the reader is signed
    // out for certain. Otherwise the items wait for `ready`, then show only when no
    // user is signed in. Both gates read the same flag.
    expect(app).toMatch(/import \{ supabaseSessionKey \} from '\.\/lib\/supabase'/)
    expect(app).toMatch(/import \{ browserLocalStorage, storedSessionHint \} from '\.\/lib\/storedSession'/)
    expect(app).toMatch(/const \[storedSession\] = useState\(\(\) => storedSessionHint\(browserLocalStorage\(\), supabaseSessionKey \?\? ''\)\)/)
    expect(app).toMatch(/const showSignedOutNav = storedSession === 'absent' \|\| ready/)
    expect(app).toContain("parts[0] !== 'auth' && (showSignedOutNav ? (")
    const pill = app.slice(app.indexOf('<PillNav activeKey={route}'), app.indexOf('</PillNav>'))
    expect(pill).toMatch(/\{showSignedOutNav && !me && !sessionUserId && !isNative && <>/)
    const trayAt = app.indexOf('<div className="mobile-menu"')
    const tray = app.slice(trayAt, app.indexOf('</div>', trayAt))
    expect(tray).toMatch(/\{showSignedOutNav && !me && !sessionUserId && <>\s*<a className=\{`nav-link \$\{route === '\/how-it-works'/)
    // The older forms are gone from both places: the ready-only gate and the unguarded gate.
    expect(pill).not.toMatch(/\{ready && !me/)
    expect(tray).not.toMatch(/\{ready && !me/)
    expect(pill).not.toMatch(/\{!me && !sessionUserId && !isNative && <>/)
    expect(tray).not.toMatch(/\{!me && !sessionUserId && <>\s*<a className=\{`nav-link \$\{route === '\/how-it-works'/)
  })

  it('keeps a single, compact sign-up label beside Log in when space is tight', () => {
    const collapse = source('src/styles/components/topnav-collapse.css')
    expect(source('src/App.tsx')).toMatch(/className="topnav-signup">Start planning free<\/span>\s*<span className="topnav-compact">Plan free/)
    expect(collapse).toMatch(/\.topnav-compact \{\s*display: none;/)
    expect(collapse).toMatch(/@media \(max-width: 980px\) \{\s*\.topnav-signup \{\s*display: none;\s*\}\s*\.topnav-compact \{\s*display: inline;/)
  })

  it('moves the two added topnav items into the tray between 721px and 860px, where they would overflow', () => {
    // Measured in the browser: beside Explore, the pair overflowed the bar by 18px at 721px,
    // and "How it works" wrapped onto three lines. Explore stays inline in that band.
    const collapse = source('src/styles/components/topnav-collapse.css')
    expect(collapse).toMatch(/@media \(min-width: 721px\) and \(max-width: 860px\) \{\s*\.topnav-extra \{\s*display: none;/)
    expect(collapse).toMatch(/\.topnav:has\(\.topnav-extra\) \.mobile-nav-btn \{\s*display: inline-flex;/)
    // The stylesheet graph carries the rule, so the owner file is imported.
    expect(css).toMatch(/@media \(min-width: 721px\) and \(max-width: 860px\) \{\s*\.topnav-extra \{/)
  })
})

// 2 ---------------------------------------------------------------------------

describe('safe-area fallback chain', () => {
  it('never reads env(safe-area-*) bare', () => {
    // Strip the canonical chain; anything env(safe-area-*) still standing is a
    // consumer that skipped it (env() reads 0 on Android WebViews).
    const stripped = css.replace(
      /var\(--safe-area-inset-(top|right|bottom|left),\s*env\(safe-area-inset-\1,\s*0px\)\)/g,
      'SAFE',
    )
    const bare = [...stripped.matchAll(/env\(safe-area[^)]*\)/g)].map(m => m[0])
    expect(bare, `bare env() reads: ${bare.join('; ')}`).toEqual([])
  })

  it('routes the shared bottom token through that same chain', () => {
    expect(css).toContain('--safe-bottom: var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px));')
  })
})

// 3 ---------------------------------------------------------------------------

describe('bottom chrome offset', () => {
  it('keeps the shell offset inert on the web until the web bar mounts', () => {
    // Exactly four definitions: the :root default the website resolves, the
    // shell's, the shell's own Map drop to 0px (row 27a, scoped under
    // html.native-shell so it never reaches the web), and the phone web bar's,
    // which only applies while that bar is in the DOM and not stepped aside for
    // the Map. A fifth (or a reordering) would let a shell value leak out.
    const defs = [...css.matchAll(/--shell-nav-h:\s*([^;]+);/g)].map(m => m[1].trim())
    expect(defs, 'web default 0px, shell 88px, shell Map 0px, web bar 88px').toEqual(['0px', '88px', '0px', '88px'])
    expect(rules(css, 'html.native-shell').join('\n')).toContain('--shell-nav-h: 88px;')
    expect(css).toContain("html:has(.bottom-nav[data-web='true']:not([data-hide='map'])) {\n  --shell-nav-h: 88px;")
    expect(css).toContain('--bottom-ui-offset: calc(var(--shell-nav-h) + var(--safe-bottom));')
  })

  const lifted: Array<[string, string]> = [
    ['.app-shell', 'padding-bottom: var(--bottom-ui-offset)'],
    ['.toast-zone', 'bottom: calc(18px + max(var(--bottom-ui-offset), var(--phone-fab-clearance)) + var(--dock-h))'],
    ['.ai-fab', 'bottom: calc(18px + var(--bottom-ui-offset))'],
    ['.bench-dock', 'bottom: calc(12px + var(--bottom-ui-offset))'],
    ['.ts-savebar', 'padding: 8px 0 calc(8px + var(--bottom-ui-offset))'],
    ['.trip-dock', 'bottom: calc(12px + var(--bottom-ui-offset))'],
  ]

  it.each(lifted)('%s clears the bottom nav and the gesture bar', (selector, decl) => {
    expect(rules(css, selector).join('\n')).toContain(decl)
  })

  it('leaves the true-bottom overlays on the raw inset', () => {
    // These paint ABOVE the nav (--z-modal / --z-impact / --z-drawer /
    // --z-map-expanded all beat --z-nav-glass), so they own the real bottom
    // edge and must not be pushed up by the shell's nav.
    for (const sel of ['.modal', '.modal-overlay', '.impact-sheet', '.ai-drawer', '.ai-input-row', '.map-shell--expanded']) {
      expect(rules(css, sel).join('\n'), `${sel} owns the bottom edge`).not.toContain('--bottom-ui-offset')
    }
  })

  it('sizes the nav itself to the safe area and the nav glass rung', () => {
    const nav = rules(css, '.bottom-nav').join('\n')
    const wrap = rules(css, '.bar-opt3-wrap').join('\n')
    expect(wrap).toContain('padding: 16px 14px calc(16px + var(--safe-bottom))')
    expect(nav).toContain('z-index: var(--z-nav-glass)')
  })
})

// 4 ---------------------------------------------------------------------------

describe('inline map gestures', () => {
  const mapcn = source('src/components/mapcn/map.tsx')
  const tripMap = source('src/components/TripMap.tsx')

  /**
   * The shipped body of CooperativeGestures' effect, brace-matched out of the
   * file. It is still read as text — but the unit under test here is the ORDER
   * of the guard, and only running the real statements can show that a fine
   * pointer never reaches MapLibre's handler.
   */
  function cooperativeEffectBody(): string {
    const fn = tripMap.indexOf('function CooperativeGestures(')
    const open = tripMap.indexOf('useEffect(() => {', fn)
    expect(fn, 'CooperativeGestures is mounted').toBeGreaterThan(-1)
    expect(open, 'it switches through an effect').toBeGreaterThan(-1)
    let depth = 0
    for (let i = tripMap.indexOf('{', open); i < tripMap.length; i++) {
      if (tripMap[i] === '{') depth++
      else if (tripMap[i] === '}' && --depth === 0) {
        return tripMap.slice(tripMap.indexOf('{', open) + 1, i)
      }
    }
    throw new Error('CooperativeGestures: unbalanced effect body')
  }

  /** Run that body against a stub map and record every handler call it makes. */
  function runSwitch(opts: { coarse: boolean; enabled: boolean }): string[] {
    const calls: string[] = []
    const map = {
      cooperativeGestures: {
        enable: () => calls.push('enable'),
        disable: () => calls.push('disable'),
      },
    }
    try {
      new Function(
        'map', 'isLoaded', 'enabled', 'prefersCooperativeGestures',
        cooperativeEffectBody(),
      )(map, true, opts.enabled, () => opts.coarse)
    } catch (e) {
      throw new Error(`could not execute the shipped effect body verbatim: ${String(e)}`)
    }
    return calls
  }

  it('opts every embed into cooperative gestures on touch devices only', () => {
    // One exported predicate, called by the construction default...
    expect(mapcn).toContain('export function prefersCooperativeGestures(): boolean')
    expect(mapcn).toContain('cooperativeGestures: prefersCooperativeGestures()')
    expect(mapcn).toContain('"(pointer: coarse)"')
    // The default must be declared BEFORE the caller's props, so an embed can
    // still opt out at construction.
    const from = mapcn.indexOf('new MapLibreGL.Map({')
    const init = mapcn.slice(from, mapcn.indexOf('});', from))
    expect(init.indexOf('cooperativeGestures:')).toBeGreaterThan(-1)
    expect(init.indexOf('cooperativeGestures:')).toBeLessThan(init.indexOf('...props,'))
  })

  it('switches through that same predicate and never enables it on a fine pointer', () => {
    // ...and by the runtime switch, which imports that exact symbol rather than
    // re-deriving the pointer query — so the two paths cannot drift apart.
    expect(tripMap).toMatch(
      /import\s*\{[^}]*\bprefersCooperativeGestures\b[^}]*\}\s*from\s*'\.\/mapcn\/map'/,
    )
    expect(tripMap).not.toContain('(pointer: coarse)')

    // An embed keeps the two-finger mode on a coarse pointer; the expanded
    // overlay and the dedicated Map tab both hand gestures back.
    expect(tripMap).toContain(
      '<CooperativeGestures enabled={wantsCooperativeGestures({ dedicated, expanded })} />',
    )
    expect(runSwitch({ coarse: true, enabled: true })).toEqual(['enable'])
    expect(runSwitch({ coarse: true, enabled: false })).toEqual(['disable'])

    // A fine pointer reaches neither call. enable() would block plain
    // wheel-zoom and paint the two-finger hint over a mouse desktop, and
    // disable() has nothing to undo — the constructed state is already right.
    expect(runSwitch({ coarse: false, enabled: true })).toEqual([])
    expect(runSwitch({ coarse: false, enabled: false })).toEqual([])
    const body = cooperativeEffectBody()
    const gate = body.indexOf('prefersCooperativeGestures()')
    expect(gate, 'the fine-pointer gate must exist').toBeGreaterThan(-1)
    expect(gate, 'and must precede the first handler call').toBeLessThan(
      body.indexOf('map.cooperativeGestures'),
    )
  })
})

// 6 ---------------------------------------------------------------------------

describe('the shell never renders the marketing landing', () => {
  it('keeps the hydration ready-gate covering the bare route inside the shell', () => {
    // The web paints its landing instantly while the store hydrates (the
    // !bareRoute exclusion); the installed app must show the loading block
    // instead, so a signed-in user never flashes the website's home — logo
    // bar and all — before their app home arrives. Regression: the gate used
    // to exclude the bare route unconditionally, so every launch flashed the
    // marketing landing for as long as hydration took past the splash.
    // #673 adds a third case: a web visit with a stored session waits too.
    expect(app).toContain('(!bareRoute || isNative || holdLanding)')
  })

  it('falls an unknown deep link back to the app home in the shell, not the landing', () => {
    // The route switch's default is the LAST "default:" in the file — every
    // lazy import above also writes `.then(m => ({ default: … }))`.
    const at = app.lastIndexOf('default:')
    expect(at).toBeGreaterThan(-1)
    const body = app.slice(at, at + 500)
    expect(body).toContain('isNative && me')
    expect(body).toContain('<NativeHomePage')
  })
})

// 5 ---------------------------------------------------------------------------

describe('soft keyboard resizes the WebView', () => {
  it('pins adjustResize on MainActivity instead of the platform default', () => {
    expect(manifest).toContain('android:windowSoftInputMode="adjustResize"')
    // The attribute form, not the word — the manifest's own comment about the
    // default heuristic must not satisfy (or break) this check.
    expect(manifest).not.toContain('android:windowSoftInputMode="adjustUnspecified"')
  })
})
