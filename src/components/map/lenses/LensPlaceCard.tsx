// One place card, shared by the Drive, Stay and Gap decks. The deck supplies
// every value. A missing fact shows a dash with an "unknown" label. This file
// reads no store, no map and no provider.
import { ArrowLeftRight, Check, Clock3, CornerUpRight, Footprints, Heart, Hourglass, PieChart, Plus, Star, Undo2, type LucideIcon } from 'lucide-react'
import { CatIcon } from '../../icons'
import { cap } from '../../../lib/labels'
import { placeSubtype } from '../../../lib/mapStyles/placeMarks'
import { SUBTYPE_ICON } from '../MapWorkspaceMarks'
import { compactCount, kindWordOf } from '../placeCardFacts'
import { PlacePhotos } from '../PlacePhotos'
import { cardPhotoRefs } from '../../../lib/providers/google'
import type { PlacePhotoRef } from '../../../lib/providers/hits'

/** One cost strip cell. A null value is unknown, and it is never zero. */
export interface LensCostCell {
  key: string
  /** Sentence case in source. CSS sets the capitals. */
  label: string
  /** The known text. Null hides the cell. */
  value: string | null
}

/** The cells with a known value. An unknown fact hides its cell, so a strip
 *  with no known fact draws no strip. */
export function knownCostCells(cells: readonly LensCostCell[]): LensCostCell[] {
  return cells.filter(cell => cell.value != null && cell.value.trim() !== '')
}

/** The icon of each strip fact. The card shows icon and value on one line; the
 *  label stays for screen readers and the tooltip. A key with no icon shows its label. */
export const CELL_ICON: Readonly<Partial<Record<string, LucideIcon>>> = {
  arrive: Clock3,
  detour: CornerUpRight,
  budget: PieChart,
  walk: Footprints,
  visit: Hourglass,
  back: Undo2,
}

/** "{area} · {kind}" from the hit. Null hides the line. The lead word is
 *  sentence case, so a raw category reads "Nature" and never "nature". */
export function placeSubLine(hit: {
  admin1?: string | null
  category?: string | null
  facts?: { kind?: string | null } | null
}): string | null {
  // The cuisine or kind the data names reads better than the bare category.
  const parts = [hit.admin1, hit.facts?.kind?.trim() || hit.category]
    .map(value => (typeof value === 'string' ? value.trim() : ''))
    .filter(value => value !== '')
  return parts.length === 0 ? null : cap(parts.join(' · '))
}

/** "4.5" and the review count, or null when the hit has no rating. */
export function ratingText(hit: {
  rating?: number | null
  ratingCount?: number | null
}): { rating: string; count: string | null } | null {
  const rating = hit.rating
  if (typeof rating !== 'number' || !Number.isFinite(rating)) return null
  const count = compactCount(hit.ratingCount)
  return { rating: rating.toFixed(1), count }
}

export interface LensPlaceCardProps {
  /** A, B or C when the pick has a letter. Null hides the badge. */
  letter?: string | null
  /** The hit category for the icon tile. */
  category?: string | null
  name: string
  /** The hit. The card reads the rating and the sub line from it. */
  hit?: { admin1?: string | null; category?: string | null; rating?: number | null; ratingCount?: number | null; facts?: { kind?: string | null } | null }
  /** Reason chips. The lens model supplies them. Never build one here. */
  reasons?: readonly string[]
  /** The cost strip cells, in board order. */
  cells: readonly LensCostCell[]
  /** One scope tag, such as "Just past scope". */
  tag?: string | null
  /** A band name, such as "just-past" or "over-budget". */
  band?: string | null
  /** The primary action label. */
  addLabel: string
  addDisabled?: boolean
  addTitle?: string
  onAdd: () => void
  /** Opens the place. Absent means the name is not a control. */
  onOpen?: () => void
  /** True draws the lagoon outline and the action row. Other cards stay compact. */
  selected?: boolean
  /** Called when a click or focus lands on the card. The deck then selects it. */
  onSelect?: () => void
  /** Heart. Rendered only when a real handler exists. */
  onShortlist?: () => void
  shortlisted?: boolean
  /** Swap. Rendered only when a real handler exists. */
  onSwap?: () => void
  /** The open pick of a deck: a photo or kind slot on top, the fit line, the
   *  action row. The other picks stay compact rows beside it. */
  open?: boolean
  /** The attributed photos, when the provider gives them. Without them the open
   *  card keeps its kind tile. */
  photos?: readonly PlacePhotoRef[] | undefined
  /** The one fit sentence under the facts row. Null shows none. */
  fitLine?: string | null
}

/** The index of the selected card. A chosen id wins while it is on the list.
 *  Otherwise the first card is selected, as the boards draw it. */
export function selectedCardIndex(ids: readonly string[], chosen: string | null): number {
  if (ids.length === 0) return -1
  const at = chosen == null ? -1 : ids.indexOf(chosen)
  return at >= 0 ? at : 0
}

/** The card's circle actions. A button draws only when its action is a
 *  function, so no button renders without a handler. */
export function placeCardActions(props: {
  onShortlist?: (() => void) | undefined
  onSwap?: (() => void) | undefined
}): { shortlist: (() => void) | null; swap: (() => void) | null } {
  return {
    shortlist: typeof props.onShortlist === 'function' ? props.onShortlist : null,
    swap: typeof props.onSwap === 'function' ? props.onSwap : null,
  }
}

export function LensPlaceCard(props: LensPlaceCardProps) {
  const {
    letter, category, name, hit, reasons = [], cells, tag, band, addLabel,
    addDisabled = false, addTitle, onAdd, onOpen, selected = false,
    onShortlist, shortlisted = false, onSwap, onSelect, open = false, photos, fitLine = null,
  } = props
  const rating = hit ? ratingText(hit) : null
  const showRating = rating != null && rating.count != null
  const subLine = hit ? placeSubLine(hit) : null
  const shownCells = knownCostCells(cells)
  const detour = shownCells.find(cell => cell.key === 'detour')?.value
  const subtitle = !selected && detour ? [detour, hit?.admin1].filter(Boolean).join(' · ') : subLine
  // The tile takes the category family colour, as the map marks do. The glyph
  // is the place subtype's own, so a market, a kalari show, a garden and a
  // viewpoint never share one camera icon.
  const subtype = placeSubtype({ category: category ?? undefined, name })
  const family = subtype.family
  const TileIcon = SUBTYPE_ICON[subtype.key]
  const openClass = 'mv2-lens-place-open'
  const actions = placeCardActions({ onShortlist, onSwap })

  const headInner = <>
    <span className="mv2-lens-place-tile" data-family={family}>
      {letter != null && <span className="mv2-lens-place-letter" aria-hidden="true">{letter}</span>}
      {TileIcon ? <TileIcon size={20} /> : <CatIcon category={category ?? undefined} size={20} />}
    </span>
    <span className="mv2-lens-place-copy">
      <span className="mv2-lens-place-name">{name}</span>
      {subtitle != null && <span className="mv2-lens-place-sub">{subtitle}</span>}
    </span>
  </>

  // Selection happens on the click, never on press or focus: the action row
  // changes the card's height, and a press-time reflow would swallow the click.
  const hasPhoto = open && cardPhotoRefs({ photos: photos == null ? [] : [...photos] }).length > 0
  return <article
    className={`mv2-lens-place${selected ? ' is-selected' : ''}${open ? ' is-open' : ''}${band != null ? ` is-${band}` : ''}`}
    onClick={onSelect}>
    {open && (hasPhoto
      ? <PlacePhotos hit={{ name, photos: photos == null ? [] : [...photos] }} />
      : <div className="mv2-lens-open-art" data-family={family} aria-hidden="true">
        {TileIcon ? <TileIcon size={30} /> : <CatIcon category={category ?? undefined} size={30} />}
        <span>{kindWordOf(category)}</span>
      </div>)}
    <div className="mv2-lens-place-head">
      {onOpen
        ? <button type="button" className={openClass} onClick={onOpen}>{headInner}</button>
        : <div className={openClass}>{headInner}</div>}
      {showRating && rating != null && <span className="mv2-lens-place-rating">
        <Star size={12} aria-hidden />
        <span>{rating.rating}</span>
        {rating.count != null && <span className="mv2-lens-place-count">· {rating.count}</span>}
      </span>}
      {/* A card that is not selected keeps a small add button, so a pick is one tap from the plan. */}
      {!selected && <button
        type="button"
        className="mv2-lens-quick-add"
        disabled={addDisabled}
        aria-label={`${addLabel} · ${name}`}
        title={addTitle ?? addLabel}
        onClick={event => { event.stopPropagation(); onAdd() }}><Plus size={16} aria-hidden /></button>}
    </div>
    {tag != null && <span className="mv2-lens-tag">{tag}</span>}
    {selected && reasons.length > 0 && <div className="mv2-lens-reasons">
      {reasons.map(reason => <span className="mv2-lens-reason" key={reason}>{reason}</span>)}
    </div>}
    {selected && shownCells.length > 0 && <div className="mv2-lens-strip">
      {shownCells.map(cell => {
        const CellIcon = CELL_ICON[cell.key]
        const label = cell.key === 'budget' ? 'Of detour time' : cell.label
        return <span className="mv2-lens-cell" data-cell={cell.key} data-icon={CellIcon ? 'true' : undefined} key={cell.key} role="group" aria-label={`${cell.label}: ${cell.value}`} title={label}>
        {CellIcon && <CellIcon className="mv2-lens-cell-icon" size={14} aria-hidden />}
        <span className="mv2-lens-cell-label">{label}</span>
        <span className="mv2-lens-cell-value">{cell.key === 'budget' ? `${cell.value} of detour time` : cell.value}</span>
      </span>
      })}
    </div>}
    {open && fitLine != null && fitLine.trim() !== '' && <p className={shownCells.length === 3 ? "mv2-lens-open-fit sr-only" : "mv2-lens-open-fit"}><Check size={14} aria-hidden /><span>{fitLine}</span></p>}
    {selected && <div className="mv2-lens-place-actions">
      <button
        type="button"
        className="mv2-lens-place-add"
        disabled={addDisabled}
        title={addTitle}
        onClick={onAdd}><Plus size={15} aria-hidden />{addLabel}</button>
      {actions.shortlist != null && <button
        type="button"
        className="mv2-lens-round"
        aria-label={shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
        aria-pressed={shortlisted}
        onClick={actions.shortlist}><Heart size={15} aria-hidden /></button>}
      {actions.swap != null && <button
        type="button"
        className="mv2-lens-round"
        aria-label="Swap this stop"
        onClick={actions.swap}><ArrowLeftRight size={15} aria-hidden /></button>}
    </div>}
  </article>
}
