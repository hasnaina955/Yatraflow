// Keep the landing gallery independent of the full artwork catalogue.
import kovalam640 from '../assets/art/dest-kovalam-v2-640.avif'
import kovalam960 from '../assets/art/dest-kovalam-v2-960.avif'
import kovalam1600 from '../assets/art/dest-kovalam-v2-1600.avif'
import ladakh640 from '../assets/art/dest-pangong-tso-v2-640.avif'
import ladakh960 from '../assets/art/dest-pangong-tso-v2-960.avif'
import ladakh1600 from '../assets/art/dest-pangong-tso-v2-1600.avif'
import rajasthan640 from '../assets/art/dest-jaipur-v2-640.avif'
import rajasthan960 from '../assets/art/dest-jaipur-v2-960.avif'
import rajasthan1600 from '../assets/art/dest-jaipur-v2-1600.avif'
import meghalaya640 from '../assets/art/dest-cherrapunji-v2-640.avif'
import meghalaya960 from '../assets/art/dest-cherrapunji-v2-960.avif'
import meghalaya1600 from '../assets/art/dest-cherrapunji-v2-1600.avif'
import kerala640 from '../assets/art/kerala-1-640.avif'
import kerala960 from '../assets/art/kerala-1-960.avif'
import kerala1600 from '../assets/art/kerala-1-1600.avif'
import goa640 from '../assets/art/dest-goa-v2-640.avif'
import goa960 from '../assets/art/dest-goa-v2-960.avif'
import goa1600 from '../assets/art/dest-goa-v2-1600.avif'

function scene(small: string, medium: string, large: string) {
  return { src: medium, srcSet: `${small} 640w, ${medium} 960w, ${large} 1600w` }
}

export const scenery = {
  kovalam: scene(kovalam640, kovalam960, kovalam1600),
  ladakh: scene(ladakh640, ladakh960, ladakh1600),
  rajasthan: scene(rajasthan640, rajasthan960, rajasthan1600),
  meghalaya: scene(meghalaya640, meghalaya960, meghalaya1600),
  kerala: scene(kerala640, kerala960, kerala1600),
  goa: scene(goa640, goa960, goa1600),
}

// The original art is 3:2. With object-fit:cover the width must be at
// least 1.5 times the element height, even on a narrow portrait screen.
// Keep these in step with .yf-backdrop and .panorama.
export const postcardSizes =
  '(max-width: 780px) max(100vw, clamp(510px, calc(150svh - 330px), 1080px)), max(100vw, 825px)'
export const panoramaSizes = 'max(100vw, 540px)'
