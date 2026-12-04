// ============ Privacy policy page ============
// The public privacy policy at /privacy. It reads no store data, so it renders for
// signed-out visitors too. App.tsx answers it before the signed-in switch, beside the
// DMCA page. The words live in src/lib/privacyContent.ts.
// This file lays out the blocks and turns inline marks into bold text and links.
import { Fragment, type ReactNode } from 'react'
import { PageHeader } from '../components/page/PageHeader'
import { PRIVACY_HEADING, PRIVACY_POLICY, PRIVACY_UPDATED, type PolicyBlock } from '../lib/privacyContent'

const EMAIL = 'privacy@yatraflow.in'
// The capture group keeps each match at an odd index after split().
const INLINE = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|privacy@yatraflow\.in)/

/** One line of copy as nodes: plain text, bold lead words, links and the mail link. */
function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)
    if (link) {
      return (
        <a key={index} className="text-link" href={link[2]} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      )
    }
    return <a key={index} className="text-link" href={`mailto:${EMAIL}`}>{EMAIL}</a>
  })
}

/** One block of the policy as its element. */
function renderBlock(block: PolicyBlock, index: number): ReactNode {
  switch (block.kind) {
    case 'h2':
      return <h2 key={index}>{renderInline(block.text)}</h2>
    case 'h3':
      return <h3 key={index}>{renderInline(block.text)}</h3>
    case 'p':
      return (
        <p key={index}>
          {block.lines.map((line, row) => (
            <Fragment key={row}>
              {row > 0 && <br />}
              {renderInline(line)}
            </Fragment>
          ))}
        </p>
      )
    case 'ul':
      return (
        <ul key={index}>
          {block.items.map((item, row) => <li key={row}>{renderInline(item)}</li>)}
        </ul>
      )
    case 'table':
      return (
        <div key={index} className="privacy-table-wrap" role="region" aria-label="Services that receive data" tabIndex={0}>
          <table className="privacy-table">
            <thead>
              <tr>
                {block.head.map((cell, col) => <th key={col} scope="col">{renderInline(cell)}</th>)}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, col) => <td key={col}>{renderInline(cell)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

/** The privacy policy page. It takes no props, so the prerender can render it as is. */
export function PrivacyPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: PRIVACY_HEADING }} lede={PRIVACY_UPDATED} />
      <article className="privacy-article">
        {PRIVACY_POLICY.map(renderBlock)}
      </article>
    </div>
  )
}
