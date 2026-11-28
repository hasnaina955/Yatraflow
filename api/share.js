// Consolidated public share, profile card, and invite-preview dispatcher.
import { routeParam } from './_route.js'
import handleI from './_i.js'
import handleC from './_c.js'
import handleJoin from './_join.js'

export default async function handler(req, res) {
  const route = routeParam(req)
  if (route === 'i') return handleI(req, res)
  if (route === 'c') return handleC(req, res)
  if (route === 'join') return handleJoin(req, res)
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  return res.status(404).end()
}
