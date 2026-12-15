import type { ReactNode } from 'react'
import { appLink } from '../lib/appLink'

interface HeroCopyProps {
  signedIn: boolean
  startPath: `/${string}`
  headline: string
  support: string
  children?: ReactNode
}

/** Keep the first heading and buttons in place as the illustrated page loads. */
export function HeroCopy({ signedIn, startPath, headline, support, children }: HeroCopyProps) {
  const parts = headline.match(/^(.+?) (together) (.+?) (chaotic group chat\.)$/)
  return (
    <div className="copy">
      <div className="smallhead">
        <svg className="sun" viewBox="0 0 32 24" aria-hidden="true">
          <path d="M2 18h28M7 22h18M9 18a7 7 0 0 1 14 0M16 2v5M6 6l3 3m14 0 3-3M2 13l3 1m22 0 3-1" />
        </svg>
        Built for Indian travellers
      </div>
      <h1 id="headline" aria-label={headline}>
        {parts ? (
          <>
            <span>{parts[1]}</span>{' '}
            <span>
              <em>
                {parts[2]}
                <svg viewBox="0 0 250 17" aria-hidden="true">
                  <path d="M2 11Q96 -6 246 8Q253 9 246 11Q147 5 6 17Z" fill="#f6a634" />
                </svg>
              </em>{' '}
              {parts[3]}
            </span>{' '}
            <span>{parts[4]}</span>
          </>
        ) : (
          <span>{headline}</span>
        )}
      </h1>
      <p>{support}</p>
      <div className="actions">
        <a className="btn primary" {...appLink(startPath)}>
          {signedIn ? 'Plan a new trip' : 'Start a trip plan'}{' '}
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 12h17m-7-7 7 7-7 7" />
          </svg>
        </a>
        <a className="btn outline" href="#sample">
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M10 8l6 4-6 4Z" strokeWidth="1.2" fill="currentColor" />
          </svg>
          Try a sample trip
        </a>
      </div>
      {children}
    </div>
  )
}
