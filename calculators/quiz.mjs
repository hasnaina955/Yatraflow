// Calculator hub quiz (A-085): the page script. It drives the markup that
// scripts/build-calculators.mjs writes into the hub. Answers live in this module's
// variables and nowhere else: they are not stored, sent, logged or written to the
// address, and no answer is passed to a calculator. The calculator links are the plain routes.
import { QUIZ_CALCULATORS, QUIZ_QUESTIONS, scoreQuiz } from './quiz-core.js'

const root = document.querySelector('[data-quiz]')

if (root) {
  const byKey = Object.fromEntries(QUIZ_CALCULATORS.map((calc) => [calc.key, calc]))
  const steps = Object.fromEntries([...root.querySelectorAll('[data-step]')].map((el) => [el.dataset.step, el]))
  const intro = root.querySelector('[data-quiz-intro]')
  const radios = [...root.querySelectorAll('input[type="radio"][data-question]')]
  const answers = QUIZ_QUESTIONS.map(() => null)
  const directToggle = root.querySelector('[data-quiz-direct]')
  const directList = root.querySelector('.quiz-direct')
  const live = root.querySelector('[data-quiz-live]')

  // Shows one step, then moves focus to its heading. The step is un-hidden before
  // focus() runs, because focus() does nothing on a hidden element. The intro sits
  // beside question 1 only, so later steps keep the focused quiz presentation.
  function show(name, focus = true) {
    for (const [key, el] of Object.entries(steps)) el.hidden = key !== name
    intro.hidden = name !== '0'
    if (focus) steps[name].querySelector('[data-step-heading]').focus()
  }

  function clearAnswers() {
    answers.fill(null)
    for (const radio of radios) radio.checked = false
    for (const next of root.querySelectorAll('[data-quiz-next]')) next.disabled = true
    directList.hidden = true
    directToggle.setAttribute('aria-expanded', 'false')
    live.textContent = ''
  }

  function setLink(el, calc) {
    el.setAttribute('href', calc.route)
    el.textContent = calc.name
  }

  function showResult() {
    const score = scoreQuiz(answers)
    if (!score) return
    const top = byKey[score.result]
    setLink(steps.result.querySelector('[data-result-link]'), top)
    // The open link keeps its "Open calculator" label. Only its route changes.
    steps.result.querySelector('[data-open-link]').setAttribute('href', top.route)
    setLink(steps.result.querySelector('[data-runner-link]'), byKey[score.runnerUp])
    show('result')
    live.textContent = `Estimate your trip cost with the ${top.name}.`
  }

  directToggle.addEventListener('click', () => {
    const opening = directList.hidden
    directList.hidden = !opening
    directToggle.setAttribute('aria-expanded', String(opening))
  })

  for (const radio of radios) {
    radio.addEventListener('change', () => {
      const i = Number(radio.dataset.question)
      answers[i] = radio.value
      steps[String(i)].querySelector('[data-quiz-next]').disabled = false
    })
  }

  for (const btn of root.querySelectorAll('[data-quiz-next]')) {
    btn.addEventListener('click', () => {
      const i = Number(btn.closest('[data-step]').dataset.step)
      if (i < QUIZ_QUESTIONS.length - 1) show(String(i + 1))
      else showResult()
    })
  }

  for (const btn of root.querySelectorAll('[data-quiz-back]')) {
    btn.addEventListener('click', () => show(String(Number(btn.closest('[data-step]').dataset.step) - 1)))
  }

  root.querySelector('[data-quiz-reset]').addEventListener('click', () => {
    clearAnswers()
    show('0')
  })

  // The section ships hidden, so a page without this script shows only the calculator list.
  root.hidden = false
  clearAnswers()
  show('0', false)

  // Clear on page close too. A back-forward cache restore would otherwise bring the old state back.
  window.addEventListener('pagehide', () => {
    clearAnswers()
    show('0', false)
  })
}
