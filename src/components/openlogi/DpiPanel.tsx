import { useForm } from '@tanstack/react-form'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo } from 'react'

import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Separator } from '#/components/ui/separator'
import { Slider } from '#/components/ui/slider'
import { Switch } from '#/components/ui/switch'
import { useApplyDpi, useSetOnboardProfile, useSetReportRate } from '#/hooks/use-openlogi'
import type { OpenLogiDevice } from '#/lib/hidpp/types'

interface DpiPanelProps {
  device: OpenLogiDevice
}

const CANONICAL_PRESETS = [400, 800, 1600, 3200]
const DPI_STEP_DELTA = 50

type LodLevel = 'low' | 'medium' | 'high'

function isLodLevel(value: string): value is LodLevel {
  return value === 'low' || value === 'medium' || value === 'high'
}

export function DpiPanel({ device }: DpiPanelProps) {
  const applyDpi = useApplyDpi()
  const setReportRate = useSetReportRate()
  const setOnboard = useSetOnboardProfile()

  const dpi = device.dpi

  const quickPresets = useMemo(() => {
    if (!dpi) return CANONICAL_PRESETS
    const canonicalValid = CANONICAL_PRESETS.filter((v) => v >= dpi.min && v <= dpi.max)
    if (canonicalValid.length === 4) return canonicalValid
    return dpi.supportedValues.slice(0, 4)
  }, [dpi])

  const defaultLod: LodLevel = dpi?.lod ?? 'medium'

  const form = useForm({
    defaultValues: {
      dpiX: dpi?.currentX ?? 800,
      dpiY: dpi?.currentY ?? 800,
      splitAxes: dpi ? dpi.independentXY && dpi.currentX !== dpi.currentY : false,
      lod: defaultLod,
    },
    onSubmit: async ({ value }) => {
      if (!dpi) return
      await applyDpi.mutateAsync({
        deviceId: device.id,
        dpiX: value.dpiX,
        dpiY: value.splitAxes && dpi.independentXY ? value.dpiY : value.dpiX,
        lod: dpi.supportsLod ? value.lod : undefined,
      })
    },
  })

  useEffect(() => {
    if (!dpi) return
    form.reset({
      dpiX: dpi.currentX,
      dpiY: dpi.currentY,
      splitAxes: dpi.independentXY && dpi.currentX !== dpi.currentY,
      lod: dpi.lod ?? 'medium',
    })
  }, [device.id, dpi, form])

  if (!dpi) {
    return (
      <Alert className="border-border bg-surface-well">
        <Crosshair className="size-4 text-primary" />
        <AlertTitle className="text-sm">No Adjustable DPI Feature</AlertTitle>
        <AlertDescription className="text-xs text-muted-foreground">
          {device.name} does not advertise HID++ <code className="font-mono">0x2201</code>{' '}
          (AdjustableDpi) or <code className="font-mono">0x2202</code> (ExtendedAdjustableDpi).
        </AlertDescription>
      </Alert>
    )
  }

  const clampDpi = (value: number) => Math.max(dpi.min, Math.min(dpi.max, value))

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-foreground">
          Sensor Sensitivity (DPI)
        </h3>
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
          {dpi.min}-{dpi.max}
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-3.5"
      >
        {/* Inset DPI Control Well */}
        <form.Field
          name="dpiX"
          validators={{
            onChange: ({ value }) => {
              if (Number.isNaN(value) || value < dpi.min || value > dpi.max) {
                return `DPI must be between ${dpi.min} and ${dpi.max}`
              }
              return undefined
            },
          }}
        >
          {(field) => (
            <div className="space-y-4 rounded-xl border border-border/80 bg-surface-well p-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="dpi-x-input" className="text-xs font-medium text-foreground">
                  {dpi.independentXY ? 'Primary / X-Axis DPI' : 'Pointer DPI'}
                </Label>
                <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-border bg-card shadow-2xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-secondary/60">
                  <button
                    type="button"
                    aria-label="Decrease DPI by 50"
                    disabled={field.state.value <= dpi.min}
                    onClick={() => {
                      const base = Number.isFinite(field.state.value) ? field.state.value : dpi.min
                      const next = clampDpi(base - DPI_STEP_DELTA)
                      field.handleChange(next)
                      if (!form.getFieldValue('splitAxes')) {
                        form.setFieldValue('dpiY', next)
                      }
                    }}
                    className="inline-flex h-full w-7 shrink-0 items-center justify-center border-r border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <Input
                    id="dpi-x-input"
                    type="number"
                    min={dpi.min}
                    max={dpi.max}
                    step={dpi.step}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => {
                      const next = Number(e.target.value)
                      field.handleChange(next)
                      if (!form.getFieldValue('splitAxes')) {
                        form.setFieldValue('dpiY', next)
                      }
                    }}
                    className="h-full w-16 [appearance:textfield] rounded-none border-0 bg-transparent px-1.5 text-center font-mono text-sm font-semibold text-foreground shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase DPI by 50"
                    disabled={field.state.value >= dpi.max}
                    onClick={() => {
                      const base = Number.isFinite(field.state.value) ? field.state.value : dpi.min
                      const next = clampDpi(base + DPI_STEP_DELTA)
                      field.handleChange(next)
                      if (!form.getFieldValue('splitAxes')) {
                        form.setFieldValue('dpiY', next)
                      }
                    }}
                    className="inline-flex h-full w-7 shrink-0 items-center justify-center border-l border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>
              </div>

              <Slider
                min={dpi.min}
                max={dpi.max}
                step={dpi.step}
                value={[Math.max(dpi.min, Math.min(dpi.max, field.state.value))]}
                onValueChange={([val]) => {
                  if (typeof val === 'number') {
                    field.handleChange(val)
                    if (!form.getFieldValue('splitAxes')) {
                      form.setFieldValue('dpiY', val)
                    }
                  }
                }}
              />

              {field.state.meta.errors.length > 0 && (
                <p className="text-xs text-destructive">{field.state.meta.errors.join(', ')}</p>
              )}

              {/* 4-Column Quick Presets */}
              <div className="grid grid-cols-4 gap-2">
                {quickPresets.map((presetVal) => {
                  const active = field.state.value === presetVal
                  return (
                    <button
                      key={presetVal}
                      type="button"
                      onClick={() => {
                        field.handleChange(presetVal)
                        if (!form.getFieldValue('splitAxes')) {
                          form.setFieldValue('dpiY', presetVal)
                        }
                      }}
                      className={`h-8 rounded-lg font-mono text-xs font-medium transition-all ${
                        active
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'border border-border bg-card text-foreground/85 hover:bg-accent dark:bg-secondary/60 dark:hover:bg-secondary'
                      }`}
                    >
                      {presetVal}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </form.Field>

        {/* Independent Y-Axis DPI (0x2202 sensors) */}
        {dpi.independentXY && (
          <div className="space-y-3 rounded-xl border border-border/80 bg-surface-well p-3.5">
            <form.Field name="splitAxes">
              {(splitField) => (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label htmlFor="split-xy" className="text-xs font-medium text-foreground">
                      Independent X / Y
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Separate vertical axis via <code className="font-mono">0x2202</code>
                    </p>
                  </div>
                  <Switch
                    id="split-xy"
                    size="sm"
                    checked={splitField.state.value}
                    onCheckedChange={(checked) => {
                      splitField.handleChange(checked)
                      if (!checked) {
                        form.setFieldValue('dpiY', form.getFieldValue('dpiX'))
                      }
                    }}
                  />
                </div>
              )}
            </form.Field>

            <form.Subscribe selector={(state) => state.values.splitAxes}>
              {(splitAxes) =>
                splitAxes ? (
                  <form.Field name="dpiY">
                    {(yField) => (
                      <div className="space-y-2.5 border-t border-border/70 pt-3">
                        <div className="flex items-center justify-between gap-3">
                          <Label htmlFor="dpi-y-input" className="text-xs font-medium">
                            Vertical Y-Axis
                          </Label>
                          <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-border bg-card shadow-2xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-secondary/60">
                            <button
                              type="button"
                              aria-label="Decrease vertical DPI by 50"
                              disabled={yField.state.value <= dpi.min}
                              onClick={() => {
                                const base = Number.isFinite(yField.state.value)
                                  ? yField.state.value
                                  : dpi.min
                                yField.handleChange(clampDpi(base - DPI_STEP_DELTA))
                              }}
                              className="inline-flex h-full w-7 shrink-0 items-center justify-center border-r border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                            >
                              <Minus className="size-3" />
                            </button>
                            <Input
                              id="dpi-y-input"
                              type="number"
                              min={dpi.min}
                              max={dpi.max}
                              step={dpi.step}
                              value={yField.state.value}
                              onChange={(e) => yField.handleChange(Number(e.target.value))}
                              className="h-full w-16 [appearance:textfield] rounded-none border-0 bg-transparent px-1.5 text-center font-mono text-sm font-semibold text-foreground shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label="Increase vertical DPI by 50"
                              disabled={yField.state.value >= dpi.max}
                              onClick={() => {
                                const base = Number.isFinite(yField.state.value)
                                  ? yField.state.value
                                  : dpi.min
                                yField.handleChange(clampDpi(base + DPI_STEP_DELTA))
                              }}
                              className="inline-flex h-full w-7 shrink-0 items-center justify-center border-l border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        </div>
                        <Slider
                          min={dpi.min}
                          max={dpi.max}
                          step={dpi.step}
                          value={[Math.max(dpi.min, Math.min(dpi.max, yField.state.value))]}
                          onValueChange={([val]) => {
                            if (typeof val === 'number') yField.handleChange(val)
                          }}
                        />
                      </div>
                    )}
                  </form.Field>
                ) : null
              }
            </form.Subscribe>
          </div>
        )}

        {/* Lift-Off Distance (0x2202 sensors) */}
        {dpi.supportsLod && (
          <form.Field name="lod">
            {(lodField) => (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-well px-3.5 py-2.5">
                <div>
                  <Label htmlFor="dpi-lod-select" className="text-xs font-medium text-foreground">
                    Lift-Off Distance
                  </Label>
                  <p className="text-[11px] text-muted-foreground">Cut-off height</p>
                </div>
                <Select
                  value={lodField.state.value}
                  onValueChange={(v) => {
                    if (isLodLevel(v)) lodField.handleChange(v)
                  }}
                >
                  <SelectTrigger
                    id="dpi-lod-select"
                    className="h-8 w-32 bg-card text-xs dark:bg-secondary/60"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low (1 mm)</SelectItem>
                    <SelectItem value="medium">Medium (2 mm)</SelectItem>
                    <SelectItem value="high">High (3 mm)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </form.Field>
        )}

        {/* Primary Action Row */}
        <div className={`grid gap-2.5 ${dpi.defaultX ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {dpi.defaultX && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                form.setFieldValue('dpiX', dpi.defaultX ?? 800)
                form.setFieldValue('dpiY', dpi.defaultX ?? 800)
                form.setFieldValue('splitAxes', false)
              }}
              className="h-10 rounded-xl border-border bg-card text-xs font-medium text-foreground hover:bg-accent dark:bg-secondary/70 dark:hover:bg-secondary"
            >
              Default ({dpi.defaultX})
            </Button>
          )}
          <Button
            type="submit"
            disabled={applyDpi.isPending}
            className="h-10 rounded-xl bg-primary text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90"
          >
            {applyDpi.isPending ? 'Applying…' : 'Apply DPI'}
          </Button>
        </div>
      </form>

      {/* Bottom Compact Telemetry & Quick-Config Tiles (0x8060 & 0x8100) */}
      {(device.reportRate || device.onboard) && (
        <div className="grid grid-cols-2 gap-2.5">
          {device.reportRate && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="rounded-xl border border-border/80 bg-surface-well/70 p-3 text-left transition-colors hover:border-primary/45 hover:bg-muted/60"
                >
                  <div className="text-[11px] font-medium text-muted-foreground">
                    USB Report Rate
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-foreground">
                    {device.reportRate.currentHz} Hz · 0x
                    {device.reportRate.featureId.toString(16).padStart(4, '0')}
                  </div>
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-60 p-3">
                <div className="space-y-2.5">
                  <div>
                    <div className="text-xs font-semibold text-foreground">USB Polling Rate</div>
                    <p className="text-[11px] text-muted-foreground">
                      HID++{' '}
                      <code className="font-mono">
                        0x{device.reportRate.featureId.toString(16).padStart(4, '0')}
                      </code>
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {device.reportRate.supportedHz.map((hz) => {
                      const active = device.reportRate?.currentHz === hz
                      return (
                        <button
                          key={hz}
                          type="button"
                          disabled={setReportRate.isPending}
                          onClick={() => setReportRate.mutate({ deviceId: device.id, hz })}
                          className={`h-8 rounded-lg font-mono text-xs font-medium transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground shadow-2xs'
                              : 'border border-border bg-surface-well text-foreground hover:bg-accent'
                          }`}
                        >
                          {hz} Hz
                        </button>
                      )
                    })}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          )}

          {device.onboard && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="rounded-xl border border-border/80 bg-surface-well/70 p-3 text-left transition-colors hover:border-primary/45 hover:bg-muted/60"
                >
                  <div className="text-[11px] font-medium text-muted-foreground">
                    Onboard Memory
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-foreground">
                    {device.onboard.mode === 'onboard'
                      ? `Slot 0x${String(device.onboard.activeProfile ?? 1).padStart(2, '0')}`
                      : 'Host Mode'}{' '}
                    · 0x8100
                  </div>
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-3">
                <div className="space-y-3">
                  <div>
                    <div className="text-xs font-semibold text-foreground">Onboard Memory Mode</div>
                    <p className="text-[11px] text-muted-foreground">
                      HID++ <code className="font-mono">0x8100</code> profile storage
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setOnboard.mutate({
                          deviceId: device.id,
                          mode: 'onboard',
                          activeProfile: device.onboard?.activeProfile ?? 1,
                        })
                      }
                      className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                        device.onboard.mode === 'onboard'
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'border border-border bg-surface-well text-foreground hover:bg-accent'
                      }`}
                    >
                      Onboard
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setOnboard.mutate({
                          deviceId: device.id,
                          mode: 'host',
                        })
                      }
                      className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                        device.onboard.mode === 'host'
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'border border-border bg-surface-well text-foreground hover:bg-accent'
                      }`}
                    >
                      Host Mode
                    </button>
                  </div>

                  {device.onboard.mode === 'onboard' && device.onboard.profiles.length > 0 && (
                    <>
                      <Separator />
                      <div className="space-y-1">
                        {device.onboard.profiles.map((profile) => {
                          const active = device.onboard?.activeProfile === profile.index
                          return (
                            <button
                              key={profile.index}
                              type="button"
                              onClick={() =>
                                setOnboard.mutate({
                                  deviceId: device.id,
                                  mode: 'onboard',
                                  activeProfile: profile.index,
                                })
                              }
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                                active
                                  ? 'bg-primary/12 font-semibold text-primary'
                                  : 'text-foreground hover:bg-muted'
                              }`}
                            >
                              <span className="truncate">{profile.name}</span>
                              <span className="font-mono text-[10px] opacity-80">
                                0x{String(profile.index).padStart(2, '0')}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      )}
    </div>
  )
}
