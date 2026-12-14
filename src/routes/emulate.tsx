import { createFileRoute } from '@tanstack/react-router'

import { OpenLogiStudio } from '#/components/openlogi/OpenLogiStudio'
import { buildPageHead } from '#/lib/seo'

export const Route = createFileRoute('/emulate')({
  head: () =>
    buildPageHead({
      path: '/emulate',
      title: 'Virtual Lab — OpenLogiWeb Logitech HID++ Emulator',
      description:
        'Try OpenLogiWeb without physical hardware. Explore interactive 3D Logitech mice, keyboards, and headsets, test DPI, LIGHTSYNC RGB effects, button remapping, and HID++ diagnostics.',
    }),
  component: EmulateLabPage,
})

function EmulateLabPage() {
  return <OpenLogiStudio mode="emulate" />
}
