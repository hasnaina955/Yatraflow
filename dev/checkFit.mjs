import assert from 'node:assert/strict'

export async function checkFit(section, selector) {
  const clipped = await section.evaluate((root, query) => {
    // The button halo extends beyond the element. Measure the text itself.
    const textOutside = (el, box) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode)
        for (const rect of range.getClientRects()) {
          if (rect.width && (rect.left < box.left - 1 || rect.right > box.right + 1 ||
            rect.top < box.top - 1 || rect.bottom > box.bottom + 1)) return true
        }
      }
      return false
    }
    const bounds = root.getBoundingClientRect()
    return [...root.querySelectorAll(query)].filter(el => {
      const rect = el.getBoundingClientRect()
      if (!rect.width) return false
      return rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
        rect.left < -1 || rect.right > window.innerWidth + 1 || rect.height < 44 ||
        rect.width < 44 || (el.tagName === 'BUTTON' && textOutside(el, rect))
    }).map(el => [el.className, el.innerText, el.offsetWidth, el.offsetHeight, el.getBoundingClientRect().x,
      bounds.left, bounds.right])
  }, selector)
  assert.deepEqual(clipped, [], 'All controls fit and reach the 44 px target')
}
