import { useEffect, useRef } from 'react'

type Props = {
  /** Loudness right now (RMS, 0..1). */
  readLevel: () => number
  /** While false the line lies flat: nothing is being heard. */
  isActive: boolean
}

/** Horizontal distance between two bars. */
const STEP_PX = 4
const BAR_WIDTH_PX = 2
/** Silence still leaves a mark, so the line reads as time passing. */
const QUIET_BAR_PX = 2
const HEAD_WIDTH_PX = 2
const HEAD_GAP_PX = 5
const EDGE_PADDING_PX = 4
const SAMPLE_INTERVAL_MS = 50
const CALM_SAMPLE_INTERVAL_MS = 160
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const DARK_SCHEME = '(prefers-color-scheme: dark)'
/** Speech sits around 0.02–0.2 RMS; the square root spreads that over the height. */
const LEVEL_GAIN = 1.9

function toSwing(level: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, level)) * LEVEL_GAIN)
}

/** Matches the canvas's pixel grid to its size on screen, so the bars stay crisp. */
function fit(canvas: HTMLCanvasElement): { width: number; height: number; scale: number } {
  const scale = window.devicePixelRatio || 1
  const { width, height } = canvas.getBoundingClientRect()
  const pixelWidth = Math.round(width * scale)
  const pixelHeight = Math.round(height * scale)
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  return { width, height, scale }
}

function pill(
  context: CanvasRenderingContext2D,
  centerX: number,
  middle: number,
  width: number,
  height: number
): void {
  context.beginPath()
  context.roundRect(centerX - width / 2, middle - height / 2, width, height, width / 2)
  context.fill()
}

function paint(canvas: HTMLCanvasElement, swings: readonly number[], isActive: boolean): void {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height, scale } = fit(canvas)
  const colors = getComputedStyle(canvas)
  const middle = height / 2
  const reach = height - EDGE_PADDING_PX * 2
  const headX = width - EDGE_PADDING_PX
  const newestX = headX - HEAD_GAP_PX
  const oldestX = newestX - Math.max(0, swings.length - 1) * STEP_PX

  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, width, height)

  // The time still to be filled: a hairline, all of it while nothing is heard.
  context.fillStyle = colors.getPropertyValue('--line')
  const restEnd = isActive ? oldestX - STEP_PX : width
  if (restEnd > 0) context.fillRect(0, middle - 0.5, restEnd, 1)
  if (!isActive) return

  // The voice: one bar per sample, the newest beside the head.
  context.fillStyle = colors.getPropertyValue('--ink')
  swings.forEach((swing, index) => {
    const x = newestX - (swings.length - 1 - index) * STEP_PX
    pill(context, x, middle, BAR_WIDTH_PX, Math.max(QUIET_BAR_PX, swing * reach))
  })

  // The head, in the one colour that means "being heard".
  context.fillStyle = colors.getPropertyValue('--live')
  pill(context, headX, middle, HEAD_WIDTH_PX, reach)
}

/**
 * The voice drawn as bars that run to the left of a red head, the way the app
 * icon draws it. It is the app's proof that it is hearing you; the status text
 * above says the same in words.
 */
export function VoiceLine({ readLevel, isActive }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let swings: readonly number[] = []
    let lastSampleAt = 0
    let frame = 0
    // The preference can change while a recording runs; the line follows it without starting over.
    const calm = window.matchMedia(REDUCED_MOTION)
    const intervalFor = (): number => (calm.matches ? CALM_SAMPLE_INTERVAL_MS : SAMPLE_INTERVAL_MS)
    let interval = intervalFor()
    const followPreference = (): void => {
      interval = intervalFor()
    }
    calm.addEventListener('change', followPreference)

    const draw = (time: number): void => {
      if (time - lastSampleAt >= interval) {
        lastSampleAt = time
        const capacity = Math.ceil(canvas.getBoundingClientRect().width / STEP_PX)
        // A canvas squeezed to nothing has room for no bar at all.
        swings = capacity > 0 ? [...swings, toSwing(readLevel())].slice(-capacity) : []
        paint(canvas, swings, true)
      }
      frame = requestAnimationFrame(draw)
    }

    if (isActive) frame = requestAnimationFrame(draw)
    else paint(canvas, [], false)

    const repaint = (): void => paint(canvas, swings, isActive)
    const resize = new ResizeObserver(repaint)
    resize.observe(canvas)
    // The colours come from the theme; a line at rest is not repainted by anything else.
    const scheme = window.matchMedia(DARK_SCHEME)
    scheme.addEventListener('change', repaint)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      scheme.removeEventListener('change', repaint)
      calm.removeEventListener('change', followPreference)
    }
  }, [readLevel, isActive])

  return <canvas ref={canvasRef} aria-hidden="true" className="h-9 w-full min-w-0 flex-1" />
}
