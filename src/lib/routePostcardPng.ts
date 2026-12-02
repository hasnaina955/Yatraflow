import { artUrl } from './artUrls'
import { pubArtId } from './pubDayArt'
import { postcardRibbon, type PostcardGuide } from './routePostcard'

const SIZE = 1080

async function loadArt(guide: PostcardGuide): Promise<HTMLImageElement | null> {
  const art = pubArtId({ seed: 'route-postcard', planPlaces: [...guide.places, guide.title] })
  if (!art) return null
  const sources = [artUrl(art, 1600), artUrl(art, 960), artUrl(art, 640, 'webp')].filter(Boolean)
  for (const src of new Set(sources)) {
    const img = new Image()
    img.src = src!
    try {
      await img.decode()
      if (img.naturalWidth && img.naturalHeight) return img
    } catch { /* Try the next bundled format. */ }
  }
  return null
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, color: string) {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, 16)
  ctx.fillStyle = color
  ctx.fill()
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  const glyphs = Array.from(text)
  while (glyphs.length && ctx.measureText(glyphs.join('') + '…').width > max) glyphs.pop()
  return glyphs.join('') + '…'
}

function titleFit(ctx: CanvasRenderingContext2D, text: string, width: number, size: number, weight: number, min: number): string {
  const setFont = (px: number) => { ctx.font = `${weight} ${px}px Georgia, serif` }
  setFont(size)
  const measured = ctx.measureText(text).width
  if (measured > width) setFont(Math.max(min, Math.floor(size * width / measured)))
  return fit(ctx, text, width)
}

function drawArt(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null) {
  ctx.save()
  box(ctx, 25, 25, 1030, 724, '#1a5751')
  ctx.clip()
  if (image) {
    const scale = Math.max(1030 / image.naturalWidth, 724 / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    ctx.drawImage(image, 25 + (1030 - width) / 2, 25 + (724 - height) / 2, width, height)
  } else {
    // An abstract travel scene, not a claim about a specific place.
    const sky = ctx.createLinearGradient(0, 25, 0, 749)
    sky.addColorStop(0, '#23766d')
    sky.addColorStop(1, '#efbf84')
    ctx.fillStyle = sky
    ctx.fillRect(25, 25, 1030, 724)
    ctx.fillStyle = '#ffdda0'
    ctx.beginPath()
    ctx.arc(785, 300, 91, 0, Math.PI * 2)
    ctx.fill()
    for (const [y, color] of [[515, '#4e8975'], [585, '#326c64'], [655, '#1c5853']] as const) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(25, y + 40)
      ctx.bezierCurveTo(385, y - 230, 701, y + 75, 1055, y - 70)
      ctx.lineTo(1055, 749)
      ctx.lineTo(25, 749)
      ctx.fill()
    }
  }
  ctx.restore()
  box(ctx, 49, 49, 188, 45, '#fff4de')
  ctx.fillStyle = '#24514a'
  ctx.font = '700 20px system-ui, sans-serif'
  ctx.fillText('YATRAFLOW', 71, 79)
}

/** Produce one PNG. The preview and the saved file use the same bytes. */
export async function makeRoutePostcardPng(guide: PostcardGuide): Promise<Blob> {
  const image = await loadArt(guide)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Image rendering is unavailable')
  ctx.fillStyle = '#fff1d6'
  ctx.fillRect(0, 0, SIZE, SIZE)
  drawArt(ctx, image)

  const splitAt = guide.title.search(/[:,]/u)
  const hasShortLead = splitAt > 0 && splitAt < 20 && guide.title.slice(splitAt + 1).trim() !== ''
  ctx.fillStyle = '#173f3d'
  if (hasShortLead) {
    const lead = guide.title.slice(0, splitAt)
    const label = titleFit(ctx, lead, 360, 105, 700, 38)
    ctx.fillText(label, 61, 864)
    const left = 98 + ctx.measureText(label).width
    ctx.fillStyle = '#d9ba99'
    ctx.fillRect(left - 20, 782, 1, 89)
    ctx.fillStyle = '#9b482e'
    ctx.font = '700 18px system-ui, sans-serif'
    ctx.fillText('ROUTE POSTCARD', left, 805)
    ctx.fillStyle = '#315d56'
    ctx.fillText(titleFit(ctx, guide.title.slice(splitAt + 1).trim(), 1000 - left, 44, 400, 25), left, 852)
  } else {
    ctx.fillText(titleFit(ctx, guide.title, 953, 69, 700, 32), 64, 854)
  }

  box(ctx, 65, 908, 950, 65, '#f8e6c9')
  const ribbon = postcardRibbon(guide.places)
  const slot = 950 / ribbon.length
  ctx.font = '700 27px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const [i, place] of ribbon.entries()) {
    ctx.fillStyle = '#24514a'
    ctx.fillText(fit(ctx, place, slot - 49), 65 + slot * (i + 0.5), 950)
    if (i + 1 < ribbon.length && place !== '…' && ribbon[i + 1] !== '…') {
      ctx.fillStyle = '#ae623e'
      ctx.fillText('→', 65 + slot * (i + 1), 950)
    }
  }
  ctx.textAlign = 'left'
  ctx.fillStyle = '#d9ba99'
  ctx.fillRect(65, 991, 950, 1)
  ctx.fillStyle = '#6c6958'
  ctx.font = '19px system-ui, sans-serif'
  ctx.fillText('Shared route highlights', 65, 1023)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#42665c'
  ctx.font = '700 18px system-ui, sans-serif'
  ctx.fillText('YATRAFLOW.IN', 1015, 1023)
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('PNG export is unavailable')),
    'image/png',
  ))
}
