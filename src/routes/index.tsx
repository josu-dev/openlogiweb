import { createFileRoute } from '@tanstack/react-router'

import { OpenLogiStudio } from '#/components/openlogi/OpenLogiStudio'
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, buildPageHead } from '#/lib/seo'

export const Route = createFileRoute('/')({
  head: () =>
    buildPageHead({
      path: '/',
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
    }),
  component: LiveHardwarePage,
})

function LiveHardwarePage() {
  return <OpenLogiStudio mode="live" />
}
