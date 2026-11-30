// ============ Enter that commits, not Enter that ends an IME word ============
//
// A Hindi, Tamil, Japanese or other IME keyboard sends Enter to finish the
// word that it is composing. That Enter must not submit the field. Without
// this check, a crew name can be added half-typed.
//
// Chrome and Firefox set `isComposing` on that keydown. Safari and some
// Android keyboards send keyCode 229 instead, so the check reads both.

/** The parts of a React keyboard event that this check reads. */
export interface EnterKeyEvent {
  key: string
  keyCode: number
  nativeEvent: { isComposing?: boolean }
}

/** IME keydowns carry keyCode 229 ("Process") in browsers that do not set isComposing. */
export const IME_PROCESS_KEY_CODE = 229

/** True when the user is composing a word with an IME keyboard. */
export function isImeComposing(e: EnterKeyEvent): boolean {
  return e.nativeEvent.isComposing === true || e.keyCode === IME_PROCESS_KEY_CODE
}

/** True for an Enter press that submits or commits the field. */
export function isCommitEnter(e: EnterKeyEvent): boolean {
  return e.key === 'Enter' && !isImeComposing(e)
}
