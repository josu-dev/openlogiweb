import { useForm } from '@tanstack/react-form'
import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Slider } from '#/components/ui/slider'
import { Switch } from '#/components/ui/switch'
import { useApplyRgb } from '#/hooks/use-openlogi'
import type { OpenLogiDevice, RgbEffectKind } from '#/lib/hidpp/types'

const LIGHTSYNC_SWATCHES = [
  { name: 'Logi Cobalt', hex: '#2563eb' },
  { name: 'Cyan Pulse', hex: '#06b6d4' },
  { name: 'Pure White', hex: '#f8fafc' },
  { name: 'Mint Signal', hex: '#10b981' },
  { name: 'Amber Flare', hex: '#f59e0b' },
  { name: 'Crimson Pro', hex: '#ef4444' },
  { name: 'Magenta Shift', hex: '#ec4899' },
  { name: 'Electric Violet', hex: '#8b5cf6' },
]

function isRgbEffectKind(value: string): value is RgbEffectKind {
  return (
    value === 'disabled' ||
    value === 'fixed' ||
    value === 'breathing' ||
    value === 'cycling' ||
    value === 'wave'
  )
}

interface RgbPanelProps {
  device: OpenLogiDevice
  onPreviewChange?: (preview: { colorHex: string; effect: RgbEffectKind }) => void
}

export function RgbPanel({ device, onPreviewChange }: RgbPanelProps) {
  const applyRgb = useApplyRgb()
  const rgb = device.rgb
  const [zoneSelection, setZoneSelection] = useState<{ deviceId: string; index: number }>({
    deviceId: device.id,
    index: 0,
  })
  const selectedZoneIdx = zoneSelection.deviceId === device.id ? zoneSelection.index : 0

  const activeZone = rgb?.zones[selectedZoneIdx] ?? rgb?.zones[0]
  const defaultEffect: RgbEffectKind = activeZone?.effect ?? 'fixed'

  const form = useForm({
    defaultValues: {
      effect: defaultEffect,
      colorHex: activeZone?.colorHex ?? '#2563eb',
      speedMs: activeZone?.speedMs ?? 4000,
      brightness: activeZone?.brightness ?? 100,
      persistToFlash: true,
    },
    onSubmit: async ({ value }) => {
      if (!rgb || !activeZone) return
      await applyRgb.mutateAsync({
        deviceId: device.id,
        zoneIndex: activeZone.zoneIndex,
        effect: value.effect,
        colorHex: value.colorHex,
        speedMs: value.speedMs,
        brightness: value.brightness,
        persistToFlash: value.persistToFlash,
      })
    },
  })

  useEffect(() => {
    if (!activeZone) return
    form.reset({
      effect: activeZone.effect,
      colorHex: activeZone.colorHex,
      speedMs: activeZone.speedMs,
      brightness: activeZone.brightness,
      persistToFlash: true,
    })
    onPreviewChange?.({ colorHex: activeZone.colorHex, effect: activeZone.effect })
  }, [device.id, activeZone, form, onPreviewChange])

  if (!rgb || !activeZone) {
    return (
      <Alert className="border-border bg-surface-well">
        <Sparkles className="size-4 text-primary" />
        <AlertTitle className="text-sm">No RGB Lighting Engine Detected</AlertTitle>
        <AlertDescription className="text-xs text-muted-foreground">
          {device.name} does not expose HID++ <code className="font-mono">0x8070</code>{' '}
          (ColorLedEffects) or <code className="font-mono">0x8071</code> (RgbEffects).
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-foreground">LIGHTSYNC RGB</h3>
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
          {rgb.zones.length} {rgb.zones.length === 1 ? 'Zone' : 'Zones'}
        </span>
      </div>

      {/* Zone Switcher */}
      {rgb.zones.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {rgb.zones.map((zone, idx) => {
            const active = idx === selectedZoneIdx
            return (
              <button
                key={zone.zoneIndex}
                type="button"
                onClick={() => setZoneSelection({ deviceId: device.id, index: idx })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'border border-border bg-surface-well text-foreground hover:bg-accent'
                }`}
              >
                <span
                  className="size-2.5 rounded-full border border-black/15 dark:border-white/30"
                  style={{ backgroundColor: zone.colorHex }}
                />
                {zone.name}
              </button>
            )
          })}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-3.5"
      >
        {/* Effect Selector */}
        <form.Field name="effect">
          {(field) => (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-well px-3.5 py-2.5">
              <div>
                <Label htmlFor="rgb-effect-select" className="text-xs font-medium text-foreground">
                  Effect
                </Label>
                <p className="max-w-[140px] truncate text-[11px] text-muted-foreground">
                  {activeZone.name}
                </p>
              </div>
              <Select
                value={field.state.value}
                onValueChange={(v) => {
                  if (!isRgbEffectKind(v)) return
                  field.handleChange(v)
                  onPreviewChange?.({
                    colorHex: form.getFieldValue('colorHex'),
                    effect: v,
                  })
                }}
              >
                <SelectTrigger
                  id="rgb-effect-select"
                  className="h-8 w-40 bg-card text-xs dark:bg-secondary/60"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activeZone.supportedEffects.map((ef) => (
                    <SelectItem key={ef} value={ef}>
                      {ef === 'fixed'
                        ? 'Fixed Solid'
                        : ef === 'breathing'
                          ? 'Breathing Pulse'
                          : ef === 'cycling'
                            ? 'Spectrum Cycling'
                            : ef === 'wave'
                              ? 'Color Wave'
                              : 'Off / Disabled'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>

        {/* Color Picker & Swatches */}
        <form.Field name="colorHex">
          {(field) => (
            <div className="space-y-3 rounded-xl border border-border/80 bg-surface-well p-3.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="rgb-hex" className="text-xs font-medium text-foreground">
                  LED Color
                </Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick RGB color"
                    value={field.state.value}
                    onChange={(e) => {
                      field.handleChange(e.target.value)
                      onPreviewChange?.({
                        colorHex: e.target.value,
                        effect: form.getFieldValue('effect'),
                      })
                    }}
                    className="h-8 w-9 cursor-pointer rounded-md border border-border bg-card p-0.5"
                  />
                  <Input
                    id="rgb-hex"
                    value={field.state.value}
                    onChange={(e) => {
                      field.handleChange(e.target.value)
                      if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) {
                        onPreviewChange?.({
                          colorHex: e.target.value,
                          effect: form.getFieldValue('effect'),
                        })
                      }
                    }}
                    className="h-8 w-24 rounded-lg border-border bg-card font-mono text-xs uppercase dark:bg-secondary/60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-8 gap-1.5">
                {LIGHTSYNC_SWATCHES.map((swatch) => {
                  const selected = field.state.value.toLowerCase() === swatch.hex.toLowerCase()
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      aria-label={`Select ${swatch.name} color`}
                      onClick={() => {
                        field.handleChange(swatch.hex)
                        onPreviewChange?.({
                          colorHex: swatch.hex,
                          effect: form.getFieldValue('effect'),
                        })
                      }}
                      className={`h-7 rounded-lg border transition-transform hover:scale-105 ${
                        selected
                          ? 'border-border/50 ring-2 ring-primary ring-offset-2 ring-offset-surface-well'
                          : 'border-border/70'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  )
                })}
              </div>
            </div>
          )}
        </form.Field>

        {/* Brightness & Speed */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/80 bg-surface-well p-3.5">
          <form.Field name="brightness">
            {(field) => (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="rgb-brightness-slider" className="text-xs font-medium">
                    Brightness
                  </Label>
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    {field.state.value}%
                  </span>
                </div>
                <Slider
                  id="rgb-brightness-slider"
                  min={5}
                  max={100}
                  step={5}
                  value={[field.state.value]}
                  onValueChange={([v]) => {
                    if (typeof v === 'number') field.handleChange(v)
                  }}
                />
              </div>
            )}
          </form.Field>

          <form.Field name="speedMs">
            {(field) => (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="rgb-speed-slider" className="text-xs font-medium">
                    Period
                  </Label>
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    {(field.state.value / 1000).toFixed(1)}s
                  </span>
                </div>
                <Slider
                  id="rgb-speed-slider"
                  min={1000}
                  max={10000}
                  step={200}
                  value={[field.state.value]}
                  onValueChange={([v]) => {
                    if (typeof v === 'number') field.handleChange(v)
                  }}
                />
              </div>
            )}
          </form.Field>
        </div>

        {/* EEPROM Persistence Toggle */}
        <form.Field name="persistToFlash">
          {(field) => (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-well px-3.5 py-2.5">
              <div>
                <Label htmlFor="persist-eeprom" className="text-xs font-medium text-foreground">
                  Save to EEPROM
                </Label>
                <p className="text-[11px] text-muted-foreground">Persist lighting across reboots</p>
              </div>
              <Switch
                id="persist-eeprom"
                size="sm"
                checked={field.state.value}
                onCheckedChange={field.handleChange}
              />
            </div>
          )}
        </form.Field>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={applyRgb.isPending}
            onClick={() => {
              const v = form.state.values
              applyRgb.mutate({
                deviceId: device.id,
                zoneIndex: activeZone.zoneIndex,
                effect: v.effect,
                colorHex: v.colorHex,
                speedMs: v.speedMs,
                brightness: v.brightness,
                persistToFlash: false,
              })
            }}
            className="h-10 rounded-xl border-border bg-card text-xs font-medium text-foreground hover:bg-accent dark:bg-secondary/70 dark:hover:bg-secondary"
          >
            RAM Preview
          </Button>
          <Button
            type="submit"
            disabled={applyRgb.isPending}
            className="h-10 rounded-xl bg-primary text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90"
          >
            {applyRgb.isPending ? 'Writing…' : 'Apply RGB'}
          </Button>
        </div>
      </form>
    </div>
  )
}
