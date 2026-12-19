import { useForm } from '@tanstack/react-form'
import { MousePointerClick } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { useApplyButtonMapping, useResetButtonMapping } from '#/hooks/use-openlogi'
import {
  HID_CONSUMER_USAGES,
  HID_KEYBOARD_USAGES,
  HID_MOUSE_BUTTONS,
  HID_ONBOARD_SPECIAL_ACTIONS,
} from '#/lib/hidpp/constants'
import type {
  ButtonMappingEntry,
  OnboardButtonActionKind,
  OpenLogiDevice,
  PersistentActionKind,
} from '#/lib/hidpp/types'

interface ButtonsPanelProps {
  device: OpenLogiDevice
  selectedCid: number | null
  onSelectCid: (cid: number | null) => void
}

function describeAction(btn: ButtonMappingEntry): string {
  const ob = btn.onboardBinding
  if (ob) {
    if (ob.kind === 'disabled') return 'Disabled'
    if (ob.kind === 'macro') return 'Onboard Macro'
    if (ob.kind === 'mouseButton') {
      return HID_MOUSE_BUTTONS.find((m) => m.code === ob.code)?.label ?? `Mouse Btn ${ob.code}`
    }
    if (ob.kind === 'keyboard') {
      const mods = [
        ob.modifiers.ctrl && 'Ctrl',
        ob.modifiers.shift && 'Shift',
        ob.modifiers.alt && 'Alt',
        ob.modifiers.meta && 'Meta',
      ].filter(Boolean)
      const key =
        HID_KEYBOARD_USAGES.find((k) => k.code === ob.code)?.label ??
        `0x${ob.code.toString(16).padStart(2, '0')}`
      return [...mods, key].join(' + ')
    }
    if (ob.kind === 'consumerControl') {
      return (
        HID_CONSUMER_USAGES.find((c) => c.code === ob.code)?.label ??
        `Media 0x${ob.code.toString(16)}`
      )
    }
    return (
      HID_ONBOARD_SPECIAL_ACTIONS.find((s) => s.code === ob.code)?.label ??
      `Special 0x${ob.code.toString(16).padStart(2, '0')}`
    )
  }

  const p = btn.persistentAction
  if (p && p.isRemapped) {
    if (p.kind === 'empty') return 'Disabled'
    if (p.kind === 'keyboard') {
      const mods = [
        p.modifiers.ctrl && 'Ctrl',
        p.modifiers.shift && 'Shift',
        p.modifiers.alt && 'Alt',
        p.modifiers.meta && 'Meta',
      ].filter(Boolean)
      const key =
        HID_KEYBOARD_USAGES.find((k) => k.code === p.usageCode)?.label ??
        `0x${p.usageCode.toString(16)}`
      return [...mods, key].join(' + ')
    }
    if (p.kind === 'mouseButton') {
      return (
        HID_MOUSE_BUTTONS.find((m) => m.code === p.usageCode)?.label ?? `Mouse Btn ${p.usageCode}`
      )
    }
    if (p.kind === 'consumerControl') {
      return (
        HID_CONSUMER_USAGES.find((c) => c.code === p.usageCode)?.label ??
        `Media 0x${p.usageCode.toString(16)}`
      )
    }
  }
  if (btn.cidRemap) {
    return `CID → 0x${btn.cidRemap.toString(16).padStart(4, '0')}`
  }
  return 'Default'
}

function isPersistentActionKind(value: string): value is PersistentActionKind {
  return (
    value === 'empty' ||
    value === 'keyboard' ||
    value === 'mouseButton' ||
    value === 'consumerControl'
  )
}

type EditableOnboardActionKind = Exclude<OnboardButtonActionKind, 'macro'>

function isOnboardButtonActionKind(value: string): value is EditableOnboardActionKind {
  return (
    value === 'mouseButton' ||
    value === 'keyboard' ||
    value === 'consumerControl' ||
    value === 'special' ||
    value === 'disabled'
  )
}

export function ButtonsPanel({ device, selectedCid, onSelectCid }: ButtonsPanelProps) {
  const applyMapping = useApplyButtonMapping()
  const resetMapping = useResetButtonMapping()

  const activeButton =
    device.buttons.find((b) => b.cid === selectedCid) ?? device.buttons[0] ?? null
  const isOnboardButtons = Boolean(activeButton?.onboardBinding)
  const activeOnboardProfile =
    device.onboard?.profiles.find((p) => p.index === device.onboard?.activeProfile) ??
    device.onboard?.profiles[0]

  const [remapSelection, setRemapSelection] = useState<{
    deviceId: string
    mode: 'persistent' | 'cid-remap'
  }>({
    deviceId: device.id,
    mode: device.supportsPersistentRemap ? 'persistent' : 'cid-remap',
  })
  const remapMode =
    remapSelection.deviceId === device.id
      ? remapSelection.mode
      : device.supportsPersistentRemap
        ? 'persistent'
        : 'cid-remap'
  const defaultKind: PersistentActionKind = activeButton?.persistentAction?.kind ?? 'keyboard'
  const defaultOnboardKind: EditableOnboardActionKind =
    activeButton?.onboardBinding?.kind === 'macro'
      ? 'mouseButton'
      : (activeButton?.onboardBinding?.kind ?? 'mouseButton')

  const form = useForm({
    defaultValues: {
      host: activeButton?.persistentAction?.host ?? 0,
      kind: defaultKind,
      onboardKind: defaultOnboardKind,
      usageCode: activeButton?.onboardBinding
        ? activeButton.onboardBinding.code
        : (activeButton?.persistentAction?.usageCode ?? 0x06),
      ctrl:
        activeButton?.onboardBinding?.modifiers.ctrl ??
        activeButton?.persistentAction?.modifiers.ctrl ??
        false,
      shift:
        activeButton?.onboardBinding?.modifiers.shift ??
        activeButton?.persistentAction?.modifiers.shift ??
        false,
      alt:
        activeButton?.onboardBinding?.modifiers.alt ??
        activeButton?.persistentAction?.modifiers.alt ??
        false,
      meta:
        activeButton?.onboardBinding?.modifiers.meta ??
        activeButton?.persistentAction?.modifiers.meta ??
        false,
      targetCid: activeButton?.cidRemap ?? 0,
    },
    onSubmit: async ({ value }) => {
      if (!activeButton) return
      if (activeButton.onboardBinding) {
        await applyMapping.mutateAsync({
          deviceId: device.id,
          cid: activeButton.cid,
          mode: 'onboard',
          buttonIndex: activeButton.onboardBinding.buttonIndex,
          onboardKind: value.onboardKind,
          usageCode: value.usageCode,
          modifiers: {
            ctrl: value.ctrl,
            shift: value.shift,
            alt: value.alt,
            meta: value.meta,
          },
        })
        return
      }
      if (remapMode === 'persistent' && device.supportsPersistentRemap) {
        await applyMapping.mutateAsync({
          deviceId: device.id,
          cid: activeButton.cid,
          mode: 'persistent',
          host: value.host,
          kind: value.kind,
          usageCode: value.usageCode,
          modifiers: {
            ctrl: value.ctrl,
            shift: value.shift,
            alt: value.alt,
            meta: value.meta,
          },
        })
      } else {
        await applyMapping.mutateAsync({
          deviceId: device.id,
          cid: activeButton.cid,
          mode: 'cid-remap',
          targetCid: value.targetCid === 0 ? null : value.targetCid,
        })
      }
    },
  })

  useEffect(() => {
    if (device.buttons[0] && !device.buttons.some((b) => b.cid === selectedCid)) {
      onSelectCid(device.buttons[0].cid)
    }
  }, [device.buttons, selectedCid, onSelectCid])

  useEffect(() => {
    if (!activeButton) return
    const ob = activeButton.onboardBinding
    form.reset({
      host: activeButton.persistentAction?.host ?? 0,
      kind: activeButton.persistentAction?.kind ?? 'keyboard',
      onboardKind: ob ? (ob.kind === 'macro' ? 'mouseButton' : ob.kind) : 'mouseButton',
      usageCode: ob
        ? ob.kind === 'macro'
          ? 1
          : ob.code
        : (activeButton.persistentAction?.usageCode ?? 0x06),
      ctrl: ob?.modifiers.ctrl ?? activeButton.persistentAction?.modifiers.ctrl ?? false,
      shift: ob?.modifiers.shift ?? activeButton.persistentAction?.modifiers.shift ?? false,
      alt: ob?.modifiers.alt ?? activeButton.persistentAction?.modifiers.alt ?? false,
      meta: ob?.modifiers.meta ?? activeButton.persistentAction?.modifiers.meta ?? false,
      targetCid: activeButton.cidRemap ?? 0,
    })
  }, [device.id, activeButton, form])

  if (device.buttons.length === 0) {
    return (
      <Alert className="border-border bg-surface-well">
        <MousePointerClick className="size-4 text-primary" />
        <AlertTitle className="text-sm">No Reprogrammable Controls</AlertTitle>
        <AlertDescription className="text-xs text-muted-foreground">
          This device did not expose controls via HID++ <code className="font-mono">0x1B04</code>,{' '}
          <code className="font-mono">0x1C00</code>, or supported{' '}
          <code className="font-mono">0x8100</code> onboard profiles.
        </AlertDescription>
      </Alert>
    )
  }

  const anotherButtonHasLeftClick = device.buttons.some(
    (b) =>
      b.cid !== activeButton?.cid &&
      b.onboardBinding?.kind === 'mouseButton' &&
      b.onboardBinding.code === 1,
  )
  const activeCurrentlyLeftClick =
    activeButton?.onboardBinding?.kind === 'mouseButton' && activeButton.onboardBinding.code === 1

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-foreground">
          Hardware Buttons
        </h3>
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
          {device.buttons.length} Controls
        </span>
      </div>

      {/* Compact Control Selector */}
      <div
        className={
          device.buttons.length > 3
            ? 'studio-scrollbar -mr-1 max-h-[192px] overflow-y-auto overscroll-contain pr-1'
            : ''
        }
      >
        <div className="space-y-1.5">
          {device.buttons.map((btn) => {
            const isSelected = activeButton?.cid === btn.cid
            const remapped = Boolean(btn.persistentAction?.isRemapped || btn.cidRemap)
            return (
              <button
                key={btn.cid}
                type="button"
                onClick={() => onSelectCid(btn.cid)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all ${
                  isSelected
                    ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/15 dark:bg-primary/[0.12]'
                    : 'border-border/80 bg-surface-well/70 hover:border-border hover:bg-muted/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-foreground">{btn.name}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    0x{btn.cid.toString(16).padStart(4, '0')}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-medium ${
                    remapped ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {describeAction(btn)}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Mapping Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-3 rounded-xl border border-border/80 bg-surface-well p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {activeButton?.name}
          </span>
          {isOnboardButtons ? (
            <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-medium text-primary">
              {activeOnboardProfile ? `P${activeOnboardProfile.index}` : 'P1'} · 0x8100
            </span>
          ) : (
            device.supportsPersistentRemap && (
              <div className="inline-flex rounded-lg border border-border/70 bg-card p-0.5 dark:bg-background/60">
                <button
                  type="button"
                  onClick={() => setRemapSelection({ deviceId: device.id, mode: 'persistent' })}
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    remapMode === 'persistent'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  0x1C00
                </button>
                <button
                  type="button"
                  onClick={() => setRemapSelection({ deviceId: device.id, mode: 'cid-remap' })}
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    remapMode === 'cid-remap'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  0x1B04
                </button>
              </div>
            )
          )}
        </div>

        {isOnboardButtons ? (
          <>
            {device.onboard?.mode === 'host' && (
              <p className="rounded-lg border border-warning/35 bg-warning/10 px-2.5 py-1.5 text-[11px] text-foreground">
                Mouse is in Host Mode. Switch to Onboard Mode in the DPI tab for onboard button
                bindings to take effect.
              </p>
            )}

            <form.Field name="onboardKind">
              {(field) => (
                <div className="space-y-1.5">
                  <Label
                    htmlFor="onboard-action-type"
                    className="text-[11px] text-muted-foreground"
                  >
                    Action Type
                  </Label>
                  <Select
                    value={field.state.value}
                    onValueChange={(v) => {
                      if (!isOnboardButtonActionKind(v)) return
                      field.handleChange(v)
                      if (v === 'mouseButton') form.setFieldValue('usageCode', 1)
                      if (v === 'keyboard') form.setFieldValue('usageCode', 0x06)
                      if (v === 'consumerControl') form.setFieldValue('usageCode', 0x00cd)
                      if (v === 'special') form.setFieldValue('usageCode', 0x05)
                      if (v === 'disabled') form.setFieldValue('usageCode', 0)
                    }}
                  >
                    <SelectTrigger
                      id="onboard-action-type"
                      className="h-8 w-full bg-card text-xs dark:bg-secondary/60"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mouseButton">Mouse Button</SelectItem>
                      <SelectItem value="keyboard">Keyboard Shortcut</SelectItem>
                      <SelectItem value="consumerControl">Media Control</SelectItem>
                      <SelectItem value="special">Mouse Special (DPI / Profile)</SelectItem>
                      <SelectItem value="disabled">Disabled</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </form.Field>

            <form.Subscribe selector={(s) => s.values.onboardKind}>
              {(onboardKind) =>
                onboardKind !== 'disabled' ? (
                  <form.Field name="usageCode">
                    {(field) => {
                      const options =
                        onboardKind === 'keyboard'
                          ? HID_KEYBOARD_USAGES
                          : onboardKind === 'mouseButton'
                            ? HID_MOUSE_BUTTONS
                            : onboardKind === 'consumerControl'
                              ? HID_CONSUMER_USAGES
                              : HID_ONBOARD_SPECIAL_ACTIONS
                      return (
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="onboard-usage-code"
                            className="text-[11px] text-muted-foreground"
                          >
                            {onboardKind === 'keyboard'
                              ? 'HID Key Usage'
                              : onboardKind === 'mouseButton'
                                ? 'Mouse Button'
                                : onboardKind === 'consumerControl'
                                  ? 'Media Usage'
                                  : 'Special Function'}
                          </Label>
                          <Select
                            value={String(field.state.value)}
                            onValueChange={(v) => field.handleChange(Number(v))}
                          >
                            <SelectTrigger
                              id="onboard-usage-code"
                              className="h-8 w-full bg-card font-mono text-xs dark:bg-secondary/60"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="max-h-56">
                              {options.map((opt) => (
                                <SelectItem
                                  key={opt.code}
                                  value={String(opt.code)}
                                  className="font-mono text-xs"
                                >
                                  {opt.label} (0x{opt.code.toString(16).padStart(2, '0')})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    }}
                  </form.Field>
                ) : null
              }
            </form.Subscribe>

            <form.Subscribe selector={(s) => s.values.onboardKind}>
              {(onboardKind) =>
                onboardKind === 'keyboard' ? (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Modifiers
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['ctrl', 'shift', 'alt', 'meta'] as const).map((mod) => (
                        <form.Field key={mod} name={mod}>
                          {(field) => (
                            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-medium dark:bg-secondary/50">
                              <span className="uppercase">{mod}</span>
                              <Switch
                                size="sm"
                                checked={field.state.value}
                                onCheckedChange={field.handleChange}
                              />
                            </label>
                          )}
                        </form.Field>
                      ))}
                    </div>
                  </div>
                ) : null
              }
            </form.Subscribe>

            <form.Subscribe
              selector={(s) => ({
                onboardKind: s.values.onboardKind,
                usageCode: s.values.usageCode,
              })}
            >
              {({ onboardKind, usageCode }) => {
                const removesLastLeftClick =
                  activeCurrentlyLeftClick &&
                  !anotherButtonHasLeftClick &&
                  !(onboardKind === 'mouseButton' && usageCode === 1)
                return removesLastLeftClick ? (
                  <p className="rounded-lg border border-destructive/35 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                    Assign Left Click (Btn 1) to another button before unbinding this one.
                  </p>
                ) : null
              }}
            </form.Subscribe>
          </>
        ) : remapMode === 'persistent' && device.supportsPersistentRemap ? (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <form.Field name="kind">
                {(field) => (
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="button-action-type"
                      className="text-[11px] text-muted-foreground"
                    >
                      Action Type
                    </Label>
                    <Select
                      value={field.state.value}
                      onValueChange={(v) => {
                        if (!isPersistentActionKind(v)) return
                        field.handleChange(v)
                        if (v === 'keyboard') form.setFieldValue('usageCode', 0x06)
                        if (v === 'mouseButton') form.setFieldValue('usageCode', 3)
                        if (v === 'consumerControl') form.setFieldValue('usageCode', 0x00cd)
                        if (v === 'empty') form.setFieldValue('usageCode', 0)
                      }}
                    >
                      <SelectTrigger
                        id="button-action-type"
                        className="h-8 w-full bg-card text-xs dark:bg-secondary/60"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="keyboard">Keyboard Key</SelectItem>
                        <SelectItem value="mouseButton">Mouse Button</SelectItem>
                        <SelectItem value="consumerControl">Media Control</SelectItem>
                        <SelectItem value="empty">Disabled</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </form.Field>

              <form.Field name="host">
                {(field) => (
                  <div className="space-y-1.5">
                    <Label htmlFor="button-host-slot" className="text-[11px] text-muted-foreground">
                      Host Slot
                    </Label>
                    <Select
                      value={String(field.state.value)}
                      onValueChange={(v) => field.handleChange(Number(v))}
                    >
                      <SelectTrigger
                        id="button-host-slot"
                        className="h-8 w-full bg-card text-xs dark:bg-secondary/60"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="0">Host 1</SelectItem>
                        <SelectItem value="1">Host 2</SelectItem>
                        <SelectItem value="2">Host 3</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </form.Field>
            </div>

            <form.Subscribe selector={(s) => s.values.kind}>
              {(kind) =>
                kind !== 'empty' ? (
                  <form.Field name="usageCode">
                    {(field) => {
                      const options =
                        kind === 'keyboard'
                          ? HID_KEYBOARD_USAGES
                          : kind === 'mouseButton'
                            ? HID_MOUSE_BUTTONS
                            : HID_CONSUMER_USAGES
                      return (
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="button-usage-code"
                            className="text-[11px] text-muted-foreground"
                          >
                            {kind === 'keyboard'
                              ? 'HID Key Usage'
                              : kind === 'mouseButton'
                                ? 'Mouse Button'
                                : 'Media Usage'}
                          </Label>
                          <Select
                            value={String(field.state.value)}
                            onValueChange={(v) => field.handleChange(Number(v))}
                          >
                            <SelectTrigger
                              id="button-usage-code"
                              className="h-8 w-full bg-card font-mono text-xs dark:bg-secondary/60"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="max-h-56">
                              {options.map((opt) => (
                                <SelectItem
                                  key={opt.code}
                                  value={String(opt.code)}
                                  className="font-mono text-xs"
                                >
                                  {opt.label} (0x{opt.code.toString(16).padStart(2, '0')})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    }}
                  </form.Field>
                ) : null
              }
            </form.Subscribe>

            <form.Subscribe selector={(s) => s.values.kind}>
              {(kind) =>
                kind === 'keyboard' ? (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Modifiers
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['ctrl', 'shift', 'alt', 'meta'] as const).map((mod) => (
                        <form.Field key={mod} name={mod}>
                          {(field) => (
                            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-medium dark:bg-secondary/50">
                              <span className="uppercase">{mod}</span>
                              <Switch
                                size="sm"
                                checked={field.state.value}
                                onCheckedChange={field.handleChange}
                              />
                            </label>
                          )}
                        </form.Field>
                      ))}
                    </div>
                  </div>
                ) : null
              }
            </form.Subscribe>
          </>
        ) : (
          <form.Field name="targetCid">
            {(field) => (
              <div className="space-y-1.5">
                <Label htmlFor="button-target-cid" className="text-[11px] text-muted-foreground">
                  Target Control ID (0x1B04)
                </Label>
                <Select
                  value={String(field.state.value)}
                  onValueChange={(v) => field.handleChange(Number(v))}
                >
                  <SelectTrigger
                    id="button-target-cid"
                    className="h-8 w-full bg-card text-xs dark:bg-secondary/60"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Default (No Remap)</SelectItem>
                    {device.buttons.map((b) => (
                      <SelectItem key={b.cid} value={String(b.cid)}>
                        {b.name} (0x{b.cid.toString(16).padStart(4, '0')})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </form.Field>
        )}

        <form.Subscribe
          selector={(s) => ({
            onboardKind: s.values.onboardKind,
            usageCode: s.values.usageCode,
          })}
        >
          {({ onboardKind, usageCode }) => {
            const canReset =
              activeButton !== null && (isOnboardButtons || device.supportsPersistentRemap)
            const blocksLeftClick =
              isOnboardButtons &&
              activeCurrentlyLeftClick &&
              !anotherButtonHasLeftClick &&
              !(onboardKind === 'mouseButton' && usageCode === 1)
            const isBusy = applyMapping.isPending || resetMapping.isPending

            return (
              <div className={`grid gap-2 pt-1 ${canReset ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {canReset && activeButton && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() =>
                      resetMapping.mutate({
                        deviceId: device.id,
                        cid: activeButton.cid,
                        host: form.getFieldValue('host'),
                        buttonIndex: activeButton.onboardBinding?.buttonIndex,
                      })
                    }
                    className="h-9 rounded-xl border-border bg-card text-xs font-medium text-foreground hover:bg-accent dark:bg-secondary/70 dark:hover:bg-secondary"
                  >
                    Reset Default
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={isBusy || blocksLeftClick}
                  className="h-9 rounded-xl bg-primary text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90"
                >
                  {applyMapping.isPending ? 'Writing…' : 'Write Mapping'}
                </Button>
              </div>
            )
          }}
        </form.Subscribe>
      </form>
    </div>
  )
}
