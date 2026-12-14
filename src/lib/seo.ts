export const SITE_URL = 'https://openlogiweb.josu.com.ar'
export const SITE_NAME = 'OpenLogiWeb'
export const SITE_AUTHOR = 'josu-dev'
export const AUTHOR_URL = 'https://github.com/josu-dev'
export const REPO_URL = 'https://github.com/josu-dev/openlogiweb'

export const DEFAULT_TITLE = 'OpenLogiWeb — Zero-Download Logitech HID++ Configurator'
export const DEFAULT_DESCRIPTION =
  'Configure Logitech DPI, LIGHTSYNC RGB lighting, polling rate, onboard profiles, and button mappings directly from your browser via WebHID and HID++ 2.0.'

export const OG_IMAGE_URL = `${SITE_URL}/og-image.jpg`
export const OG_IMAGE_ALT =
  'OpenLogiWeb — Logitech hardware configured in-browser via WebHID and HID++ 2.0'
export const OG_IMAGE_WIDTH = '1200'
export const OG_IMAGE_HEIGHT = '630'

export const THEME_COLOR_LIGHT = '#f6f7fb'
export const THEME_COLOR_DARK = '#0b0d13'

export const SITE_KEYWORDS = [
  'OpenLogiWeb',
  'Logitech WebHID',
  'HID++ 2.0',
  'Logitech configurator',
  'browser mouse configurator',
  'Logitech G HUB alternative',
  'Logi Options alternative',
  'Linux Logitech configurator',
  'LIGHTSYNC RGB',
  'DPI configurator',
  'button remapping',
  'Logi Bolt',
  'Lightspeed receiver',
  'Unifying receiver',
].join(', ')

export function buildCanonicalUrl(path: string): string {
  if (!path || path === '/') {
    return `${SITE_URL}/`
  }
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${SITE_URL}${normalized}`
}

export interface PageSeoInput {
  path: string
  title: string
  description: string
}

export function buildPageHead({ path, title, description }: PageSeoInput) {
  const canonicalUrl = buildCanonicalUrl(path)

  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:url', content: canonicalUrl },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
    ],
    links: [
      {
        rel: 'canonical',
        href: canonicalUrl,
      },
    ],
  }
}

export const SITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: DEFAULT_DESCRIPTION,
      inLanguage: 'en',
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}/#software`,
      name: SITE_NAME,
      alternateName: 'OpenLogiWeb Studio',
      url: `${SITE_URL}/`,
      image: OG_IMAGE_URL,
      screenshot: OG_IMAGE_URL,
      description: DEFAULT_DESCRIPTION,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Windows, macOS, Linux, ChromeOS',
      browserRequirements:
        'Requires a WebHID-capable Chromium browser (Chrome, Edge, Brave, Opera) for live hardware; Virtual Lab works in any modern browser with WebGL.',
      softwareVersion: import.meta.env.VITE_APP_VERSION,
      isAccessibleForFree: true,
      license: 'https://opensource.org/licenses/MIT',
      codeRepository: REPO_URL,
      author: {
        '@type': 'Person',
        name: SITE_AUTHOR,
        url: AUTHOR_URL,
      },
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      featureList: [
        'Direct WebHID and HID++ 2.0 communication over USB, Logi Bolt, Unifying, Lightspeed, Nano receivers, and Bluetooth/BLE',
        'Adjustable DPI stages, independent X/Y DPI, report polling rate, and onboard profiles',
        'Per-zone LIGHTSYNC RGB effects (fixed, breathing, cycling, wave, off)',
        'Hardware button remapping with mouse, keyboard, and media bindings',
        'Interactive 3D hardware studio with official Logitech colorways',
        'Zero-hardware Virtual Lab emulator at /emulate',
        'Live HID++ wire packet diagnostics and Linux udev setup helper',
      ],
    },
  ],
}

export const SITE_JSON_LD_STRING = JSON.stringify(SITE_JSON_LD).replace(/</g, '\\u003c')
