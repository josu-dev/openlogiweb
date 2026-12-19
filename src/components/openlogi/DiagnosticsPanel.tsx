import { Copy, Terminal, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '#/components/ui/button'
import { ScrollArea } from '#/components/ui/scroll-area'
import { usePacketLogs } from '#/hooks/use-openlogi'
import { LINUX_UDEV_SNIPPET } from '#/lib/hidpp/constants'
import { openLogiManager } from '#/lib/hidpp/manager'
import { hexBytes } from '#/lib/hidpp/transport'
import type { OpenLogiDevice } from '#/lib/hidpp/types'

interface DiagnosticsPanelProps {
  device: OpenLogiDevice
}

export function DiagnosticsPanel({ device }: DiagnosticsPanelProps) {
  const packets = usePacketLogs()
  const [subView, setSubView] = useState<'packets' | 'features' | 'udev'>('packets')

  const copyFeatureTable = async () => {
    const header = [
      `Device: ${device.name}`,
      `PID: 0x${device.productId.toString(16).padStart(4, '0')}`,
      device.receiverProductId && device.receiverProductId !== device.productId
        ? `Receiver PID: 0x${device.receiverProductId.toString(16).padStart(4, '0')}`
        : null,
      device.unitId ? `UID: ${device.unitId}` : null,
      `Protocol: ${device.protocolVersion}`,
      `Transport: ${device.transport}`,
      `Slot: 0x${device.deviceIndex.toString(16).padStart(2, '0')}`,
    ]
      .filter(Boolean)
      .join(' | ')

    const rows = device.features.map(
      (f) =>
        `#${String(f.index).padStart(2, ' ')}  0x${f.id.toString(16).padStart(4, '0')}  v${f.version}  ${f.name}`,
    )

    try {
      await navigator.clipboard.writeText(`${header}\n\n${rows.join('\n')}`)
      toast.success(`Copied ${device.features.length} features to clipboard`)
    } catch {
      toast.error('Could not copy feature table to clipboard')
    }
  }

  const copyPacketLog = async () => {
    const lines = packets.map(
      (pkt) =>
        `[${new Date(pkt.timestamp).toLocaleTimeString()}] ${pkt.direction.toUpperCase()}  ${pkt.summary}\n${hexBytes(pkt.bytes)}`,
    )
    try {
      await navigator.clipboard.writeText(lines.join('\n\n'))
      toast.success(`Copied ${packets.length} wire packets to clipboard`)
    } catch {
      toast.error('Could not copy wire packets to clipboard')
    }
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-foreground">
          Wire Diagnostics
        </h3>
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
          {device.features.length} Features
        </span>
      </div>

      {/* Compact Sub-View Switch */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-border/70 bg-surface-well p-1">
        {(
          [
            { id: 'packets', label: `Wire (${packets.length})` },
            { id: 'features', label: 'Features' },
            { id: 'udev', label: 'Linux udev' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubView(item.id)}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
              subView === item.id
                ? 'bg-card text-primary shadow-2xs dark:bg-secondary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Live HID++ Wire Packets */}
      {subView === 'packets' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">sw_id = 0x0A</span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={copyPacketLog}
                disabled={packets.length === 0}
                className="text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3" />
                Copy
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => openLogiManager.clearPacketLogs()}
                disabled={packets.length === 0}
                className="text-muted-foreground hover:text-foreground"
              >
                <Trash2 className="size-3" />
                Clear
              </Button>
            </div>
          </div>

          <ScrollArea className="h-[268px] rounded-xl border border-border/80 bg-surface-well p-2.5 font-mono text-xs">
            {packets.length === 0 ? (
              <div className="flex h-[240px] flex-col items-center justify-center px-4 text-center text-muted-foreground">
                <Terminal className="mb-2 size-5 text-primary/60" />
                <p className="text-xs font-medium text-foreground">No frames captured yet</p>
                <p className="mt-1 font-sans text-[11px] text-muted-foreground">
                  Apply DPI, RGB, or button mappings to inspect raw HID++ reports.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {packets.map((pkt) => (
                  <div key={pkt.id} className="rounded-lg border border-border/70 bg-card p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={
                            pkt.direction === 'tx'
                              ? 'shrink-0 rounded bg-primary/12 px-1.5 py-0.5 text-[10px] font-semibold text-primary'
                              : 'shrink-0 rounded bg-success/12 px-1.5 py-0.5 text-[10px] font-semibold text-success'
                          }
                        >
                          {pkt.direction.toUpperCase()}
                        </span>
                        <span className="truncate font-sans text-[11px] font-medium text-foreground">
                          {pkt.summary}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {new Date(pkt.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[10px] break-all text-muted-foreground">
                      {hexBytes(pkt.bytes)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      )}

      {/* Feature Table */}
      {subView === 'features' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">
              {device.protocolVersion} · {device.features.length} entries
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={copyFeatureTable}
              disabled={device.features.length === 0}
              className="text-muted-foreground hover:text-foreground"
            >
              <Copy className="size-3" />
              Copy Table
            </Button>
          </div>

          <ScrollArea className="h-[268px] rounded-xl border border-border/80 bg-surface-well p-2">
            <div className="space-y-1.5">
              {device.features.map((f) => (
                <div
                  key={`${f.index}-${f.id}`}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-card px-2.5 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      0x{f.id.toString(16).padStart(4, '0')}
                    </span>
                    <span className="truncate font-medium text-foreground">{f.name}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    #{f.index} v{f.version}
                  </span>
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}

      {/* Linux udev Permission Helper */}
      {subView === 'udev' && (
        <div className="space-y-3 rounded-xl border border-border/80 bg-surface-well p-3.5">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Windows &amp; macOS work out of the box in Chromium. On Linux, grant access to Logitech{' '}
            <code className="font-mono text-foreground">/dev/hidraw*</code> nodes once:
          </p>
          <pre className="overflow-x-auto rounded-lg border border-border bg-card p-3 font-mono text-[10px] leading-relaxed text-foreground">
            {LINUX_UDEV_SNIPPET}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full rounded-xl bg-card text-xs dark:bg-secondary/70"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(LINUX_UDEV_SNIPPET)
                toast.success('Copied udev rule command to clipboard')
              } catch {
                toast.error('Could not copy command to clipboard')
              }
            }}
          >
            <Copy className="size-3.5" />
            Copy udev Rule Command
          </Button>
        </div>
      )}
    </div>
  )
}
