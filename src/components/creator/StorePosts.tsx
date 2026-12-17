import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Expand, Play } from 'lucide-react'
import { ExploreCover } from '../explore/ExploreCover'
import type { PublishedItinerary } from '../../data/types'
import { appLink } from '../../lib/appLink'
import { guidePath } from '../../lib/guideAddress'
import { POST_KIND_LABEL, postDayLabel, visiblePosts, type CreatorPost, type PostsRead } from '../../lib/creatorPosts'
import { instagramEmbedUrl, postThumbnailUrl } from '../../lib/creatorPostThumb'
import { CrSectionHead } from './CrSectionHead'
import { SocialIcon } from './SocialIcon'

function StorePostCard({ post, pub }: { post: CreatorPost; pub: PublishedItinerary }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  // The canonical embed URL, never the raw post URL, keys the request. A card
  // reused for a different link starts with no frame already loaded.
  const [requestedEmbed, setRequestedEmbed] = useState<string | null>(null)
  const thumbnail = postThumbnailUrl(post, failedUrl)
  const embedUrl = post.kind === 'instagram' ? instagramEmbedUrl(post.url) : null
  const showEmbed = embedUrl !== null && embedUrl === requestedEmbed
  const label = POST_KIND_LABEL[post.kind]
  const day = postDayLabel(post, pub.durationDays)
  const route = appLink(guidePath(pub.id, pub.title, pub.slug))
  if (embedUrl) {
    const reel = embedUrl.includes('/reel/')
    const PreviewIcon = reel ? Play : Expand
    const preview = thumbnail && !showEmbed
    const action = showEmbed ? 'Hide Instagram post' : 'Show Instagram post'
    return <li className="cr-store-post cr-ig" data-kind={post.kind}>
      <div className={preview ? 'cr-ig-body cr-ig-body--preview' : 'cr-ig-body'}>
        <button type="button" className={preview ? 'cr-ig-cover' : 'btn btn-secondary btn-sm cr-store-post-embed-toggle'}
          aria-expanded={showEmbed} aria-label={`${action} for ${pub.title}`}
          onClick={() => setRequestedEmbed(showEmbed ? null : embedUrl)}>
          {preview ? <>
            <img src={thumbnail} width={720} height={960} loading="lazy" decoding="async" alt=""
              onError={() => setFailedUrl(post.url)} />
            <span className="cr-ig-view"><PreviewIcon size={17} aria-hidden /></span>
          </> : action}
        </button>
        <a className="cr-ig-source" href={post.url} target="_blank" rel="noopener noreferrer nofollow">
          <SocialIcon kind="instagram" size={17} gap={0} />
          {reel ? 'Instagram Reel' : 'Instagram post'}
          <ArrowUpRight size={15} aria-hidden />
          <span className="sr-only">Opens in a new tab</span>
        </a>
        {showEmbed && <iframe className="cr-store-post-embed-frame" src={embedUrl}
          title={`Instagram post: ${post.caption ?? pub.title}`} width={480} height={500} loading="lazy"
          referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" />}
        {post.caption && <p className="cr-ig-caption">{post.caption}</p>}
        <a className="cr-ig-route" {...route}>
          {!thumbnail && pub.coverImageUrl && <span className="cr-ig-route-cover"><ExploreCover pub={pub} sizes="64px" /></span>}
          <span className="cr-ig-route-label">Linked route{day ? ` · ${day}` : ''}</span>
          <strong>{pub.title}</strong>
          <span className="cr-ig-route-action">Open this route <ArrowRight size={16} aria-hidden /></span>
        </a>
      </div>
    </li>
  }
  return <li className={`cr-store-post${thumbnail ? ' cr-store-post--image' : ''}`} data-kind={post.kind}>
    {thumbnail && <img className="cr-store-post-image" src={thumbnail} width={308} height={380}
      loading="lazy" decoding="async" alt="" referrerPolicy="no-referrer" onError={() => { setFailedUrl(post.url) }} />}
    <a className="cr-store-post-link" href={post.url} target="_blank" rel="noopener noreferrer nofollow">
      <span className="cr-store-post-platform"><SocialIcon kind={post.kind} size={16} gap={6} />{label}</span>
      <span className="cr-store-post-caption">{post.caption ?? `${label} post`}</span>
      <span className="sr-only">Opens in a new tab</span>
    </a>
    {!thumbnail && <span className="cr-store-post-glyph" aria-hidden="true"><SocialIcon kind={post.kind} size={160} gap={0} /></span>}
    <div className="cr-store-post-routebox">
      <p className="cr-store-post-meta">{pub.title}{day ? ` · ${day}` : ''}</p>
      <a className="cr-store-post-route" {...route}>Open this route</a>
    </div>
  </li>
}

/** F-39 "From the posts": the creator's public post links, each with the live
 *  route it belongs to. A visitor sees the section only when there is something
 *  to show. A failed read shows a visitor nothing; the owner gets a retry. */
export function StorePosts({ creatorName, posts, pubs, isOwner, retry }: {
  creatorName: string
  posts: PostsRead
  pubs: PublishedItinerary[]
  isOwner: boolean
  retry: () => void
}) {
  if (posts.kind === 'failed') {
    return isOwner ? <p className="container cr-store-posts-retry" role="status">
      Post links: Unavailable. <button type="button" className="btn btn-ghost btn-sm" onClick={retry}>Retry post links</button>
    </p> : null
  }
  const rows = posts.kind === 'ready' ? posts.value : posts.previous
  const items = rows ? visiblePosts(rows, pubs) : []
  if (items.length === 0) return null
  return (
    <section className="container cr-store-posts" id="creator-posts" tabIndex={-1} aria-labelledby="cr-store-posts-h">
      <CrSectionHead title="From the posts" id="cr-store-posts-h" note={`Posts ${creatorName} linked to these routes.`} />
      <ul className="cr-store-posts-list">
        {items.map(({ post, pub }) => <StorePostCard key={post.id} post={post} pub={pub} />)}
      </ul>
    </section>
  )
}
