import { createFileRoute } from '@tanstack/react-router'

import { OpenLogiStudio } from '#/components/openlogi/OpenLogiStudio'

export const Route = createFileRoute('/emulate')({
  component: EmulateLabPage,
})

function EmulateLabPage() {
  return <OpenLogiStudio mode="emulate" />
}
