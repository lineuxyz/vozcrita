import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * Moves the keyboard focus to an element when its view comes on screen. The
 * control that led there is often gone by then (a "stop" button, a "delete"
 * button), which would leave the focus on nothing; on a view's heading, a screen
 * reader announces the new page and Tab continues from its top.
 *
 * Give the element `tabIndex={-1}`. Pass `false` for a view the person did not
 * navigate to, such as the one the app opens with.
 */
export function useFocusOnMount<T extends HTMLElement>(isEnabled = true): RefObject<T | null> {
  const target = useRef<T>(null)
  // Decided once: only the arrival counts, whatever the caller says on later renders.
  const [shouldFocus] = useState(isEnabled)

  useEffect(() => {
    if (shouldFocus) target.current?.focus()
  }, [shouldFocus])

  return target
}
