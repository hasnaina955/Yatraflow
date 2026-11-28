// Browser-initiated payments dispatcher. The raw-body webhook stays separate.
import { routeParam } from './_route.js'
import handleCheckout from './_checkout.js'
import handleVerify from './_payments-verify.js'

export default async function handler(req, res) {
  const route = routeParam(req)
  if (route === 'checkout') return handleCheckout(req, res)
  if (route === 'verify') return handleVerify(req, res)
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  return res.status(404).send(JSON.stringify({ error: 'Not found' }))
}
