import { Loader2 } from 'lucide-react'
import { lazy, Suspense, useSyncExternalStore } from 'react'

import type { CameraPreset, ZoomRequest } from '#/components/openlogi/HardwareViewer3D'
import type { OpenLogiDevice, RgbEffectKind } from '#/lib/hidpp/types'

const LazyHardwareViewer3D = lazy(() =>
  import('./HardwareViewer3D').then((m) => ({ default: m.HardwareViewer3D })),
)

interface DeviceVisualizerProps {
  device: OpenLogiDevice
  theme: 'light' | 'dark'
  colorway: string
  preset: CameraPreset
  presetTrigger: number
  autoRotate: boolean
  zoomRequest?: ZoomRequest
  onUserInteract?: () => void
  previewColor?: string
  previewEffect?: RgbEffectKind
  highlightedCid?: number | null
  onSelectCid?: (cid: number) => void
  canvasHeightClass?: string
}

function formatTransportLabel(transport: OpenLogiDevice['transport']): string {
  switch (transport) {
    case 'receiver-bolt':
      return 'LOGI BOLT'
    case 'receiver-lightspeed':
      return 'LIGHTSPEED'
    case 'receiver-unifying':
      return 'UNIFYING'
    case 'bluetooth':
      return 'BLUETOOTH LE'
    case 'virtual':
      return 'VIRTUAL'
    default:
      return 'USB DIRECT'
  }
}

const emptySubscribe = () => () => {}

export function DeviceStageHeader({
  device,
  className = '',
}: {
  device: OpenLogiDevice
  className?: string
}) {
  const metaSegments = [
    device.unitId
      ? `UID ${device.unitId.toUpperCase()}`
      : `PID 0X${device.productId.toString(16).toUpperCase().padStart(4, '0')}`,
    formatTransportLabel(device.transport),
    device.reportRate ? `${device.reportRate.currentHz} HZ` : null,
  ].filter(Boolean)

  return (
    <div className={`pointer-events-none text-center select-none ${className}`}>
      <div className="font-mono text-[11px] font-medium tracking-[0.14em] text-primary/75 uppercase dark:text-primary/80">
        {metaSegments.join('  ·  ')}
      </div>
      <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-foreground sm:text-[2.15rem]">
        {device.name}
      </h2>
    </div>
  )
}

export function DeviceVisualizer({
  device,
  theme,
  colorway,
  preset,
  presetTrigger,
  autoRotate,
  zoomRequest,
  onUserInteract,
  previewColor,
  previewEffect,
  highlightedCid,
  onSelectCid,
  canvasHeightClass = 'h-[400px] sm:h-[460px] lg:h-[520px] xl:h-dvh',
}: DeviceVisualizerProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  return (
    <div className="relative h-full w-full">
      {isClient ? (
        <Suspense
          fallback={
            <div className={`flex ${canvasHeightClass} items-center justify-center`}>
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          }
        >
          <LazyHardwareViewer3D
            device={device}
            theme={theme}
            colorway={colorway}
            preset={preset}
            presetTrigger={presetTrigger}
            autoRotate={autoRotate}
            zoomRequest={zoomRequest}
            onUserInteract={onUserInteract}
            previewColor={previewColor}
            previewEffect={previewEffect}
            highlightedCid={highlightedCid}
            onSelectCid={onSelectCid}
            canvasHeightClass={canvasHeightClass}
          />
        </Suspense>
      ) : (
        <div
          className={`flex ${canvasHeightClass} items-center justify-center font-mono text-xs text-muted-foreground`}
        >
          Initializing 3D Studio…
        </div>
      )}
    </div>
  )
}
