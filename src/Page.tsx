import { useRef, type ReactNode, type RefObject } from "react"
import { usePageTurn } from "./motion"

// One of the pages that take the place of each other in the same window: it is given a key,
// and the one before goes aside while this one comes, see usePageTurn.
export function Page({
  name,
  came,
  box,
  children,
}: {
  name: string
  // " page-in", " page-back", or nothing for the first one.
  came: string
  box?: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const own = useRef<HTMLDivElement>(null)
  const ref = box ?? own
  usePageTurn(ref)
  return (
    <div className={name + came} ref={ref}>
      {children}
    </div>
  )
}
