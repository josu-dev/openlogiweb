import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  AudioLines,
  Battery,
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FlaskConical,
  Headphones,
  Info,
  Keyboard,
  Monitor,
  Moon,
  MoreHorizontal,
  MoreVertical,
  Mouse,
  PlugZap,
  Plus,
  RefreshCw,
  Scale,
  Sun,
  Terminal,
  Trash2,
  Usb,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'

import { ButtonsPanel } from '#/components/openlogi/ButtonsPanel'
import { DeviceStageHeader, DeviceVisualizer } from '#/components/openlogi/DeviceVisualizer'
import { DiagnosticsPanel } from '#/components/openlogi/DiagnosticsPanel'
import { DpiPanel } from '#/components/openlogi/DpiPanel'
import type { CameraPreset, ZoomRequest } from '#/components/openlogi/HardwareViewer3D'
import { LegalDisclaimerDialog, StudioLegalFooter } from '#/components/openlogi/LegalNotice'
import { RgbPanel } from '#/components/openlogi/RgbPanel'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { Progress } from '#/components/ui/progress'
import { Separator } from '#/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import {
  type StudioMode,
  useConnectWebHid,
  useOpenLogiDevices,
  useReconnectAuthorizedWebHid,
  useReconnectDevice,
  useRemoveDevice,
  useRestoreDemoDevices,
} from '#/hooks/use-openlogi'
import { LINUX_UDEV_SNIPPET } from '#/lib/hidpp/constants'
import { openLogiManager } from '#/lib/hidpp/manager'
import { type HidppOpenError, isWebHidSupported } from '#/lib/hidpp/transport'
import type { OpenLogiDevice, RgbEffectKind } from '#/lib/hidpp/types'
import {
  PROCEDURAL_MX_COLORWAYS,
  resolveModelForDevice,
  resolveOfficialPageUrl,
} from '#/lib/models/catalog'

interface OpenLogiStudioProps {
  mode: StudioMode
}

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'Auto', icon: Monitor },
] as const

const emptySubscribe = () => () => {}

let hasConsentedWebHidUnavailable = false

async function copyLinuxUdevSnippet() {
  try {
    await navigator.clipboard.writeText(LINUX_UDEV_SNIPPET)
    toast.success('Copied udev rule command to clipboard')
  } catch {
    toast.error('Could not copy command to clipboard')
  }
}

function getBatteryColor(level: number): string {
  const clamped = Math.max(0, Math.min(100, level))
  const t = clamped / 100
  // Smoothly interpolate in OKLCH from red (0%, 25°) -> amber (50%, 87.5°) -> green (100%, 150°)
  const hue = 25 + t * 125
  const lightness = 0.58 + Math.sin(t * Math.PI) * 0.1
  const chroma = 0.175 + (1 - t) * 0.045
  return `oklch(${lightness.toFixed(3)} ${chroma.toFixed(3)} ${hue.toFixed(1)})`
}

function BatteryStatusIcon({
  level,
  charging,
  className,
}: {
  level: number
  charging: boolean
  className?: string
}) {
  const color = getBatteryColor(level)
  const Icon = charging
    ? BatteryCharging
    : level >= 75
      ? BatteryFull
      : level >= 40
        ? BatteryMedium
        : level >= 15
          ? BatteryLow
          : level > 0
            ? BatteryWarning
            : Battery
  return <Icon className={className} style={{ color }} />
}

type GearCategory = 'mouse' | 'keyboard' | 'headset' | 'camera'

const GEAR_CATEGORIES: ReadonlyArray<{ id: GearCategory; label: string }> = [
  { id: 'mouse', label: 'Mice' },
  { id: 'keyboard', label: 'Keyboards' },
  { id: 'headset', label: 'Headsets' },
  { id: 'camera', label: 'Cameras' },
]

function getGearCategory(kind: OpenLogiDevice['kind']): GearCategory {
  if (kind === 'keyboard') return 'keyboard'
  if (kind === 'headset') return 'headset'
  if (kind === 'camera') return 'camera'
  return 'mouse'
}

function DeviceKindIcon({ kind, className }: { kind: OpenLogiDevice['kind']; className?: string }) {
  if (kind === 'keyboard') return <Keyboard className={className} />
  if (kind === 'headset') return <Headphones className={className} />
  if (kind === 'camera') return <Camera className={className} />
  return <Mouse className={className} />
}

function getDefaultTabForDevice(device: OpenLogiDevice | null): string {
  if (!device) return 'dpi'
  if (device.dpi) return 'dpi'
  if (device.rgb) return 'rgb'
  if (device.buttons.length > 0) return 'buttons'
  return 'dpi'
}

export function OpenLogiStudio({ mode }: OpenLogiStudioProps) {
  const { data: devices = [] } = useOpenLogiDevices(mode)
  const [udevDialogOpen, setUdevDialogOpen] = useState(false)
  const [openError, setOpenError] = useState<HidppOpenError | null>(null)
  const connectWebHid = useConnectWebHid({
    onOpenError: (err) => {
      setOpenError(err)
      setUdevDialogOpen(true)
    },
  })
  const reconnectDevice = useReconnectDevice({
    onOpenError: (err) => {
      setOpenError(err)
      setUdevDialogOpen(true)
    },
  })
  const removeDevice = useRemoveDevice()
  const restoreDemoDevices = useRestoreDemoDevices()
  const { mutate: reconnectWebHidMutate } = useReconnectAuthorizedWebHid()
  const { theme, resolvedTheme, setTheme } = useTheme()

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )
  const webHidAvailable = useSyncExternalStore(
    emptySubscribe,
    () => isWebHidSupported(),
    () => true,
  )
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [narrowGearExpanded, setNarrowGearExpanded] = useState(false)
  const [protocolDialogOpen, setProtocolDialogOpen] = useState(false)
  const [legalDialogOpen, setLegalDialogOpen] = useState(false)
  const [webHidNoticeAccepted, setWebHidNoticeAccepted] = useState(
    () => hasConsentedWebHidUnavailable,
  )
  const [webHidNoticeReady, setWebHidNoticeReady] = useState(false)
  const [rgbPreviewOverride, setRgbPreviewOverride] = useState<{
    deviceId: string
    preview: { colorHex: string; effect: RgbEffectKind }
  } | null>(null)
  const [selectedCidByDevice, setSelectedCidByDevice] = useState<Record<string, number | null>>({})
  const [tabSelection, setTabSelection] = useState<{ deviceId: string | null; tab: string }>({
    deviceId: null,
    tab: 'dpi',
  })

  // 3D Stage Dock state (Finish, Perspective, Zoom & Auto-rotate)
  const [preset, setPreset] = useState<CameraPreset>('hero')
  const [presetTrigger, setPresetTrigger] = useState(0)
  const [autoRotate, setAutoRotate] = useState(true)
  const [zoomRequest, setZoomRequest] = useState<ZoomRequest>({ dir: 1, id: 0 })
  const [manualColorwayByDevice, setManualColorwayByDevice] = useState<Record<string, string>>({})

  useEffect(() => {
    if (mode === 'live' && webHidAvailable) {
      reconnectWebHidMutate()
    }
  }, [mode, webHidAvailable, reconnectWebHidMutate])

  useEffect(() => {
    if (mode !== 'live' || webHidAvailable || webHidNoticeAccepted) return
    const frame = window.requestAnimationFrame(() => {
      setWebHidNoticeReady(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [mode, webHidAvailable, webHidNoticeAccepted])

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)')
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setNarrowGearExpanded(false)
      }
    }
    mq.addEventListener('change', handleChange)
    return () => mq.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (!narrowGearExpanded) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setNarrowGearExpanded(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [narrowGearExpanded])

  useEffect(() => {
    if (!narrowGearExpanded) return

    const html = document.documentElement
    const body = document.body
    const scrollbarWidth = window.innerWidth - html.clientWidth
    const prevHtmlOverflow = html.style.overflow
    const prevBodyOverflow = body.style.overflow
    const prevBodyPaddingRight = body.style.paddingRight
    const prevHtmlOverscroll = html.style.overscrollBehavior

    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`
    }

    return () => {
      html.style.overflow = prevHtmlOverflow
      body.style.overflow = prevBodyOverflow
      body.style.paddingRight = prevBodyPaddingRight
      html.style.overscrollBehavior = prevHtmlOverscroll
    }
  }, [narrowGearExpanded])

  const webHidNoticeOpen =
    mounted && mode === 'live' && !webHidAvailable && !webHidNoticeAccepted && webHidNoticeReady

  const handleAcceptWebHidNotice = () => {
    hasConsentedWebHidUnavailable = true
    setWebHidNoticeAccepted(true)
  }

  const effectiveTheme: 'light' | 'dark' = mounted && resolvedTheme === 'light' ? 'light' : 'dark'
  const activeThemeOption =
    THEME_OPTIONS.find((opt) => opt.id === (mounted ? (theme ?? 'system') : 'system')) ??
    THEME_OPTIONS[2]
  const ActiveThemeIcon = activeThemeOption.icon

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0] ?? null
  const currentDeviceId = selectedDevice?.id ?? null
  const gearLabel = mode === 'live' ? 'Live Gear' : 'Virtual Gear'
  const activeGearCategory = selectedDevice ? getGearCategory(selectedDevice.kind) : null

  const gearCategoryCounts = useMemo(() => {
    const counts: Record<GearCategory, number> = {
      mouse: 0,
      keyboard: 0,
      headset: 0,
      camera: 0,
    }
    for (const dev of devices) {
      counts[getGearCategory(dev.kind)] += 1
    }
    return GEAR_CATEGORIES.filter((cat) => counts[cat.id] > 0).map((cat) => ({
      ...cat,
      count: counts[cat.id],
    }))
  }, [devices])

  const handleSelectDevice = (id: string) => {
    setSelectedDeviceId(id)
    if (!window.matchMedia('(min-width: 1280px)').matches) {
      setNarrowGearExpanded(false)
    }
  }

  const defaultRgbZone =
    selectedDevice?.rgb?.zones.find((z) => z.effect !== 'disabled') ?? selectedDevice?.rgb?.zones[0]

  const rgbPreview =
    selectedDevice && rgbPreviewOverride?.deviceId === selectedDevice.id
      ? rgbPreviewOverride.preview
      : defaultRgbZone
        ? {
            colorHex: defaultRgbZone.colorHex,
            effect: defaultRgbZone.effect,
          }
        : null

  const highlightedCid = selectedDevice
    ? selectedDevice.id in selectedCidByDevice
      ? selectedCidByDevice[selectedDevice.id]
      : (selectedDevice.buttons[0]?.cid ?? null)
    : null

  const effectiveActiveTab =
    selectedDevice && tabSelection.deviceId === selectedDevice.id
      ? tabSelection.tab
      : tabSelection.tab === 'diagnostics'
        ? 'diagnostics'
        : getDefaultTabForDevice(selectedDevice)

  const handleTabChange = (tab: string) => {
    setTabSelection({ deviceId: currentDeviceId, tab })
  }

  const handleRgbPreviewChange = useCallback(
    (preview: { colorHex: string; effect: RgbEffectKind }) => {
      if (!currentDeviceId) return
      setRgbPreviewOverride({ deviceId: currentDeviceId, preview })
    },
    [currentDeviceId],
  )

  const handleSelectCid = useCallback(
    (cid: number | null) => {
      if (!currentDeviceId) return
      setSelectedCidByDevice((prev) => ({
        ...prev,
        [currentDeviceId]: cid,
      }))
    },
    [currentDeviceId],
  )

  const availableColorways = useMemo(() => {
    if (!selectedDevice) return []
    const spec = resolveModelForDevice(selectedDevice)
    return spec
      ? spec.colorways.map((c) => ({
          id: c.id,
          label: c.label,
          swatch: c.swatch,
          accentSwatch: c.accentSwatch,
        }))
      : PROCEDURAL_MX_COLORWAYS.map((c) => ({
          id: c.id,
          label: c.label,
          swatch: c.swatch,
          accentSwatch: c.accentSwatch,
        }))
  }, [selectedDevice])

  const activeColorway = useMemo(() => {
    if (!selectedDevice || availableColorways.length === 0) return 'black'
    const manual = manualColorwayByDevice[selectedDevice.id]
    if (manual && availableColorways.some((c) => c.id === manual)) {
      return manual
    }
    return availableColorways[0].id
  }, [selectedDevice, availableColorways, manualColorwayByDevice])

  const handleConnect = () => {
    connectWebHid.mutate(undefined, {
      onSuccess: (result) => {
        if (result.status === 'connected' && result.devices[0]) {
          setSelectedDeviceId(result.devices[0].id)
          setUdevDialogOpen(false)
          setOpenError(null)
        }
      },
    })
  }

  const handleUdevDialogOpenChange = (open: boolean) => {
    setUdevDialogOpen(open)
    if (!open) setOpenError(null)
  }

  const handleRetryConnectFromDialog = () => {
    setUdevDialogOpen(false)
    setOpenError(null)
    handleConnect()
  }

  const handleReconnectDevice = (dev: OpenLogiDevice) => {
    reconnectDevice.mutate(dev, {
      onSuccess: (result) => {
        if (selectedDeviceId === dev.id || currentDeviceId === dev.id) {
          setSelectedDeviceId(result.device.id)
        }
        setRgbPreviewOverride((prev) => (prev?.deviceId === dev.id ? null : prev))
      },
    })
  }

  const handleRemoveDevice = (dev: OpenLogiDevice) => {
    removeDevice.mutate(dev, {
      onSuccess: (remaining) => {
        if (selectedDeviceId === dev.id) {
          setSelectedDeviceId(remaining[0]?.id ?? null)
        }
        setRgbPreviewOverride((prev) => (prev?.deviceId === dev.id ? null : prev))
      },
    })
  }

  const reconnectingDeviceId = reconnectDevice.isPending
    ? (reconnectDevice.variables?.id ?? null)
    : null
  const removingDeviceId = removeDevice.isPending ? (removeDevice.variables?.id ?? null) : null

  const handleSelectColorway = (id: string) => {
    if (!selectedDevice) return
    setManualColorwayByDevice((prev) => ({
      ...prev,
      [selectedDevice.id]: id,
    }))
  }

  const handleSelectPreset = (next: CameraPreset) => {
    setPreset(next)
    setAutoRotate(false)
    setPresetTrigger((n) => n + 1)
  }

  const handleZoom = (dir: 1 | -1) => {
    setZoomRequest((prev) => ({ dir, id: prev.id + 1 }))
  }

  return (
    <div
      className={`relative flex min-h-dvh flex-col ${
        selectedDevice ? 'xl:h-dvh xl:overflow-hidden' : ''
      }`}
    >
      {/* Full-Viewport 3D Stage on Desktop (xl+); Full-Bleed Hero Stage on Smaller Viewports */}
      {selectedDevice && (
        <div className="order-3 w-full xl:fixed xl:inset-0 xl:z-0 xl:order-none xl:h-dvh xl:w-screen">
          <DeviceVisualizer
            device={selectedDevice}
            theme={effectiveTheme}
            colorway={activeColorway}
            preset={preset}
            presetTrigger={presetTrigger}
            autoRotate={autoRotate}
            zoomRequest={zoomRequest}
            previewColor={rgbPreview?.colorHex}
            previewEffect={rgbPreview?.effect}
            highlightedCid={highlightedCid}
            onSelectCid={(cid) => {
              handleSelectCid(cid)
              setTabSelection({ deviceId: currentDeviceId, tab: 'buttons' })
            }}
          />
        </div>
      )}

      {/* Minimal Studio Top Navigation */}
      <header className="sticky top-0 z-30 order-1 w-full xl:pointer-events-none xl:static xl:z-20 xl:order-1 xl:shrink-0">
        <div className="mx-auto grid max-w-[1600px] grid-cols-[auto_1fr] items-center gap-2 px-4 py-4 min-[840px]:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-7">
          {/* Left: Brand Identity */}
          <div className="flex w-fit shrink-0 items-center gap-2 sm:gap-3 xl:pointer-events-auto">
            <Link to="/" className="group flex items-center gap-2 sm:gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-[1.03]">
                <AudioLines className="size-4.5" />
              </div>
              <span className="font-[family-name:var(--font-display)] text-[15px] font-bold tracking-tight whitespace-nowrap text-foreground">
                OpenLogiWeb
              </span>
            </Link>
            <AlphaVersionBadge />
          </div>

          {/* Center: Mode Switcher Pill (moves into right overflow menu when narrow) */}
          <div className="hidden justify-center min-[840px]:flex">
            <nav
              aria-label="Studio Mode"
              className="studio-pill inline-flex items-center gap-0.5 rounded-full p-1 xl:pointer-events-auto"
            >
              <Link
                to="/"
                className={`rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                  mode === 'live'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Live Hardware
              </Link>
              <Link
                to="/emulate"
                className={`rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                  mode === 'emulate'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Virtual Lab
              </Link>
            </nav>
          </div>

          {/* Right: Device Status Pill + Primary CTA + Overflow Menu */}
          <div className="flex w-fit items-center justify-end gap-2 justify-self-end xl:pointer-events-auto">
            {selectedDevice && <DeviceStatusPill device={selectedDevice} />}

            {mode === 'live' && (
              <Button
                type="button"
                onClick={handleConnect}
                disabled={connectWebHid.isPending || !webHidAvailable}
                className="h-9 rounded-full bg-foreground px-3 text-xs font-medium whitespace-nowrap text-background shadow-xs hover:bg-foreground/90 sm:px-4 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
              >
                <Usb className="size-3.5" />
                <span className="hidden sm:inline">
                  {connectWebHid.isPending ? 'Connecting…' : 'Connect Device'}
                </span>
                <span className="sm:hidden">
                  {connectWebHid.isPending ? 'Connecting…' : 'Connect'}
                </span>
              </Button>
            )}

            {/* Overflow Menu (...) */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Studio options"
                  className="studio-pill inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem asChild className="min-[840px]:hidden">
                  <Link to="/" aria-current={mode === 'live' ? 'page' : undefined}>
                    <Usb className="size-3.5 text-primary" />
                    <span className="flex-1">Live Hardware</span>
                    {mode === 'live' && <Check className="size-3.5 text-primary" />}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-[840px]:hidden">
                  <Link to="/emulate" aria-current={mode === 'emulate' ? 'page' : undefined}>
                    <FlaskConical className="size-3.5 text-primary" />
                    <span className="flex-1">Virtual Lab</span>
                    {mode === 'emulate' && <Check className="size-3.5 text-primary" />}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="min-[840px]:hidden" />

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ActiveThemeIcon className="size-3.5 text-primary" />
                    <span className="flex-1">Theme</span>
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {activeThemeOption.label}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent sideOffset={6} className="w-36">
                    <DropdownMenuRadioGroup
                      value={activeThemeOption.id}
                      onValueChange={(value) => setTheme(value)}
                    >
                      {THEME_OPTIONS.map((opt) => {
                        const Icon = opt.icon
                        return (
                          <DropdownMenuRadioItem key={opt.id} value={opt.id}>
                            <Icon className="size-3.5 text-muted-foreground" />
                            {opt.label}
                          </DropdownMenuRadioItem>
                        )
                      })}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuItem onSelect={() => setProtocolDialogOpen(true)}>
                  <Info className="size-3.5 text-primary" />
                  HID++ 2.0 Protocol Info
                </DropdownMenuItem>

                <DropdownMenuItem
                  onSelect={() => {
                    setOpenError(null)
                    setUdevDialogOpen(true)
                  }}
                >
                  <Terminal className="size-3.5 text-primary" />
                  Linux udev Setup
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                <DropdownMenuItem onSelect={() => setLegalDialogOpen(true)}>
                  <Scale className="size-3.5 text-primary" />
                  Legal &amp; Disclaimer
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* WebHID Unavailable Consent Dialog */}
      <Dialog open={webHidNoticeOpen}>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className="border-warning/50 bg-card bg-linear-to-b from-warning/[0.13] via-warning/[0.04] to-card shadow-xl ring-1 shadow-warning/15 ring-warning/25 duration-300 ease-out sm:max-w-lg dark:border-warning/45 dark:from-warning/[0.17] dark:via-warning/[0.05] dark:to-card dark:shadow-black/70 dark:ring-warning/20"
        >
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2.5 text-base leading-snug text-foreground">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-warning/40 bg-warning/15 text-warning">
                <AlertTriangle className="size-4" />
              </span>
              <span>WebHID Unavailable in This Browser</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-sm text-muted-foreground">
            <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
              Direct hardware access isn&apos;t supported in your current browser environment.
            </DialogDescription>
            <div className="rounded-xl border border-warning/35 bg-warning/12 px-3.5 py-2.5 leading-relaxed text-foreground">
              Live Hardware mode requires a Chromium-based browser (
              <strong className="font-semibold">Chrome, Edge, Brave, Arc</strong>) over{' '}
              <strong className="font-semibold">HTTPS</strong>.
            </div>
            <p className="leading-relaxed">
              You can still try the <strong className="text-foreground">Virtual Lab</strong> to test
              the studio.
            </p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              asChild
              className="rounded-full border-border/80 bg-card/80 px-4 hover:bg-muted"
            >
              <Link to="/emulate">
                <FlaskConical className="size-3.5 text-primary" />
                Open Virtual Lab
              </Link>
            </Button>
            <Button
              type="button"
              onClick={handleAcceptWebHidNotice}
              className="rounded-full bg-warning px-4 font-semibold text-warning-foreground shadow-xs hover:bg-warning/90"
            >
              I Understand
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Protocol Info Dialog */}
      <Dialog open={protocolDialogOpen} onOpenChange={setProtocolDialogOpen}>
        <DialogContent className="border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Usb className="size-4 text-primary" />
              Direct Browser-to-Device HID++ 2.0
            </DialogTitle>
            <DialogDescription>
              No desktop agent required for hardware-stored settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>
              OpenLogiWeb connects directly to Logitech vendor HID collections (
              <code className="font-mono text-primary">0xFF00</code> &amp;{' '}
              <code className="font-mono text-primary">0xFF43</code>) via Chromium&apos;s{' '}
              <strong className="text-foreground">WebHID API</strong>.
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-xs">
              <li>
                <strong className="text-foreground">Automatic Deduplication:</strong> Reads each
                device&apos;s 4-byte <code className="font-mono">0x0003</code>{' '}
                <code className="font-mono">unitId</code> so Linux receiver and child nodes never
                appear twice.
              </li>
              <li>
                <strong className="text-foreground">DPI (0x2201 / 0x2202):</strong> Updates sensor
                sensitivity, X/Y split, and lift-off distance directly.
              </li>
              <li>
                <strong className="text-foreground">RGB (0x8070 / 0x8071):</strong> Supports both
                live RAM preview and persistent EEPROM saves.
              </li>
              <li>
                <strong className="text-foreground">Buttons (0x1C00 / 0x1B04):</strong> Flashes
                persistent hardware remaps directly into device memory.
              </li>
            </ul>
          </div>
        </DialogContent>
      </Dialog>

      {/* Linux udev / Device Open Error Dialog */}
      <Dialog open={udevDialogOpen} onOpenChange={handleUdevDialogOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-border bg-card sm:max-w-2xl">
          <DialogHeader className="min-w-0">
            <DialogTitle className="flex items-center gap-2">
              {openError ? (
                <AlertTriangle className="size-4 shrink-0 text-warning" />
              ) : (
                <Terminal className="size-4 shrink-0 text-primary" />
              )}
              <span className="min-w-0 break-words">
                {openError
                  ? `Couldn't Open ${openError.deviceName}`
                  : 'Linux USB / HID Permissions'}
              </span>
            </DialogTitle>
            <DialogDescription className="break-words">
              {openError
                ? `WebHID could not open the selected device (${openError.causeMessage}).`
                : 'Windows and macOS work out of the box in Chromium. Linux requires a one-time udev rule for Logitech hidraw access.'}
            </DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-3 text-xs text-muted-foreground">
            <p className="leading-relaxed">
              On <strong className="text-foreground">Linux</strong>, run this once to grant Chromium{' '}
              <code className="font-mono text-foreground">uaccess</code> permission on Logitech{' '}
              <code className="font-mono text-foreground">/dev/hidraw*</code> nodes (VID{' '}
              <code className="font-mono text-foreground">0x046d</code>), then replug your receiver
              or reconnect the device:
            </p>

            <div className="min-w-0 space-y-2 rounded-xl border border-border/80 bg-surface-well p-3">
              <pre className="w-full max-w-full overflow-x-auto rounded-lg border border-border bg-card p-3 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-foreground">
                {LINUX_UDEV_SNIPPET}
              </pre>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full rounded-xl bg-card text-xs dark:bg-secondary/70"
                onClick={copyLinuxUdevSnippet}
              >
                <Copy className="size-3.5" />
                Copy udev Rule Command
              </Button>
            </div>

            {openError && (
              <p className="leading-relaxed">
                On <strong className="text-foreground">Windows / macOS</strong>, make sure another
                app (such as Logitech G HUB or Logi Options+) isn&apos;t holding an exclusive lock
                on the device.
              </p>
            )}
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" className="rounded-full px-4">
                Close
              </Button>
            </DialogClose>
            {mode === 'live' && webHidAvailable && (
              <Button
                type="button"
                onClick={handleRetryConnectFromDialog}
                disabled={connectWebHid.isPending}
                className="rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
              >
                <Usb className="size-3.5" />
                {openError ? 'Try Connecting Again' : 'Connect Device'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Legal Notice & Disclaimer Dialog */}
      <LegalDisclaimerDialog open={legalDialogOpen} onOpenChange={setLegalDialogOpen} />

      {/* Centered Floating Eyebrow Telemetry & Hero Device Title */}
      {selectedDevice && (
        <DeviceStageHeader
          device={selectedDevice}
          className="order-2 px-4 pt-2 pb-1 xl:fixed xl:top-[74px] xl:left-1/2 xl:z-10 xl:order-none xl:w-full xl:max-w-[460px] xl:-translate-x-1/2 xl:px-2 xl:py-0 2xl:max-w-[580px]"
        />
      )}

      {/* Floating Side Panels Overlay (Desktop) / Collapsible Side Drawer + Stacked Configurator (Smaller Viewports) */}
      <main
        className={
          devices.length === 0
            ? 'relative z-10 order-2 mx-auto flex w-full max-w-[1520px] flex-1 flex-col justify-start px-4 py-3 sm:px-7'
            : 'relative order-5 mx-auto flex w-full max-w-[1600px] flex-1 flex-col justify-start px-4 pt-2 pb-8 sm:px-7 xl:pointer-events-none xl:z-10 xl:order-2 xl:min-h-0 xl:pt-3 xl:pb-2'
        }
      >
        {devices.length === 0 ? (
          mode === 'emulate' ? (
            <div className="studio-card mx-auto my-12 max-w-lg rounded-2xl p-9 text-center">
              <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
                <FlaskConical className="size-7" />
              </div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-foreground">
                No Virtual Devices Active
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                You removed every simulated device from the Virtual Lab. Restore the default catalog
                to continue testing.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <Button
                  type="button"
                  onClick={() => restoreDemoDevices.mutate()}
                  disabled={restoreDemoDevices.isPending}
                  className="rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                >
                  <RefreshCw className="size-4" />
                  Restore Virtual Devices
                </Button>
              </div>
            </div>
          ) : (
            <div className="studio-card mx-auto my-12 max-w-lg rounded-2xl p-9 text-center">
              <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
                <PlugZap className="size-7" />
              </div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-foreground">
                Connect Your Logitech Hardware
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                Click <strong className="font-semibold text-foreground">Connect Device</strong> to
                pair a USB mouse or keyboard, Logi Bolt, Unifying, or LIGHTSPEED receiver directly
                via WebHID. Wake wireless gear before pairing.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <Button
                  onClick={handleConnect}
                  disabled={!webHidAvailable || connectWebHid.isPending}
                  className="rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                >
                  <Usb className="size-4" />
                  {connectWebHid.isPending ? 'Connecting…' : 'Connect Device'}
                </Button>
                <Button variant="outline" asChild className="rounded-full px-5">
                  <Link to="/emulate">
                    <FlaskConical className="size-4 text-primary" />
                    Try Virtual Lab
                  </Link>
                </Button>
              </div>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => {
                    setOpenError(null)
                    setUdevDialogOpen(true)
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                >
                  <Terminal className="size-3.5 text-primary" />
                  On Linux? View udev permission setup
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="mx-auto w-full max-w-2xl xl:mx-0 xl:flex xl:h-full xl:max-w-none xl:items-start xl:justify-between">
            {/* Collapsed Left-Edge Handle (narrow viewports only; desktop always shows the full card) */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Expand ${gearLabel} (${devices.length})`}
                  aria-controls="studio-gear-panel"
                  aria-expanded={false}
                  onClick={() => setNarrowGearExpanded(true)}
                  className={`studio-card group fixed top-[156px] left-0 z-30 flex cursor-pointer flex-col items-center gap-2.5 rounded-l-none rounded-r-2xl border-l-0! pt-4 pr-3 pb-3 pl-2.5 text-muted-foreground transition-[transform,opacity,visibility,padding,color] duration-300 ease-out hover:pr-3.5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring xl:hidden ${
                    narrowGearExpanded
                      ? 'pointer-events-none invisible -translate-x-full opacity-0'
                      : 'pointer-events-auto visible translate-x-0 opacity-100'
                  }`}
                >
                  <span className="flex size-6 items-center justify-center">
                    <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </span>
                  <span className="flex flex-col items-center gap-3">
                    {gearCategoryCounts.map((cat) => {
                      const isActiveCategory = cat.id === activeGearCategory
                      return (
                        <span
                          key={cat.id}
                          className={`relative flex size-8 items-center justify-center rounded-lg border transition-colors ${
                            isActiveCategory
                              ? 'border-primary/30 bg-primary/12 text-primary'
                              : 'border-border/80 bg-surface-well/80 text-muted-foreground group-hover:text-foreground'
                          }`}
                        >
                          <DeviceKindIcon kind={cat.id} className="size-4" />
                          <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-none font-bold text-primary-foreground shadow-xs ring-2 ring-card">
                            {cat.count}
                          </span>
                        </span>
                      )
                    })}
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>
                {gearLabel} ({devices.length}) · Expand
              </TooltipContent>
            </Tooltip>

            {/* Narrow-Viewport Backdrop Scrim when Gear Drawer is Expanded */}
            <div
              aria-hidden="true"
              onClick={() => setNarrowGearExpanded(false)}
              className={`fixed inset-0 z-[38] touch-none bg-background/45 backdrop-blur-[2px] transition-opacity duration-300 xl:hidden ${
                narrowGearExpanded
                  ? 'pointer-events-auto opacity-100'
                  : 'pointer-events-none opacity-0'
              }`}
            />

            {/* LEFT: Always-Visible Floating Card (Desktop) / Same-Level Slide-Out Edge Drawer (Narrow Viewports) */}
            <aside
              id="studio-gear-panel"
              aria-label={gearLabel}
              className={`fixed top-[156px] left-0 z-40 w-[min(292px,calc(100vw-1rem))] overscroll-contain transition-[transform,opacity,visibility] duration-300 ease-out xl:pointer-events-auto xl:visible xl:static xl:top-auto xl:left-auto xl:z-auto xl:w-[276px] xl:shrink-0 xl:translate-x-0 xl:opacity-100 xl:transition-none ${
                narrowGearExpanded
                  ? 'pointer-events-auto visible translate-x-0 opacity-100'
                  : 'pointer-events-none invisible -translate-x-full opacity-0'
              }`}
            >
              <div className="studio-card flex max-h-[calc(100dvh-172px)] flex-col rounded-2xl p-4 max-xl:rounded-l-none max-xl:border-l-0! xl:max-h-[calc(100dvh-188px)]">
                <div className="mb-3 flex shrink-0 items-center justify-between gap-2 px-0.5">
                  <span className="truncate text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    {gearLabel} ({devices.length})
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {mode === 'live' ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Connect new device"
                            onClick={handleConnect}
                            disabled={!webHidAvailable || connectWebHid.isPending}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <Plus className="size-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="right">Connect new device</TooltipContent>
                      </Tooltip>
                    ) : (
                      devices.length < openLogiManager.getDemoCatalogCount() && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Restore virtual devices"
                              onClick={() => restoreDemoDevices.mutate()}
                              disabled={restoreDemoDevices.isPending}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <Plus className="size-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="right">Restore virtual devices</TooltipContent>
                        </Tooltip>
                      )
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Collapse ${gearLabel}`}
                          aria-controls="studio-gear-panel"
                          aria-expanded
                          onClick={() => setNarrowGearExpanded(false)}
                          className="text-muted-foreground hover:text-foreground xl:hidden"
                        >
                          <ChevronLeft className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="right">Collapse {gearLabel}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                {/* Height-capped list: extra devices scroll instead of growing the card */}
                <div className="studio-scrollbar -mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
                  <DeviceGearList
                    devices={devices}
                    selectedDeviceId={selectedDevice?.id ?? null}
                    reconnectingDeviceId={reconnectingDeviceId}
                    removingDeviceId={removingDeviceId}
                    onSelect={handleSelectDevice}
                    onReconnect={handleReconnectDevice}
                    onRemove={handleRemoveDevice}
                  />
                </div>
              </div>
            </aside>

            {/* RIGHT: Unified Floating Configurator Card */}
            <section className="w-full xl:pointer-events-auto xl:ml-auto xl:w-[372px] xl:shrink-0">
              {selectedDevice && (
                <div className="studio-card studio-scrollbar rounded-2xl p-4 sm:p-5 xl:max-h-[calc(100dvh-188px)] xl:overflow-y-auto">
                  <Tabs
                    value={effectiveActiveTab}
                    onValueChange={handleTabChange}
                    className="gap-4"
                  >
                    <TabsList className="grid h-10 w-full grid-cols-4 rounded-xl border border-border/70 bg-surface-well p-1">
                      <TabsTrigger
                        value="dpi"
                        className="rounded-lg text-xs font-medium text-muted-foreground shadow-none transition-all data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-2xs dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-secondary dark:data-[state=active]:text-primary"
                      >
                        DPI
                      </TabsTrigger>
                      <TabsTrigger
                        value="rgb"
                        className="rounded-lg text-xs font-medium text-muted-foreground shadow-none transition-all data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-2xs dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-secondary dark:data-[state=active]:text-primary"
                      >
                        RGB
                      </TabsTrigger>
                      <TabsTrigger
                        value="buttons"
                        className="rounded-lg text-xs font-medium text-muted-foreground shadow-none transition-all data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-2xs dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-secondary dark:data-[state=active]:text-primary"
                      >
                        Buttons
                      </TabsTrigger>
                      <TabsTrigger
                        value="diagnostics"
                        className="rounded-lg text-xs font-medium text-muted-foreground shadow-none transition-all data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-2xs dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-secondary dark:data-[state=active]:text-primary"
                      >
                        Wire
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="dpi" className="mt-0">
                      <DpiPanel device={selectedDevice} />
                    </TabsContent>

                    <TabsContent value="rgb" className="mt-0">
                      <RgbPanel device={selectedDevice} onPreviewChange={handleRgbPreviewChange} />
                    </TabsContent>

                    <TabsContent value="buttons" className="mt-0">
                      <ButtonsPanel
                        device={selectedDevice}
                        selectedCid={highlightedCid}
                        onSelectCid={handleSelectCid}
                      />
                    </TabsContent>

                    <TabsContent value="diagnostics" className="mt-0">
                      <DiagnosticsPanel device={selectedDevice} />
                    </TabsContent>
                  </Tabs>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Bottom Floating Finish & Perspective Dock */}
      {selectedDevice && (
        <div
          role="toolbar"
          aria-label="3D stage controls"
          className="relative z-20 order-4 flex justify-center px-4 pt-1 pb-4 xl:pointer-events-none xl:order-3 xl:shrink-0 xl:pt-1.5 xl:pb-2"
        >
          <div className="studio-pill pointer-events-auto inline-flex flex-wrap items-center justify-center gap-3 rounded-full px-3.5 py-1.5">
            {/* FINISH Swatches */}
            <div className="flex items-center">
              <span className="sr-only">Finish</span>
              <div className="flex items-center gap-2">
                {availableColorways.map((sw) => {
                  const active = activeColorway === sw.id
                  const bg = sw.accentSwatch
                    ? `linear-gradient(135deg, ${sw.swatch} 50%, ${sw.accentSwatch} 50%)`
                    : sw.swatch
                  return (
                    <Tooltip key={sw.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Set finish to ${sw.label}`}
                          onClick={() => handleSelectColorway(sw.id)}
                          className={`size-5 rounded-full border transition-transform hover:scale-110 ${
                            active
                              ? 'scale-105 border-border/40 ring-2 ring-primary ring-offset-2 ring-offset-card'
                              : 'border-border'
                          }`}
                          style={{ background: bg }}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="top">{sw.label}</TooltipContent>
                    </Tooltip>
                  )
                })}
              </div>
            </div>

            <div className="h-4 w-px bg-border" />

            {/* PERSPECTIVE Presets */}
            <div className="flex items-center gap-1">
              <span className="sr-only">Perspective</span>
              {PERSPECTIVE_OPTIONS.map((opt) => {
                const isSelected = preset === opt.id
                return (
                  <Tooltip key={opt.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={opt.label}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectPreset(opt.id)}
                        className={`inline-flex size-7 items-center justify-center rounded-full transition-colors ${
                          isSelected
                            ? 'bg-primary text-primary-foreground shadow-2xs'
                            : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                        }`}
                      >
                        <PerspectiveIcon preset={opt.id} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{opt.label}</TooltipContent>
                  </Tooltip>
                )
              })}
            </div>

            <div className="h-4 w-px bg-border" />

            {/* ZOOM -/+ */}
            <div className="flex items-center gap-1">
              <span className="sr-only">Zoom</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => handleZoom(-1)}
                    className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-surface-well text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <ZoomOut className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Zoom out</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => handleZoom(1)}
                    className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-surface-well text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <ZoomIn className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Zoom in</TooltipContent>
              </Tooltip>
            </div>

            <div className="h-4 w-px bg-border" />

            {/* AUTO-ROTATE Toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoRotate}
                  aria-label={autoRotate ? 'Disable auto-rotate' : 'Enable auto-rotate'}
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`relative inline-flex size-7 items-center justify-center rounded-full transition-all ${
                    autoRotate
                      ? 'bg-primary text-primary-foreground shadow-xs ring-2 ring-primary/25 hover:bg-primary/90'
                      : 'border border-border bg-surface-well text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <AutoRotateIcon active={autoRotate} />
                  {autoRotate && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 size-2 rounded-full border-[1.5px] border-card bg-success"
                    />
                  )}
                  <span className="sr-only">Auto-rotate</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                {autoRotate ? 'Auto-rotate: On' : 'Auto-rotate: Off'}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      )}

      {/* Subtle Always-Visible Legal Disclaimer Footer */}
      <StudioLegalFooter
        onOpenLegal={() => setLegalDialogOpen(true)}
        className={
          selectedDevice
            ? 'order-6 pt-2 pb-5 xl:pointer-events-none xl:order-4 xl:shrink-0 xl:pt-2.5 xl:pb-3.5'
            : 'order-6 mt-auto pt-4 pb-5'
        }
      />
    </div>
  )
}

const PERSPECTIVE_OPTIONS: ReadonlyArray<{ id: CameraPreset; label: string }> = [
  { id: 'hero', label: 'Hero view' },
  { id: 'side', label: 'Side view' },
  { id: 'top', label: 'Top view' },
]

function PerspectiveIcon({ preset }: { preset: CameraPreset }) {
  if (preset === 'side') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="M12 2.75 20 7.35v9.3L12 21.25" opacity={0.35} />
        <path d="M12 12 20 7.35" opacity={0.35} />
        <path d="M12 2.75 4 7.35" opacity={0.35} />
        <path d="M4 7.35 12 12v9.25l-8-4.6Z" fill="currentColor" fillOpacity={0.28} />
      </svg>
    )
  }

  if (preset === 'top') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="M20 7.35v9.3L12 21.25l-8-4.6v-9.3" opacity={0.35} />
        <path d="M12 12v9.25" opacity={0.35} />
        <path d="M12 2.75 20 7.35 12 12 4 7.35Z" fill="currentColor" fillOpacity={0.28} />
      </svg>
    )
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
      aria-hidden="true"
    >
      <path d="M12 2.75 20 7.35v9.3L12 21.25l-8-4.6v-9.3Z" />
      <path d="M12 12 20 7.35M12 12v9.25M12 12 4 7.35" />
    </svg>
  )
}

function AutoRotateIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
      aria-hidden="true"
    >
      <g opacity={active ? 1 : 0.6}>
        <path d="M16.466 7.5C15.643 4.237 13.952 2 12 2 9.239 2 7 6.477 7 12s2.239 10 5 10c.342 0 .677-.069 1-.2" />
        <path d="m15.194 13.707 3.814 1.86-1.86 3.814" />
        <path d="M19 15.57c-1.804.885-4.274 1.43-7 1.43-5.523 0-10-2.239-10-5s4.477-5 10-5c4.838 0 8.873 1.718 9.8 4" />
      </g>
      {!active && <path d="M3 3 21 21" strokeWidth={2.1} />}
    </svg>
  )
}

function DeviceStatusPill({ device }: { device: OpenLogiDevice }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [hoverOpen, setHoverOpen] = useState(false)
  const [pinned, setPinned] = useState(false)

  const open = pinned || hoverOpen

  const ariaLabel = device.battery
    ? `${device.name} — ${device.battery.charging ? 'Charging' : 'Battery'} ${device.battery.level}%`
    : `${device.name} — Wired USB`

  return (
    <>
      <div className="studio-pill hidden items-center gap-2 rounded-full px-3.5 py-1.5 text-xs xl:inline-flex">
        {device.battery ? (
          <BatteryStatusIcon
            level={device.battery.level}
            charging={device.battery.charging}
            className="size-3.5 shrink-0"
          />
        ) : (
          <Usb className="size-3.5 shrink-0 text-primary" />
        )}
        <span className="max-w-[155px] truncate font-medium text-foreground">{device.name}</span>
        {device.battery && (
          <span className="font-mono text-[11px] text-muted-foreground">
            {device.battery.level}%
          </span>
        )}
      </div>

      <Tooltip open={open} onOpenChange={setHoverOpen}>
        <TooltipTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={ariaLabel}
            onPointerDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.preventDefault()
              if (pinned) {
                setPinned(false)
                setHoverOpen(false)
              } else {
                setPinned(true)
              }
            }}
            className="cursor-pointer rounded-full text-muted-foreground hover:text-foreground xl:hidden"
          >
            {device.battery ? (
              <BatteryStatusIcon
                level={device.battery.level}
                charging={device.battery.charging}
                className="size-5 shrink-0"
              />
            ) : (
              <Usb className="size-4.5 shrink-0 text-primary" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          sideOffset={6}
          className="xl:hidden"
          onPointerDownOutside={(e) => {
            if (e.target instanceof Node && triggerRef.current?.contains(e.target)) return
            setPinned(false)
            setHoverOpen(false)
          }}
          onEscapeKeyDown={() => {
            setPinned(false)
            setHoverOpen(false)
          }}
        >
          <span className="inline-flex items-center gap-2">
            <span className="font-medium">{device.name}</span>
            <span className="font-mono opacity-75">
              {device.battery
                ? `${device.battery.charging ? 'Charging · ' : ''}${device.battery.level}%`
                : 'Wired'}
            </span>
          </span>
        </TooltipContent>
      </Tooltip>
    </>
  )
}

const APP_VERSION = import.meta.env.VITE_APP_VERSION

function AlphaVersionBadge() {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [hoverOpen, setHoverOpen] = useState(false)
  const [pinned, setPinned] = useState(false)

  const open = pinned || hoverOpen

  return (
    <Tooltip open={open} onOpenChange={setHoverOpen}>
      <TooltipTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={`Alpha — version ${APP_VERSION}`}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault()
            if (pinned) {
              setPinned(false)
              setHoverOpen(false)
            } else {
              setPinned(true)
            }
          }}
          className="hidden cursor-pointer items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-primary uppercase shadow-2xs backdrop-blur-md transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline-flex"
        >
          Alpha
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        sideOffset={6}
        className="hidden sm:block"
        onPointerDownOutside={(e) => {
          if (e.target instanceof Node && triggerRef.current?.contains(e.target)) return
          setPinned(false)
          setHoverOpen(false)
        }}
        onEscapeKeyDown={() => {
          setPinned(false)
          setHoverOpen(false)
        }}
      >
        <span className="font-mono">v{APP_VERSION}</span>
      </TooltipContent>
    </Tooltip>
  )
}

interface DeviceGearListProps {
  devices: ReturnType<typeof useOpenLogiDevices>['data'] & {}
  selectedDeviceId: string | null
  reconnectingDeviceId: string | null
  removingDeviceId: string | null
  onSelect: (id: string) => void
  onReconnect: (device: OpenLogiDevice) => void
  onRemove: (device: OpenLogiDevice) => void
}

function DeviceGearList({
  devices,
  selectedDeviceId,
  reconnectingDeviceId,
  removingDeviceId,
  onSelect,
  onReconnect,
  onRemove,
}: DeviceGearListProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5">
      {devices.map((dev) => {
        const active = selectedDeviceId === dev.id
        const isReconnecting = reconnectingDeviceId === dev.id
        const isRemoving = removingDeviceId === dev.id
        const pidHex = `PID 0x${dev.productId.toString(16).padStart(4, '0')}`

        return (
          <div
            key={dev.id}
            className={`relative rounded-xl border transition-all ${
              active
                ? 'border-primary bg-primary/[0.045] ring-1 ring-primary/15 dark:bg-primary/[0.11]'
                : 'border-border/80 bg-surface-well/70 hover:border-border hover:bg-muted/70'
            } ${isRemoving ? 'opacity-60' : ''}`}
          >
            <button
              type="button"
              onClick={() => onSelect(dev.id)}
              className="block w-full rounded-xl p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            >
              <div className="flex items-center gap-2.5 pr-7">
                <div
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg border ${
                    active
                      ? 'border-primary/25 bg-card text-primary dark:bg-secondary/80'
                      : 'border-border/80 bg-card text-muted-foreground dark:bg-secondary/50'
                  }`}
                >
                  <DeviceKindIcon kind={dev.kind} className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-foreground">
                    {dev.name}
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                    {pidHex}
                  </div>
                </div>
              </div>

              {dev.battery && (
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">
                      {dev.battery.charging ? 'Charging' : 'Battery'}
                    </span>
                    <span className="font-mono font-semibold text-foreground">
                      {dev.battery.level}%
                    </span>
                  </div>
                  <Progress
                    value={dev.battery.level}
                    className="h-1.5"
                    indicatorStyle={{ backgroundColor: getBatteryColor(dev.battery.level) }}
                  />
                </div>
              )}
            </button>

            <div className="absolute top-4 right-2.5">
              <DeviceActionMenu
                device={dev}
                isReconnecting={isReconnecting}
                isRemoving={isRemoving}
                onReconnect={onReconnect}
                onRemove={onRemove}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

interface DeviceActionMenuProps {
  device: OpenLogiDevice
  isReconnecting: boolean
  isRemoving: boolean
  onReconnect: (device: OpenLogiDevice) => void
  onRemove: (device: OpenLogiDevice) => void
}

function DeviceActionMenu({
  device,
  isReconnecting,
  isRemoving,
  onReconnect,
  onRemove,
}: DeviceActionMenuProps) {
  const [open, setOpen] = useState(false)
  const officialUrl = resolveOfficialPageUrl(device)
  const busy = isReconnecting || isRemoving

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${device.name}`}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-[state=open]:bg-card data-[state=open]:text-foreground dark:hover:bg-secondary/80 dark:data-[state=open]:bg-secondary/80"
        >
          {isReconnecting ? (
            <RefreshCw className="size-3.5 animate-spin text-primary" />
          ) : (
            <MoreVertical className="size-3.5" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-48 p-1.5">
        <div className="space-y-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false)
              onReconnect(device)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
          >
            <RefreshCw
              className={`size-3.5 text-primary ${isReconnecting ? 'animate-spin' : ''}`}
            />
            {isReconnecting ? 'Reconnecting…' : 'Reconnect'}
          </button>

          {officialUrl && (
            <a
              href={officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ExternalLink className="size-3.5 text-muted-foreground" />
              Product Page
            </a>
          )}

          <Separator className="my-1" />

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false)
              onRemove(device)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50"
          >
            <Trash2 className="size-3.5" />
            {isRemoving ? 'Removing…' : 'Remove'}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
