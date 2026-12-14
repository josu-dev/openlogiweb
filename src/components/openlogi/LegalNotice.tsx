import { Scale } from 'lucide-react'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { cn } from '#/lib/utils'

interface LegalDisclaimerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function LegalDisclaimerDialog({ open, onOpenChange }: LegalDisclaimerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-4 shrink-0 text-primary" />
            Legal Notice &amp; Disclaimer
          </DialogTitle>
          <DialogDescription>
            Independent, community-developed open-source software.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs leading-relaxed text-muted-foreground">
          <div className="space-y-2 rounded-xl border border-border/80 bg-surface-well p-3.5">
            <p>
              <strong className="text-foreground">No Logitech Affiliation:</strong> OpenLogiWeb is{' '}
              <strong className="text-foreground">not</strong> affiliated with, authorized,
              maintained, sponsored, or endorsed by{' '}
              <strong className="text-foreground">Logitech International S.A.</strong> or any of its
              subsidiaries, affiliates, or related companies.
            </p>
            <p>
              <strong className="text-foreground">No OpenLogi Affiliation:</strong> OpenLogiWeb is{' '}
              <strong className="text-foreground">not</strong> affiliated with, endorsed by, or
              associated with <strong className="text-foreground">OpenLogi</strong> (including
              OpenLogi Inc. or any other company, organization, or project operating under that
              name).
            </p>
          </div>

          <p>
            <strong className="text-foreground">Trademarks:</strong> Logitech, Logi, Logitech G,
            LIGHTSYNC, LIGHTSPEED, Logi Bolt, Unifying, MX, G HUB, Logi Options+, and all related
            product names and brands are trademarks or registered trademarks of Logitech Europe S.A.
            and/or its affiliates. All other trademarks belong to their respective owners and are
            referenced solely for compatibility and identification purposes.
          </p>

          <p>
            <strong className="text-foreground">No Warranty:</strong> OpenLogiWeb communicates
            directly with hardware over WebHID and is provided &ldquo;as is&rdquo;, without warranty
            of any kind, under the MIT License. Use at your own risk.
          </p>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" className="rounded-full px-4">
              Close
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface StudioLegalFooterProps {
  onOpenLegal: () => void
  className?: string
}

export function StudioLegalFooter({ onOpenLegal, className }: StudioLegalFooterProps) {
  return (
    <footer className={cn('relative z-20 flex justify-center px-4 text-center', className)}>
      <p className="pointer-events-auto inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-muted-foreground/80">
        <span>Not affiliated with Logitech or OpenLogi</span>
        <span aria-hidden="true" className="opacity-50">
          ·
        </span>
        <button
          type="button"
          onClick={onOpenLegal}
          className="cursor-pointer font-medium text-muted-foreground underline decoration-border underline-offset-3 transition-colors hover:text-foreground hover:decoration-foreground/50 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Legal notice
        </button>
      </p>
    </footer>
  )
}
