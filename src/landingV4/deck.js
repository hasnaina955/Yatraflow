import { motionTiming, staggerStep } from '../lib/motion'
// DOM animation driver for the travel prints. React owns the rest of the page.
export function mountDeck(root, sound) {
  const slow = motionTiming('--motion-slow').duration
  const travel = motionTiming('--motion-slower').duration
  const stagger = parseFloat(getComputedStyle(root).getPropertyValue('--stagger-step')) || 60
  const events = new AbortController()
  const { signal } = events
  const $ = (id) => root.querySelector('#' + id)
  const trip = [
    ['Kochi', 'Fort Kochi fishing nets', 'Lunch in Mattancherry', 'Jew Town walk', 'Fort Kochi beach'],
    ['Munnar', 'Walk through the tea gardens', 'Lunch in Munnar town', 'Tea Museum', 'Mattupetty Dam'],
    ['Thekkady', 'Periyar forest walk', 'Lunch in Kumily', 'Spice garden tour', 'Periyar Lake boat ride'],
    ['Alleppey', 'Backwater canoe ride', 'Lunch by the canals', 'Alleppey beach', 'Coir museum'],
  ]
  let active = 1
  try {
    active = Number(sessionStorage.getItem('yf-sample-day') ?? 1) % 4
    if (!Number.isInteger(active) || active < 0) active = 1
  } catch {}
  const firstPhoto = active
  const selected = [-1, -1, -1, -1]
  const days = [...root.querySelectorAll('.photo')]
  const choices = [...root.querySelectorAll('.choice')]
  function render() {
    const [city, morning, lunch, ...options] = trip[active]
    const vote = selected[active]
    days.forEach((day, i) => day.setAttribute('aria-pressed', i === active))
    $('dayTitle').textContent = 'Day ' + (active + 1) + ' in ' + city
    $('early').textContent = morning
    $('lunch').textContent = lunch
    $('late').textContent = [
      'Group vote in progress',
      options[0] + ' · 3 of 4',
      'Tied vote · decide together',
    ][vote + 1]
    choices.forEach((b, i) => {
      const count = 2 - i + Number(i === vote)
      b.setAttribute('aria-pressed', i === vote)
      b.style.setProperty('--ratio', count / (vote < 0 ? 3 : 4))
      b.querySelector('span').textContent = options[i]
      b.querySelector('small').textContent = count + (count === 1 ? ' vote' : ' votes')
    })
    $('result').textContent = [
      'Your vote can settle the afternoon plan.',
      options[0] + ' leads 3–1. Tap again to undo.',
      'It’s 2–2. Change your vote or keep the decision open.',
    ][vote + 1]
  }

  choices.forEach(
    (button, i) =>
      (button.onclick = () => {
        selected[active] = selected[active] === i ? -1 : i
        render()
        voted(i)
      }),
  )
  render()
  const one = (s) => root.querySelector(s)
  const all = (s) => [...root.querySelectorAll(s)]
  const reduce = matchMedia('(prefers-reduced-motion:reduce)')
  let still = reduce.matches,
    view,
    pointer = null,
    current = 0,
    target = 0,
    previous = 0,
    frame = 0,
    elapsed = 0
  let px = 0,
    py = 0,
    tx = 0,
    ty = 0,
    deckReady = false,
    intro = 0
  let flying = null,
    phase = -1
  const readyAt = 0.93,
    ease = motionTiming().easing
  const min = Math.min,
    max = Math.max,
    mix = (a, b, t) => a + (b - a) * t,
    unit = (x) => max(0, min(1, x))
  const smooth = (x) => ((x = unit(x)), x * x * (3 - 2 * x)),
    ramp = (a, b, t) => smooth((t - a) / (b - a))
  const copy = one('.copy'),
    board = one('.stage'),
    switcher = one('.switcher'),
    plane = $('jet'),
    ink = $('air'),
    draw = $('drawline'),
    pathway = $('airway')
  const heroElems = [copy, one('.switcher'), one('.unfold')]
  const parts = all('.print'),
    hearts = all('.heart'),
    numbers = all('.day'),
    tapes = all('.tape')
  const summary = one('.intro'),
    details = $('details'),
    down = one('.down'),
    badge = $('postmark')

  function fx(el, frames, duration = slow, delay = 0, curve = ease) {
    if (el && !still) return el.animate(frames, { duration, delay, easing: curve, fill: 'backwards' })
  }
  function arrival() {
    if (still || scrollY) return
    // The static page already shows the heading. Only the new controls enter.
    fx(
      one('.switcher'),
      [
        { opacity: 0, transform: 'translateY(15px)' },
        { opacity: 1, transform: 'none' },
      ],
      travel,
      travel + stagger,
    )
  }
  function voted(index) {
    sound('stamp')
    const win = selected[active] === 0
    $('late').classList.toggle('vote-lead', win)
    fx($('late'), [
      { transform: 'translateY(10px)', opacity: 0 },
      { transform: 'translateY(0)', opacity: 1 },
    ])
    fx($('result'), [
      { opacity: 0, transform: 'translateX(10px)' },
      { opacity: 1, transform: 'none' },
    ])
    fx(choices[index], [{ scale: '1' }, { scale: '.965', offset: 0.25 }, { scale: '1' }])
    if (!win || still) return
    const a = choices[index].getBoundingClientRect(),
      b = $('late').getBoundingClientRect()
    const x = a.x + 22,
      y = a.y + 22,
      dx = b.x - x,
      dy = b.y + 9 - y
    const token = document.createElement('div')
    token.className = 'particle'
    token.style.cssText =
      'width:15px;height:15px;border-radius:100%;background:#118776;box-shadow:0 0 0 6px #9ce5d989'
    one('.yf-v4').append(token)
    fx(
      token,
      [
        { transform: 'translate(' + x + 'px,' + y + 'px)' },
        { transform: 'translate(' + (x + 0.5 * dx) + 'px,' + (y + 0.5 * dy - 45) + 'px)' },
        { transform: 'translate(' + (x + dx) + 'px,' + (y + dy) + 'px) scale(.2)' },
      ],
      travel,
      0,
      'ease-in-out',
    ).onfinish = () => token.remove()
    for (let j = 0; j < 19; j++) {
      const flake = document.createElement('b')
      flake.className = 'particle'
      flake.style.background = ['#e39539', '#008378', '#ec7160', '#7b64b0'][j % 4]
      one('.yf-v4').append(flake)
      const ax = b.x + 4,
        ay = b.y + 9,
        c = Math.cos(j * 2.4) * (38 + j * 3),
        d = Math.sin(j * 2.4) * (29 + j * 2)
      fx(
        flake,
        [
          { transform: 'translate(' + ax + 'px,' + ay + 'px) scale(.1)', opacity: 0 },
          { opacity: 1, offset: 0.1 },
          {
            transform:
              'translate(' + (ax + c) + 'px,' + (ay + d - 12) + 'px) rotate(' + j * 36 + 'deg) scale(.5)',
            opacity: 0,
          },
        ],
        travel,
        slow,
      ).onfinish = () => flake.remove()
    }
  }
  function go(id) {
    const y = id === 'journey' ? 0 : $(id).getBoundingClientRect().top + scrollY - view.inset
    window.scrollTo({ top: y, behavior: still ? 'instant' : 'smooth' })
  }
  all('a[href="#sample"],a[href="#estimate"],a[href="#journey"],a[href="#road"]').forEach((link) =>
    link.addEventListener(
      'click',
      (e) => {
        e.preventDefault()
        go(link.hash.slice(1))
        if (e.detail === 0) {
          const focus = link.hash === '#sample' ? days[active] : $(link.hash.slice(1))
          focus.focus({ preventScroll: true })
        }
      },
      { signal },
    ),
  )
  function change(i, d = 1) {
    if (i === active) return
    const last = active
    days.forEach((b) => b.classList.remove('flipped'))
    sound('flip')
    active = i
    try {
      sessionStorage.setItem('yf-sample-day', String(i))
    } catch {}
    render()
    $('late').classList.toggle('vote-lead', selected[i] === 0)
    $('caption').textContent = trip[i][0] + ', Kerala'
    if (current > 0.58) {
      all('.stop,.choice,#dayTitle,#result').forEach((el, j) =>
        fx(
          el,
          [
            { opacity: 0, translate: 12 * d + 'px 0' },
            { opacity: 1, translate: '0 0' },
          ],
          slow,
          staggerStep(j) * stagger,
        ),
      )
    } else {
      fx(
        $('caption'),
        [
          { opacity: 0, transform: 'translateX(' + 10 * d + 'px)' },
          { opacity: 1, transform: 'none' },
        ],
        slow,
      )
    }
    if (!still)
      flying = {
        t0: elapsed,
        last,
        d: i === last ? 0 : d,
        dx: pointer?.dx || 0,
        dy: pointer?.dy || 0,
        duration: current > 0.6 ? slow : travel,
      }
    request()
  }
  function step(d) {
    change((active + d + 4) % 4, d)
  }
  $('next').onclick = () => step(1)
  $('prev').onclick = () => step(-1)
  $('caption').textContent = trip[active][0] + ', Kerala'
  let captured = false
  days.forEach((b, i) => {
    b.onpointerdown = (e) => {
      captured = false
      if (current > 0.1 || e.button !== 0 || !e.isPrimary || i !== active || still) return
      flying = null
      captured = false
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, start: performance.now() }
      b.setPointerCapture(e.pointerId)
    }
    b.onpointermove = (e) => {
      if (!pointer || pointer.id !== e.pointerId) return
      pointer.dx = e.clientX - pointer.x
      pointer.dy = e.clientY - pointer.y
      if (Math.abs(pointer.dx) > 6) captured = true
      request()
    }
    b.onpointerup = (e) => {
      if (!pointer || pointer.id !== e.pointerId) return
      const dx = pointer.dx
      if (
        captured &&
        (Math.abs(dx) > view.size * 0.16 || (Math.abs(dx) > 24 && performance.now() - pointer.start < 200))
      )
        step(dx < 0 ? 1 : -1)
      else if (captured) flying = { t0: elapsed, last: i, d: 0, dx, dy: pointer.dy, duration: slow }
      pointer = null
      request()
    }
    b.onpointercancel = () => {
      pointer = null
      captured = false
      request()
    }
    b.onclick = (e) => {
      if (captured && e.detail) {
        captured = false
        return
      }
      if (i !== active) change(i, i === (active + 3) % 4 ? -1 : 1)
      else if (current < 0.18) step(1)
      else if (current >= readyAt) {
        b.classList.toggle('flipped')
        sound('flip')
        request()
      }
      if (current >= 0.18 && current < readyAt) go('sample')
    }
    b.onkeydown = (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        step(e.key === 'ArrowRight' ? 1 : -1)
        days[active].focus({ preventScroll: true })
      }
    }
  })
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch' || still || target === 1) return
      tx = unit(e.clientX / innerWidth) * 2 - 1
      ty = unit(e.clientY / innerHeight) * 2 - 1
      request()
    },
    { passive: true, signal },
  )
  document.addEventListener(
    'pointerleave',
    () => {
      tx = ty = 0
      request()
    },
    { signal },
  )
  function mapRoute(w, h, cx, cy, s, small, endX, endY, n) {
    const a = cx - s * 0.86,
      b = cy + s * 0.42,
      f = cx + s * 0.57,
      g = cy - s * 0.66
    const head = small
      ? 'M' +
        (a - 30) +
        ' ' +
        (b + 20) +
        ' q-45 -65 7 -105 t20 -36 q-36 -25 -26 31 Q' +
        cx +
        ' ' +
        cy +
        ' ' +
        f +
        ' ' +
        g
      : 'M' +
        (a - (w < 860 ? 3 : 46)) +
        ' ' +
        (b + 24) +
        ' c-64 -24 -44 -82 1 -60 c23 16 12 45 -16 31 C' +
        (a - 87) +
        ' ' +
        (b - 76) +
        ' ' +
        (cx - 0.33 * s) +
        ' ' +
        (cy - 0.66 * s) +
        ' ' +
        (cx + 0.12 * s) +
        ' ' +
        (cy - 0.63 * s) +
        ' Q' +
        (cx + 0.36 * s) +
        ' ' +
        (cy - 0.78 * s) +
        ' ' +
        f +
        ' ' +
        g
    const y = endY[0] + n * 0.04
    const end = small
      ? 'M' +
        endX[0] +
        ' ' +
        endY[0] +
        ' C' +
        w * 0.38 +
        ' ' +
        (endY[0] - 34) +
        ' ' +
        w * 0.63 +
        ' ' +
        (endY[1] + 26) +
        ' ' +
        endX[1] +
        ' ' +
        endY[1] +
        ' C' +
        w * 1.05 +
        ' ' +
        (endY[1] + n) +
        ' ' +
        -0.07 * w +
        ' ' +
        (endY[2] - n) +
        ' ' +
        endX[2] +
        ' ' +
        endY[2] +
        ' Q' +
        0.5 * w +
        ' ' +
        (endY[2] + 20) +
        ' ' +
        endX[3] +
        ' ' +
        endY[3]
      : 'M' +
        (endX[0] - n * 0.72) +
        ' ' +
        (y + 10) +
        ' C' +
        w * 0.21 +
        ' ' +
        (y - 110) +
        ' ' +
        w * 0.28 +
        ' ' +
        (y + 105) +
        ' ' +
        w * 0.47 +
        ' ' +
        (y + 8) +
        ' Q' +
        w * 0.53 +
        ' ' +
        (y - 34) +
        ' ' +
        w * 0.495 +
        ' ' +
        (y - 47) +
        ' C' +
        w * 0.45 +
        ' ' +
        (y - 56) +
        ' ' +
        w * 0.45 +
        ' ' +
        (y + 58) +
        ' ' +
        w * 0.59 +
        ' ' +
        (y + 21) +
        ' S' +
        w * 0.75 +
        ' ' +
        (y - 57) +
        ' ' +
        (endX[3] + n * 0.64) +
        ' ' +
        (y - 7)
    return [head, end]
  }
  function measure() {
    if (signal.aborted) return
    // Read the stage geometry together before writing any positions.
    const w = board.offsetWidth,
      h = board.offsetHeight,
      small = innerWidth <= 780
    const inset = parseFloat(getComputedStyle($('pinboard')).top) || 0
    const edge = copy.offsetTop + copy.offsetHeight
    const s = small ? min(w * 0.534, (h - edge - 120) / 1.34, 300) : min(w * 0.264, h * 0.45)
    const cx = small ? w * 0.5 : w * 0.756,
      cy = small ? edge + (h - edge - 80) * 0.51 : h * 0.475
    const base = $('journey').getBoundingClientRect().top + scrollY - inset
    const scroll = max(1, $('sample').offsetTop)
    const top = small ? h * 0.027 : min(58, h * 0.054)
    const titleEdge = top + summary.offsetHeight
    const panelH = details.offsetHeight
    const space = h - titleEdge - panelH - (small ? 56 : 84)
    const paired = small && space >= 210
    const n = small
      ? paired
        ? min(w * 0.367, (space - 59) / 2.29)
        : max(48, min(w * 0.22, (space - 30) / 1.145))
      : min(235, w * 0.188, (space - 54) / 1.145)
    const gap = paired ? min(44, n * 0.34) : 0
    const mid = titleEdge + space * 0.5
    const endX = days.map((el, i) =>
      paired
        ? w * 0.5 + ((i % 2) - 0.5) * (n * 1.25)
        : w * 0.5 + (i - 1.5) * (small ? w * 0.25 : min(w * 0.238, n * 1.43)),
    )
    const endY = days.map((el, i) =>
      paired
        ? mid + (i < 2 ? -0.5 : 0.5) * (n * 1.145 + gap)
        : mid + (i === 1 || i === 2 ? -1 : 1) * min(n * 0.077, 14),
    )
    switcher.style.left = cx + 'px'
    switcher.style.top = (small ? h - 66 : cy + s * 0.765) + 'px'
    board.style.setProperty('--photo', s + 'px')
    board.style.setProperty('--badge', s * 0.36 + 'px')
    summary.style.top = top + 'px'
    details.style.top = titleEdge + space + 'px'
    const routes = mapRoute(w, h, cx, cy, s, small, endX, endY, n)
    if (view && phase >= 0 && flightPath(view.routes, phase) !== flightPath(routes, phase)) phase = -1
    lastFlight = -1
    view = {
      w,
      h,
      small,
      inset,
      base,
      cx,
      cy,
      size: s,
      n,
      endX,
      endY,
      routes,
      scroll,
      paired,
    }
    onScroll()
    current = target
    request()
  }
  let cached = [],
    lastFlight = -1,
    length = 0
  function flightPath(routes, stage) {
    return stage === 0 ? routes[0] : routes[1]
  }
  function path(stage) {
    if (stage === phase) return
    phase = stage
    lastFlight = -1
    const route = flightPath(view.routes, stage)
    ink.setAttribute('d', route)
    draw.setAttribute('d', route)
    length = ink.getTotalLength()
    cached = []
    for (let i = 0; i <= 180; i++) cached.push(ink.getPointAtLength((length * i) / 180))
    draw.style.strokeDasharray = length
  }
  function flight(p, enter) {
    const { size: s, small } = view
    const progress = phase === 0 ? 0.04 + 0.94 * enter : ramp(0.43, 0.99, p)
    plane.style.opacity = phase === 0 ? enter * (1 - ramp(0.03, 0.28, current)) : unit(6 * progress)
    if (progress === lastFlight) return
    lastFlight = progress
    draw.style.strokeDashoffset = length * (1 - progress)
    const u = unit(progress) * 180,
      j = min(179, Math.floor(u)),
      a = cached[j],
      b = cached[j + 1]
    const x = mix(a.x, b.x, u - j),
      y = mix(a.y, b.y, u - j),
      angle = Math.atan2(b.y - a.y, b.x - a.x) * 57.296
    const turn = phase === 0 ? (small ? 63 : -44) * ramp(0.78, 1, progress) : 0
    const near = Math.sin(progress * Math.PI) * phase
    const theta =
      phase === 1 && small
        ? angle * (1 - ramp(0.83, 0.99, progress)) - 20 * ramp(0.83, 0.99, progress)
        : angle + turn
    plane.setAttribute(
      'transform',
      'translate(' +
        (x + (phase && small ? view.n * 0.72 * ramp(0.83, 1, progress) : 0)) +
        ' ' +
        y +
        ') rotate(' +
        theta +
        ') scale(' +
        (small ? 0.6 : min(1.1, s / 305)) * (1 + near * 0.58) +
        ')',
    )
  }
  const slot = [0, -0.38, 0.015, 0.38],
    tilt = new Map([-4, -17, 4, 14].entries()),
    landingTilt = new Map([-4, 2.5, -3, 4].entries()),
    level = [4, 2, 1, 3]
  function poses(i, p, t) {
    const { size: s, cx, cy, n, endX, endY } = view
    const j = (i - t + 4) % 4
    const f = ramp(0.08 + i * 0.035, 0.81 + i * 0.045, p)
    const factor = j === 0 ? 1 : j === 2 ? 0.85 : 0.91
    const startX = cx + s * slot[j] + px * (j === 0 ? 9 : -8),
      startY = cy + (j === 0 ? 0 : j === 2 ? -0.13 : 0.006) * s + py * (j === 0 ? 7 : -6)
    const swing = still ? 0 : Math.sin(f * Math.PI)
    const land = i === t
    return [
      mix(startX, endX[i], f) + (i - 1.5) * s * 0.08 * swing,
      mix(startY, endY[i], f) + s * (0.14 + Math.abs(i - 1) * 0.11) * swing - (land ? 4 : 0) * f,
      mix(tilt.get(j), land ? 0 : landingTilt.get(i), f) +
        (i - 1.4) * 12 * swing,
      mix(factor, (n / s) * (land ? 1.035 : 0.96), f),
      level[j],
    ]
  }
  function layoutCards(p) {
    const { size: s, cx, cy, small } = view
    const fling = flying ? unit((elapsed - flying.t0) / flying.duration) : 1
    for (let i = 0; i < 4; i++) {
      let [x, y, angle, scale, depth] = poses(i, p, active)
      const front = i === active,
        opacity = ramp(0.72, 0.87, p)
      if (flying) {
        const a = poses(i, p, flying.last),
          t = smooth(fling),
          swing = Math.sin(fling * Math.PI)
        x = mix(a[0], x, t)
        y = mix(a[1], y, t)
        angle = mix(a[2], angle, t)
        scale = mix(a[3], scale, t)
        if (fling < 0.49) depth = a[4]
        if (i === flying.last) {
          const arc = s * 0.77 * swing * flying.d * (1 - p)
          x += flying.dx * (1 - t) - arc
          y += flying.dy * 0.55 * (1 - t) + s * 0.13 * swing * (1 - p)
          angle += (flying.dx / s) * 12 * (1 - t) - swing * 15 * flying.d * (1 - p)
        }
        if (front && flying.d) {
          scale += 0.045 * swing
          y -= 10 * swing
        }
      }
      if (pointer && front) {
        x += pointer.dx
        y += pointer.dy * 0.55
        angle += (pointer.dx / s) * 12
      }
      // The static page already shows the front print. Fan out the others behind it.
      const card = days[i],
        rise = still || i === firstPhoto ? 1 : ramp(0.07 * i, 0.78 + i * 0.07, intro)
      if (rise < 1) {
        x += (1 - rise) * s * (i - 1.5) * 0.64
        y += (1 - rise) * s * 0.94
        angle += (1 - rise) * 34 * (1.5 - i)
        scale *= 0.7 + 0.3 * rise
      }
      const assemble = still ? 0 : ramp(0.035, 0.36, current) * (1 - ramp(0.52, 0.8, current))
      x += ((small ? view.w * 0.5 : view.w * 0.286) - cx) * assemble
      y += ((small ? view.h * 0.33 : view.h * 0.545) - cy) * assemble
      scale *= 1 - assemble * (small ? 0.2 : 0.05)
      card.style.transform =
        'translate3d(' +
        (x - s / 2) +
        'px,' +
        (y - s * 0.5725) +
        'px,0) rotate(' +
        angle +
        'deg) scale(' +
        scale +
        ')'
      card.style.opacity = unit(rise * 3)
      card.style.zIndex = depth + 2
      const k = front && p < 0.5 && !still ? 1 - ramp(0, 0.5, p) : 0
      parts[i].style.transform =
        'rotateX(' +
        -py * k * 6 +
        'deg) rotateY(' +
        (px * k * 7 + (card.classList.contains('flipped') ? 180 : 0)) +
        'deg)'
      numbers[i].style.opacity = opacity
      numbers[i].style.fontSize = small ? '7.2cqw' : '5.5cqw'
      numbers[i].style.display = small && !view.paired ? 'none' : 'block'
      hearts[i].style.opacity = ramp(0.22, 0.36, p) * (1 - ramp(0.53, 0.68, p))
      tapes[i].style.opacity = front ? 1 - opacity : 0
    }
    // The stamp sits between the Nia and Kabir bubbles, on the upper front photo.
    // Its offset comes from the photo centre (cx, cy) in units of s.
    // It lands from 12% larger, so its box clears both bubbles during the intro.
    const stamp = ramp(0.63, 0.96, intro) * (1 - ramp(0.04, 0.31, p))
    badge.style.transform =
      'translate(' +
      (cx - s * 0.13 - px * 10) +
      'px,' +
      (cy - s * 0.28 - py * 10) +
      'px) rotate(13deg) scale(' +
      (1 + (1 - stamp) * 0.12) +
      ')'
    // The stamp lifts before the bubbles fan out (Kabir starts moving at about 0.05),
    // so it never sits under a bubble while it is still visible.
    badge.style.opacity =
      stamp *
      0.82 *
      (1 - ramp(0, 0.05, current)) *
      (flying ? 1 - 0.9 * Math.sin(fling * Math.PI) : 1) *
      (pointer?.dx ? 0 : 1)
  }
  // Use a single scroll timeline. Chat bubbles keep their identities as their
  // backs turn into dated decisions and then fan out to the four trip days.
  const messages = all('.bubble'),
    organise = one('.organise')
  function updateChat(progress) {
    const { w, h, cx, cy, size: s, small, endX, endY } = view
    const a = ramp(0.02, 0.33, progress),
      b = ramp(0.49, 0.73, progress)
    const rest = [
      [-0.55, -0.5],
      [0.65, -0.11],
      [-0.59, 0.41],
      [0.54, 0.55],
    ]
    const phone = [
      [-0.45, -0.57],
      [0.5, -0.3],
      [-0.52, 0.31],
      [0.4, 0.57],
    ]
    const grouped = small ? w * 0.5 : w * 0.72
    const gliding = pointer || flying
    for (let i = 0; i < 4; i++) {
      const el = messages[i],
        pair = (small ? phone : rest)[i]
      const incoming = still ? 1 : ramp(0.32 + i * 0.12, 0.63 + i * 0.12, intro)
      const aa = ramp(0.02 + i * 0.028, 0.3 + i * 0.025, progress),
        bb = ramp(0.48 + i * 0.018, 0.68 + i * 0.015, progress)
      let x = cx + pair[0] * s - px * 8
      if (small) x = max(77, min(w - 77, x))
      else x = min(w - 53, x)
      let y = cy + pair[1] * s + py * 6
      x = mix(mix(x, grouped, aa), endX[i], bb)
      y = mix(mix(y, small ? min(h * 0.546, h - 222) + i * 59 : h * 0.413 + i * 74, aa), endY[i], bb)
      const visible = small && i !== 0 && i !== 3 ? a : 1
      const zoom = small ? mix(0.86, 1, aa) : mix(0.98, 1, aa)
      // Opacity on the 3D container would flatten its children mid-flip.
      el.style.setProperty(
        '--bubble-opacity',
        incoming * (1 - bb) * visible * (gliding && progress < 0.04 ? 0.22 : 1),
      )
      el.style.transform =
        'translate(' +
        x +
        'px,' +
        y +
        'px) translate(-50%,-50%) scale(' +
        zoom * (0.68 + 0.32 * incoming) * (1 - 0.65 * bb) +
        ') rotate(' +
        (i % 2 ? 3 : -3) * (1 - aa) +
        'deg) rotateX(' +
        -180 * ramp(0.12 + i * 0.028, 0.3 + i * 0.025, progress) +
        'deg)'
    }
    organise.style.opacity = ramp(0.18, 0.37, progress) * (1 - b)
    organise.style.transform = 'translate(-50%,' + ((1 - a) * 35 - b * 80) + 'px)'
  }
  function paint() {
    const progress = still ? (current >= 0.35 ? 1 : 0) : current
    const p = ramp(0.49, 1, progress)
    board.classList.toggle('floating', !still && intro === 1 && progress < 0.04)
    updateChat(progress)
    const out = ramp(0.02, 0.25, progress),
      into = ramp(0.38, 0.69, p),
      panel = ramp(0.6, 0.93, p)
    const showDeck = progress > readyAt
    if (deckReady !== showDeck || !heroElems[0].dataset.init) {
      heroElems[0].dataset.init = 'true'
      deckReady = showDeck
      if (!deckReady) days.forEach((b) => b.classList.remove('flipped'))
      board.classList.toggle('ready', showDeck)
      details.inert = !showDeck
      down.inert = !showDeck
    }
    heroElems.forEach((el) => {
      el.style.opacity = 1 - out
      if (el.inert !== (out > 0.86)) el.inert = out > 0.86
    })
    copy.style.translate = '0 ' + -out * view.h * 0.34 + 'px'
    switcher.style.transform = 'translateY(' + out * 55 + 'px)'
    summary.style.opacity = into
    summary.style.translate = '0 ' + (1 - into) * -75 + 'px'
    details.style.opacity = panel
    details.style.transform =
      'translate(-50%,' + (1 - panel) * 105 + 'px) scale(' + mix(0.92, 1, panel) + ')'
    down.style.opacity = ramp(0.87, 1, p)
    path(p < 0.43 ? 0 : 1)
    pathway.style.opacity = p < 0.43 ? 1 - ramp(0.03, 0.28, progress) : ramp(0.43, 0.6, p)
    flight(p, ramp(0.01, 1, intro))
    layoutCards(p)
  }
  function tick(now) {
    frame = 0
    const dt = min(48, max(1, now - (previous || now - 16)))
    previous = now
    if (!still) elapsed += dt
    const smoothScroll = 1 - Math.exp(-dt / 62)
    current = still ? target : mix(current, target, smoothScroll)
    if (Math.abs(current - target) < 0.0005) current = target
    const parallax = 1 - Math.exp(-dt / 125)
    px = mix(px, tx, parallax)
    py = mix(py, ty, parallax)
    if (Math.abs(px - tx) < 0.001) px = tx
    if (Math.abs(py - ty) < 0.001) py = ty
    intro = still ? 1 : min(1, intro + dt / (2 * travel))
    // Restore the chat opacity on the last frame of a swipe, before going idle.
    if (flying && elapsed - flying.t0 >= flying.duration) flying = null
    paint()
    if (!still && (current !== target || px !== tx || py !== ty || flying || intro < 1)) request()
    else previous = 0
  }
  function request() {
    if (!frame && !signal.aborted && !document.hidden) frame = requestAnimationFrame(tick)
  }
  const rail = one('.rail')
  function onScroll() {
    if (!view) return
    const oldTarget = target
    target = unit((scrollY - view.base) / view.scroll)
    if (target > 0.34) pointer = null
    if (target === 1) tx = ty = 0
    rail.style.transform =
      'scaleX(' + unit(scrollY / max(1, document.documentElement.scrollHeight - innerHeight)) + ')'
    if (target !== oldTarget) request()
  }
  function setMotion(flag) {
    still = flag
    flying = null

    const title = still ? 'Play motion' : 'Pause motion'
    $('motion').setAttribute('aria-label', title)
    $('motion').title = title
    $('motion')
      .querySelector('path')
      .setAttribute('d', still ? 'M7 5l11 7-11 7Z' : 'M9 6v12M15 6v12')
    root.dataset.motion = still ? 'off' : 'on'
    if (still) {
      intro = 1
      pointer = null
      px = py = tx = ty = 0
      root.getAnimations({ subtree: true }).forEach((a) => {
        if (
          a.playState !== 'finished' &&
          a.timeline === document.timeline &&
          a.effect.getTiming().iterations !== Infinity
        )
          a.finish()
      })
    }
    request()
  }
  $('motion').onclick = () => setMotion(!still)
  reduce.addEventListener('change', () => setMotion(reduce.matches), { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame)
      frame = previous = 0
      pointer = null
      board.classList.remove('floating')
    } else {
      onScroll()
      request()
    }
  }, { signal })
  setMotion(still)
  window.addEventListener('scroll', onScroll, { passive: true, signal })
  window.addEventListener('resize', measure, { signal })
  const resize = new ResizeObserver(measure)
  resize.observe(details)
  resize.observe(copy)
  resize.observe(board)
  if (scrollY > 0) intro = 1
  measure()
  document.fonts.ready.then(() => {
    if (!signal.aborted) measure()
  })
  arrival()

  return () => {
    events.abort()
    resize.disconnect()
    cancelAnimationFrame(frame)
    root.getAnimations({ subtree: true }).forEach((a) => a.cancel())
    all('.particle').forEach((el) => el.remove())
  }
}
