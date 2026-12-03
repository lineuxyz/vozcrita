// Renders build/icon.svg into every icon file the app and its installers need:
// build/icon.png, build/icon.icns, build/icon.ico and resources/icon.png.
// Also renders the icons for the menu bar and the system tray, which the app
// reads from resources/ as they are (see src/main/app/tray.ts):
//   resources/trayTemplate.png, trayTemplate@2x.png   macOS, from build/tray.svg
//   resources/tray.ico                                Windows, from build/icon.svg
//   resources/tray.png                                Linux, from build/icon.svg
// Runs on macOS only, because it relies on `sips` and `iconutil`, which ship
// with the system. The generated files are committed, so other platforms never
// need to run this.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'build', 'icon.svg')
const traySource = join(root, 'build', 'tray.svg')

const MASTER_SIZE = 1024
const WINDOW_ICON_SIZE = 512
const ICO_SIZE = 256
/** The macOS menu bar draws its icons at 16 points; sharp screens use twice the pixels. */
const MENU_BAR_POINTS = 16
const SHARP_SCREEN_SCALE = 2
/**
 * The dark tile in icon.svg is this wide on the 1024 canvas. The tray icon is
 * the tile alone: at 16 pixels there is no room for the margin around it.
 */
const TILE_SIZE = 824
const TRAY_PNG_SIZE = 32
/** Windows draws the tray icon at 16 pixels times the screen scale: 100, 125, 150, 200 and 300%. */
const TRAY_ICO_SIZES = [16, 20, 24, 32, 48]
/** The sizes macOS expects inside an .iconset folder: [points, scale]. */
const ICONSET_ENTRIES = [
  [16, 1],
  [16, 2],
  [32, 1],
  [32, 2],
  [128, 1],
  [128, 2],
  [256, 1],
  [256, 2],
  [512, 1],
  [512, 2]
]

/** Renders an SVG, or resizes a PNG, into a square PNG of the given size. */
function renderPng(size, output, input = source) {
  execFileSync(
    'sips',
    ['-s', 'format', 'png', '-z', String(size), String(size), input, '--out', output],
    {
      stdio: 'ignore'
    }
  )
}

/** Cuts the tile out of the middle of the full-size icon. */
function cropTile(masterPng, output) {
  execFileSync('sips', ['-c', String(TILE_SIZE), String(TILE_SIZE), masterPng, '--out', output], {
    stdio: 'ignore'
  })
}

function buildIcns(workDir, output) {
  const iconset = join(workDir, 'icon.iconset')
  mkdirSync(iconset)
  for (const [points, scale] of ICONSET_ENTRIES) {
    const suffix = scale === 1 ? '' : '@2x'
    renderPng(points * scale, join(iconset, `icon_${points}x${points}${suffix}.png`))
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', output])
}

/**
 * The side of a square PNG, read from its header. Refuses anything but 8-bit
 * RGBA, the only kind of PNG Windows accepts inside an .ico file.
 */
function pngSide(png) {
  const WIDTH_OFFSET = 16
  const BIT_DEPTH_OFFSET = 24
  const COLOUR_TYPE_OFFSET = 25
  const EIGHT_BITS = 8
  const RGBA = 6
  if (png[BIT_DEPTH_OFFSET] !== EIGHT_BITS || png[COLOUR_TYPE_OFFSET] !== RGBA) {
    throw new Error('An .ico file can only hold 8-bit RGBA PNG images')
  }
  return png.readUInt32BE(WIDTH_OFFSET)
}

/** An .ico file holding PNG images, which Windows Vista and later read directly. */
function buildIco(pngs, output) {
  const HEADER_BYTES = 6
  const ENTRY_BYTES = 16
  /** A side of 256 pixels does not fit in one byte and is written as 0. */
  const SIDE_WRITTEN_AS_ZERO = 256
  const directory = Buffer.alloc(HEADER_BYTES + ENTRY_BYTES * pngs.length)
  directory.writeUInt16LE(0, 0) // reserved
  directory.writeUInt16LE(1, 2) // type: icon
  directory.writeUInt16LE(pngs.length, 4) // number of images

  pngs.forEach((png, index) => {
    const entry = HEADER_BYTES + ENTRY_BYTES * index
    const side = pngSide(png) % SIDE_WRITTEN_AS_ZERO
    const bytesBefore = pngs.slice(0, index).reduce((total, earlier) => total + earlier.length, 0)
    directory.writeUInt8(side, entry) // width
    directory.writeUInt8(side, entry + 1) // height
    directory.writeUInt8(0, entry + 2) // palette size
    directory.writeUInt8(0, entry + 3) // reserved
    directory.writeUInt16LE(1, entry + 4) // colour planes
    directory.writeUInt16LE(32, entry + 6) // bits per pixel
    directory.writeUInt32LE(png.length, entry + 8) // image size
    directory.writeUInt32LE(directory.length + bytesBefore, entry + 12) // image offset
  })
  writeFileSync(output, Buffer.concat([directory, ...pngs]))
}

/** The monochrome mark for the macOS menu bar, at 1x and 2x side by side. */
function buildMenuBarIcons() {
  const sharpSize = MENU_BAR_POINTS * SHARP_SCREEN_SCALE
  renderPng(MENU_BAR_POINTS, join(root, 'resources', 'trayTemplate.png'), traySource)
  renderPng(
    sharpSize,
    join(root, 'resources', `trayTemplate@${SHARP_SCREEN_SCALE}x.png`),
    traySource
  )
}

/** The colour icon for the Windows and Linux system trays. */
function buildTrayIcons(workDir, masterPng) {
  const tile = join(workDir, 'tile.png')
  cropTile(masterPng, tile)
  renderPng(TRAY_PNG_SIZE, join(root, 'resources', 'tray.png'), tile)

  const pngs = TRAY_ICO_SIZES.map((size) => {
    const png = join(workDir, `tray-${size}.png`)
    renderPng(size, png, tile)
    return readFileSync(png)
  })
  buildIco(pngs, join(root, 'resources', 'tray.ico'))
}

if (process.platform !== 'darwin') {
  process.stderr.write('Icons can only be regenerated on macOS (needs sips and iconutil).\n')
  process.exit(1)
}

const workDir = mkdtempSync(join(tmpdir(), 'vozcrita-icons-'))
try {
  const masterPng = join(root, 'build', 'icon.png')
  renderPng(MASTER_SIZE, masterPng)
  renderPng(WINDOW_ICON_SIZE, join(root, 'resources', 'icon.png'))
  buildIcns(workDir, join(root, 'build', 'icon.icns'))

  const icoPng = join(workDir, 'ico.png')
  renderPng(ICO_SIZE, icoPng)
  buildIco([readFileSync(icoPng)], join(root, 'build', 'icon.ico'))

  buildMenuBarIcons()
  buildTrayIcons(workDir, masterPng)

  process.stdout.write('Icons written to build/ and resources/.\n')
} finally {
  rmSync(workDir, { recursive: true, force: true })
}
