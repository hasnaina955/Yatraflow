// ============ Policy article ============
// One renderer for the policy pages: headings, paragraphs, lists and the one
// table. Inline marks are bold (**text**), links ([text](url)) and email
// addresses, which become mailto links. The words live in src/lib/*Content.ts.
import { Fragment, type ReactNode } from 'react'
import type { PolicyBlock } from '../../lib/privacyContent'

const INLINE = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|[\w.+-]+@[\w.-]+\.\w+)/

/** One line of copy as nodes: plain text, bold lead words, links and emails. */
function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)
    if (link) {
      const external = /^https?:/.test(link[2])
      return (
        <a
          key={index}
          className="text-link"
          href={link[2]}
          target={external ? '_blank' : undefined}
          rel={external ? 'noopener noreferrer' : undefined}
        >
          {link[1]}
        </a>
      )
    }
    return <a key={index} className="text-link" href={`mailto:${part}`}>{part}</a>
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

/** The article body of a policy page. */
export function PolicyArticle({ blocks }: { blocks: readonly PolicyBlock[] }) {
  return <article className="privacy-article">{blocks.map(renderBlock)}</article>
}
