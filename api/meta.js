// Consolidated sitemap and Android update-feed dispatcher.
import { routeParam } from './_route.js'
import handleSitemap from './_sitemap.js'
import handleAndroidManifest from './_android-manifest.js'

export default async function handler(req, res) {
  const route = routeParam(req)
  if (route === 'sitemap') return handleSitemap(req, res)
  if (route === 'android') return handleAndroidManifest(req, res)
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  return res.status(404).end()
}
