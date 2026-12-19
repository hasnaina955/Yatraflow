import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compile, match, pathToRegexp } from 'path-to-regexp'
import { GUIDE_KEYWORD_ADDRESSES } from '../src/lib/guideAddress.js'

type Redirect = { source: string; destination: string; permanent?: boolean }
type Rewrite = { source: string; destination: string; has?: { type: string; key: string; value: string }[] }
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
  redirects: Redirect[]; rewrites: Rewrite[]
  headers: { source: string; headers: { key: string; value: string }[] }[]
}
const options = { strict: true, sensitive: true, delimiter: '/' }
const bot = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

function redirectFor(path: string) {
  for (const rule of config.redirects) {
    const result = match<Record<string, string>>(rule.source, options)(path)
    if (result) return { rule, target: compile(rule.destination)(result.params) }
  }
  return null
}

const SOCIAL_BOT_PATTERN = '.*(facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|WhatsApp|Twitterbot|LinkedInBot|Slackbot|Slack-ImgProxy|Discordbot|TelegramBot|SkypeUriPreview|Applebot|Pinterestbot|Pinterest/0\\.|redditbot|Embedly).*'
const CRAWLER_BOT_PATTERN = '.*(facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|WhatsApp|Twitterbot|LinkedInBot|Slackbot|Slack-ImgProxy|Discordbot|TelegramBot|SkypeUriPreview|Applebot|Pinterestbot|Pinterest/0\\.|redditbot|Embedly|Googlebot|bingbot|Google-InspectionTool|DuckDuckBot|Baiduspider|YandexBot|Slurp|GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|ClaudeBot|Claude-SearchBot|Claude-User|DuckAssistBot|Amazonbot|MistralAI-User).*'
const USER_AGENT_MATCHERS = new Map<string, RegExp>([
  [SOCIAL_BOT_PATTERN, /(facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|WhatsApp|Twitterbot|LinkedInBot|Slackbot|Slack-ImgProxy|Discordbot|TelegramBot|SkypeUriPreview|Applebot|Pinterestbot|Pinterest\/0\.|redditbot|Embedly)/],
  [CRAWLER_BOT_PATTERN, /(facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|WhatsApp|Twitterbot|LinkedInBot|Slackbot|Slack-ImgProxy|Discordbot|TelegramBot|SkypeUriPreview|Applebot|Pinterestbot|Pinterest\/0\.|redditbot|Embedly|Googlebot|bingbot|Google-InspectionTool|DuckDuckBot|Baiduspider|YandexBot|Slurp|GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|ClaudeBot|Claude-SearchBot|Claude-User|DuckAssistBot|Amazonbot|MistralAI-User)/],
])

function rewriteFor(path: string, userAgent: string) {
  return config.rewrites.find(rule => pathToRegexp(rule.source, [], options).test(path)
    && (!rule.has || rule.has.every(condition => condition.type === 'header'
      && condition.key === 'user-agent'
      && (USER_AGENT_MATCHERS.get(condition.value)?.test(userAgent) ?? false))))
}

describe('public canonical routes', () => {
  function variesByAgent(path: string) {
    return config.headers.some(group => pathToRegexp(group.source, [], options).test(path)
      && group.headers.some(h => h.key.toLowerCase() === 'vary' && h.value.split(/,\s*/).includes('User-Agent')))
  }

  it.each([
    '/trip/ladakh-itinerary-7-days',
    '/trip/golden-triangle-itinerary-6-days',
    '/creators/hasnain',
    '/pub/pub_aed09cb9e3c5',
    '/creator/550e8400-e29b-41d4-a716-446655440000',
  ])('marks the browser response as a variant when a bot gets different HTML at %s', path => {
    expect(rewriteFor(path, 'Mozilla/5.0')?.destination).toBe('/app.html')
    expect(rewriteFor(path, bot)?.destination).toMatch(/^\/api\/share\?/)
    expect(variesByAgent(path)).toBe(true)
  })

  it('keeps this cache rule off static pages, assets and workspaces', () => {
    for (const path of ['/', '/creators', '/faq', '/app.html', '/assets/app.js', '/mytrips/abc/map', '/sitemap.xml']) {
      expect(variesByAgent(path), path).toBe(false)
    }
  })

  it.each([
    ...Object.values(GUIDE_KEYWORD_ADDRESSES).map(address => `/trip/${address}`),
    '/trip/a-stored-guide-pub_creator123',
    '/creators/hasnain',
    '/creators/yatraflow',
  ])('normalizes the slash variant of %s before the crawler rewrite', path => {
    const redirected = redirectFor(`${path}/`)
    expect(redirected?.rule.permanent).toBe(true)
    expect(redirected?.target).toBe(path)
    expect(redirectFor(path)).toBeNull()
    expect(rewriteFor(redirected!.target, bot)?.destination).toMatch(/^\/api\/share\?/)
    expect(rewriteFor(redirected!.target, 'Mozilla/5.0')?.destination).toBe('/app.html')
  })

  it('keeps private workspaces, collection pages and nested paths outside the new redirects', () => {
    for (const path of [
      '/mytrips/550e8400-e29b-41d4-a716-446655440000/',
      '/mytrips/550e8400-e29b-41d4-a716-446655440000/map/',
      '/trip/goa-itinerary-4-days/extra/', '/creators/hasnain/extra/',
      '/trip-cost-calculators/', '/goa-trip-cost-calculator/',
      '/ladakh-trip-cost-calculator/', '/ladakh-bike-rent/', '/api/share/',
    ]) expect(redirectFor(path), path).toBeNull()
  })

  it('sends the slash form of a static page to its canonical address (#1281)', () => {
    for (const path of ['/creators', '/about']) {
      expect(redirectFor(`${path}/`)?.target, `${path}/`).toBe(path)
      expect(redirectFor(path), path).toBeNull()
    }
  })

  it('keeps the established calculator and keyword redirects', () => {
    expect(redirectFor('/ladakh-trip-cost-calculator')?.target).toBe('/ladakh-trip-cost-calculator/')
    expect(redirectFor('/trip/spiti-valley-circuit-shimla-in-manali-out-pub_usoazm90lrp')?.target)
      .toBe('/trip/spiti-valley-itinerary-7-days')
    expect(redirectFor('/trip/550e8400-e29b-41d4-a716-446655440000')?.target)
      .toBe('/mytrips/550e8400-e29b-41d4-a716-446655440000')
  })
})
