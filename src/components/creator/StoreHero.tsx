// ============ Creator storefront — hero (cover band + identity card) ============
// Presentational only: every value arrives as a prop, and the props carry
// public shapes alone. The page owns the reads, the featured pick and the
// library; this component owns the cover band, the identity card and the
// track-record tiles. Styling lives with the page CSS owner (`cr-store-*`).
import type { StorefrontFigures, coverLinks } from '../../lib/creatorStorefront'
import { countNoun } from '../../lib/creatorCopy'
import type { ReactNode } from 'react'
import { ArrowDown, Eye, GitFork, Route, Milestone, Share2 } from 'lucide-react'
import type { CachedUser, PublishedItinerary } from '../../data/types'
import { appLinkHref, jumpToSection, shouldHandleAppLink } from '../../lib/appLink'
import { creatorPath } from '../../lib/creatorHandle'
import { canShareText, nativeShareText, openExternal } from '../../lib/native'
import { ExploreCover } from '../explore/ExploreCover'
import { Avatar, Chip } from '../ui'
import { CreatorShare } from './CreatorShare'
import { CrStatTile } from './CrStatTile'
import { SocialIcon } from './SocialIcon'

/** The hero band's real width. The band spans the container; below 1440 it is
 *  the viewport less the container's inline padding. */
export const STORE_COVER_SIZES = '(min-width: 1440px) 1280px, calc(100vw - 32px)'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Publishing since <Mon YYYY>" — the month and year alone. */
export function monthYear(timestamp: number): string {
  const date = new Date(timestamp)
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/** "Updated <D Mon YYYY>" — the day, month and year of the stamp. */
export function dayStamp(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

export function StoreHero({ creator, cover, publishingSince, shareUrl, figures, plannedKm, rank, routeCount, showBrowse, links, loading, heading, follow, followerCount }: {
  /** A public row, or the account's own row when the viewer is the creator.
   *  Only `profile`'s public fields are read. */
  creator: CachedUser
  follow?: ReactNode
  followerCount?: ReactNode
  /** The route whose cover leads the band. Omitted: the token band shows. */
  cover?: PublishedItinerary
  /** Earliest live `publishedAt`, from the read model. Omitted: no chip. */
  publishingSince?: number
  shareUrl: string
  /** A null figure is not a zero: the tile shows "Unavailable". */
  figures: StorefrontFigures
  loading: boolean
  plannedKm?: number
  rank?: ReactNode
  /** The live count behind the "Browse N routes" label. */
  routeCount: number
  showBrowse: boolean
  links: ReturnType<typeof coverLinks>
  /** The name heading, built by the page. The page keeps the raw h1 so the
   *  page-consistency scanner counts it where the route is owned. */
  heading: ReactNode
}) {
  const name = creator.profile.name
  const channels: { key: 'youtube' | 'instagram'; href: string; label: string }[] = []
  if (creator.profile.socialLinks?.youtube) {
    channels.push({ key: 'youtube', href: creator.profile.socialLinks.youtube, label: `${name} on YouTube` })
  }
  if (creator.profile.socialLinks?.instagram) {
    channels.push({ key: 'instagram', href: creator.profile.socialLinks.instagram, label: `${name} on Instagram` })
  }
  const libraryHref = `${appLinkHref(creatorPath(creator))}#creator-library`
  return (
    <section className="cr-store-hero" aria-label={`${name} on YatraFlow`}>
      <div className="container">
        <div className={cover ? 'cr-store-cover' : 'cr-store-cover cr-store-cover--plain'}>
          {cover && <ExploreCover pub={cover} ratio="21:9" sizes={STORE_COVER_SIZES} eager />}
          {links.length > 0 && <nav aria-label="Creator page sections" className="cr-store-tabs">
            {links.map(link => <a key={link.id} className="cr-store-tab" onClick={jumpToSection}
              href={`${appLinkHref(creatorPath(creator))}#${link.id}`}>{link.label}</a>)}
          </nav>}
        </div>
        <div className="cr-store-card" id="creator-overview" tabIndex={-1}>
          <div className={`cr-store-cardgrid${name.length > 24 || figures.liveRoutes === 0 ? ' cr-store-cardgrid--long' : ''}`}>
            <div className="cr-store-ident">
              <div className="cr-store-avatar"><Avatar user={creator} size="lg" /></div>
              <div className="cr-store-id">
                <div className="cr-store-name">
                  {heading}
                  {creator.profile.isCreator && <Chip tone="teal">Creator</Chip>}
                </div>
                <div className="cr-store-address">
                  {creator.profile.creatorHandle && <strong>@{creator.profile.creatorHandle}</strong>}
                  <CreatorShare url={shareUrl} />
                </div>
                {creator.profile.creatorBio && <p className="cr-store-bio">{creator.profile.creatorBio}</p>}
                {(followerCount || publishingSince !== undefined) && <div className="cr-store-chips">
                  {followerCount && <Chip>{followerCount}</Chip>}
                  {publishingSince !== undefined && <Chip>Publishing since {monthYear(publishingSince)}</Chip>}
                </div>}
                <div className="cr-store-actions">
                  {showBrowse && (
                    <a className="btn btn-outline cr-store-browse" href={libraryHref} onClick={jumpToSection}>
                      Browse {countNoun(routeCount, 'route')} <ArrowDown size={15} aria-hidden />
                    </a>
                  )}
                  {follow}
                  {canShareText() &&
                    <button type="button" className="btn btn-outline" onClick={() => {
                      void nativeShareText({ title: name, text: name, url: shareUrl })
                    }}><Share2 size={15} aria-hidden />Share</button>}
                </div>
                {channels.length > 0 && <div className="cr-store-socials">{channels.map(({ key, href, label }) => (
                  <a key={key} className="btn btn-ghost" href={href} target="_blank" rel="noreferrer noopener"
                    aria-label={label}
                    onClick={e => { if (shouldHandleAppLink(e)) { e.preventDefault(); openExternal(href) } }}>
                    <SocialIcon kind={key} size={14} />{key === 'youtube' ? 'YouTube' : 'Instagram'}
                  </a>
                ))}</div>}
                {rank}
              </div>
            </div>
            {figures.liveRoutes !== 0 && <div className="cr-store-track">
              <div className="cr-store-track-heading">
                <p className="cr-store-track-label">Track record</p>
                <span>Live routes · All time</span>
              </div>
              <div className={`cr-tilegrid${plannedKm === undefined ? ' cr-store-tiles--three' : ''}`}>
                <CrStatTile soft icon={<Route size={18} aria-hidden />} value={loading ? 'Loading…' : figures.liveRoutes} label="Published"
                  note={figures.free !== null && figures.paid !== null ? `Free · ${figures.free} · Paid · ${figures.paid}` : undefined} />
                <CrStatTile soft icon={<Eye size={18} aria-hidden />} value={loading ? 'Loading…' : figures.views?.toLocaleString('en-IN') ?? null} label="Route views" />
                <CrStatTile soft icon={<GitFork size={18} aria-hidden />} value={loading ? 'Loading…' : figures.forks?.toLocaleString('en-IN') ?? null} label="Forks" />
                {plannedKm !== undefined && <CrStatTile soft icon={<Milestone size={18} aria-hidden />} value={plannedKm.toLocaleString('en-IN')} label="Planned km" note="Known route distances" />}
              </div>
            </div>}
          </div>
        </div>
      </div>
    </section>
  )
}
