type Props = {
  /** True while the microphone is being heard: the full stop turns red. */
  isLive: boolean
}

/** Vozcrita's mark, the same drawing as the app icon: a voice, then a full stop. */
export function Mark({ isLive }: Props) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className="size-4.5 shrink-0">
      <g fill="currentColor">
        <rect x="4" y="12.5" width="3" height="7" rx="1.5" />
        <rect x="10" y="6" width="3" height="20" rx="1.5" />
        <rect x="16" y="10" width="3" height="12" rx="1.5" />
        <rect x="22" y="13.5" width="3" height="5" rx="1.5" />
      </g>
      <circle
        cx="28"
        cy="24"
        r="2.5"
        className={`transition-[fill] duration-150 ease-out ${isLive ? 'fill-live' : 'fill-current'}`}
      />
    </svg>
  )
}
