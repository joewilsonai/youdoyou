import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const size = { width: 1200, height: 630 }
export const alt = 'YouDoYou. You do you. We do the paperwork.'
export const contentType = 'image/png'
export default async function Image() {
  const logo = await readFile(join(process.cwd(), 'public/brand/logo-name-tagline-on-dark.svg'))
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        justifyContent: 'center',
        alignItems: 'center',
        background: '#101A33',
      }}
    >
      <img alt={alt} width={993} height={224} src={'data:image/svg+xml;base64,' + logo.toString('base64')} />
    </div>,
    size
  )
}
