// Account actions for the signed-in user. Today: POST deletes the account (J6, #1142).
// The logic lives in _accountDelete.js, so a test can call it without Vercel.
import handleAccountDelete from './_accountDelete.js'

export default function handler(req, res) {
  return handleAccountDelete(req, res)
}
