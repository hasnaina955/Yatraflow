// Keep each headline as a sentence and set its last word in the display face.
export function Headline({ children }: { children: string }) {
  const split = children.lastIndexOf(' ') + 1
  return (
    <>
      {children.slice(0, split)}
      <em>{children.slice(split)}</em>
    </>
  )
}
