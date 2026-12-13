import { createFileRoute } from '@tanstack/react-router'

import { OpenLogiStudio } from '#/components/openlogi/OpenLogiStudio'

export const Route = createFileRoute('/')({
  component: LiveHardwarePage,
})

function LiveHardwarePage() {
  return <OpenLogiStudio mode="live" />
}
