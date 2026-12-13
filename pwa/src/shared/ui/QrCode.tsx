import { useMemo } from 'react'
import { encode } from 'uqr'

/** The quiet zone a scanner needs around the code: four modules, as the QR standard asks. */
const QUIET_ZONE = 4

/**
 * A QR code of `text`, for a phone's camera: the code app's setup link at a first sign-in. Drawn as one SVG path
 * (no inline HTML, so the page's Content-Security-Policy needs nothing new), always black on white whatever the
 * theme, because scanners need the contrast. `label` says what it holds to a screen reader.
 */
export function QrCode({ text, label, size = 224 }: { text: string; label: string; size?: number }) {
  const { side, path } = useMemo(() => {
    // Medium error correction: a smudge or a glare on the screen still scans.
    const qr = encode(text, { ecc: 'M', border: QUIET_ZONE })
    const modules: string[] = []
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) modules.push(`M${x} ${y}h1v1h-1z`)
      }),
    )
    return { side: qr.size, path: modules.join('') }
  }, [text])

  return (
    <svg className="k-qr" role="img" aria-label={label} viewBox={`0 0 ${side} ${side}`} width={size} height={size} shapeRendering="crispEdges">
      <rect width={side} height={side} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
