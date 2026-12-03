type Props = {
  /** The keys of one shortcut, in the order they are held. */
  keys: readonly string[]
}

/**
 * A keyboard shortcut drawn as key caps. The caps take the colour of the text
 * around them, so the same drawing works on a page and on a filled button.
 */
export function Keys({ keys }: Props) {
  return (
    <kbd className="inline-flex shrink-0 items-center gap-1 align-middle font-sans">
      {keys.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[0.3125rem] border border-current/30 px-1 font-sans text-[0.75rem] leading-none font-medium"
        >
          {key}
        </kbd>
      ))}
    </kbd>
  )
}
