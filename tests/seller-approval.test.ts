import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isConfirmedNotForSale, isNotForSale, parseSellerApproved } from '../src/lib/sellerApproval'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Source-scan tests read LF text only (CRLF is converted first).
const read = (file: string) => readFileSync(resolve(repo, file), 'utf8').replace(/\r\n/g, '\n')

describe('parseSellerApproved', () => {
  it('reads a literal true and a literal false', () => {
    expect(parseSellerApproved(true)).toBe(true)
    expect(parseSellerApproved(false)).toBe(false)
  })

  it('treats null, a missing answer and any other shape as no answer', () => {
    for (const value of [null, undefined, 'false', 'true', 0, 1, {}]) {
      expect(parseSellerApproved(value)).toBeUndefined()
    }
  })
})

describe('isNotForSale', () => {
  it('hides the buy button for a priced, locked guide whose seller is not approved', () => {
    expect(isNotForSale({ priced: true, unlocked: false, sellerApproved: false })).toBe(true)
  })

  it('keeps the buy button when the seller is approved', () => {
    expect(isNotForSale({ priced: true, unlocked: false, sellerApproved: true })).toBe(false)
  })

  it('hides the buy button while the answer is pending or missing, because only an explicit true buys', () => {
    expect(isNotForSale({ priced: true, unlocked: false, sellerApproved: undefined })).toBe(true)
  })

  it('says "not for sale" only for a resolved false, never while the read is pending or failed', () => {
    expect(isConfirmedNotForSale(false)).toBe(true)
    expect(isConfirmedNotForSale(true)).toBe(false)
    expect(isConfirmedNotForSale(undefined)).toBe(false)
  })

  it('never hides a free guide or a guide the viewer has unlocked', () => {
    expect(isNotForSale({ priced: false, unlocked: false, sellerApproved: false })).toBe(false)
    expect(isNotForSale({ priced: true, unlocked: true, sellerApproved: false })).toBe(false)
  })
})

describe('#1103 pins', () => {
  it('keeps the revoke and grant lines on the new seller read', () => {
    const sql = read('supabase/migrations/20261201a_public_trip_seller_flag.sql')
    expect(sql).toMatch(/language plpgsql/)
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/set search_path = public/)
    expect(sql).toContain('revoke execute on function public.get_public_seller_approved(text) from public, anon;')
    expect(sql).toContain('grant execute on function public.get_public_seller_approved(text) to anon, authenticated;')
    expect(sql).not.toMatch(/grant[^;]*approved_sellers/)
  })

  it('wires the page to the helper and keeps the new copy', () => {
    const page = read('src/pages/PublicItinerary.tsx')
    expect(page).toContain('Not for sale right now.')
    expect(page).toContain('isNotForSale({ priced:')
    expect(page).toContain('fetchPublicSellerApproved(sellerPubId)')
    expect(page).toContain('const canBuy = !!pub.premiumPriceInr && mayShowPriceCta && !notForSale')
  })

  it('mirrors the revoke and grant lines in schema.sql', () => {
    const schema = read('supabase/schema.sql')
    expect(schema).toContain('revoke execute on function public.get_public_seller_approved(text) from public, anon;')
    expect(schema).toContain('grant execute on function public.get_public_seller_approved(text) to anon, authenticated;')
  })

  it('treats a failed seller read as no answer, which hides the button without claiming the guide is unsellable', () => {
    const store = read('src/store/store.ts')
    expect(store).toMatch(/get_public_seller_approved[\s\S]{0,120}if \(rpc\.error\) return undefined/)
  })

  it('explains a not-for-sale guide on every card and never calls it free', () => {
    const page = read('src/pages/PublicItinerary.tsx')
    // The buy card, the take-this-trip card and the ride aside.
    expect(page.match(/\{confirmedNotForSale && !gateNotice && <p className="pi-buy-note">Not for sale right now\.<\/p>\}/g)?.length).toBe(3)
    expect(page).toContain('gateNotice || notForSale ? undefined :')
    expect(page).toContain("gateNotice || notForSale ? ''")
    expect(page).toContain("notForSale && me ? (pub.freeDayIndexes.length > 0 ? 'Fork the free preview' : 'Fork the day outline') : <>{me ? 'Fork this trip' : 'Log in to fork'}</>")
  })
})
