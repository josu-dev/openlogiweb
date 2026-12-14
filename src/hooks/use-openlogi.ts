import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'

import { openLogiManager } from '#/lib/hidpp/manager'
import { HidppOpenError } from '#/lib/hidpp/transport'
import type {
  ApplyButtonMappingPayload,
  ApplyDpiPayload,
  ApplyRgbPayload,
  ApplyRgbPowerPayload,
  OpenLogiDevice,
  PacketLogEntry,
} from '#/lib/hidpp/types'

export type StudioMode = 'live' | 'emulate'

export const liveDevicesQueryKey = ['openlogi', 'devices', 'live'] as const
export const demoDevicesQueryKey = ['openlogi', 'devices', 'emulate'] as const

const EMPTY_PACKETS: PacketLogEntry[] = []

export function useOpenLogiDevices(mode: StudioMode) {
  return useQuery({
    queryKey: mode === 'live' ? liveDevicesQueryKey : demoDevicesQueryKey,
    queryFn: () =>
      mode === 'live' ? openLogiManager.listLiveDevices() : openLogiManager.listDemoDevices(),
    staleTime: Infinity,
  })
}

export function useReconnectAuthorizedWebHid() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => openLogiManager.reconnectAuthorizedDevices(),
    onSuccess: (devices) => {
      queryClient.setQueryData(liveDevicesQueryKey, devices)
    },
  })
}

export function usePacketLogs(): PacketLogEntry[] {
  return useSyncExternalStore(
    (cb) => openLogiManager.subscribePackets(cb),
    () => openLogiManager.getPacketLogs(),
    () => EMPTY_PACKETS,
  )
}

export function useConnectWebHid(options?: { onOpenError?: (error: HidppOpenError) => void }) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => openLogiManager.requestAndConnectDevice(),
    onSuccess: async (result) => {
      if (result.status === 'cancelled') {
        return
      }
      await queryClient.invalidateQueries({ queryKey: liveDevicesQueryKey })
      if (result.status === 'connected') {
        toast.success(`Connected ${result.devices.map((d) => d.name).join(', ')} via WebHID`)
      } else {
        toast.info('No HID++ 2.0 Logitech device responded on that collection.')
      }
    },
    onError: (err: Error) => {
      if (err instanceof HidppOpenError && options?.onOpenError) {
        options.onOpenError(err)
        return
      }
      toast.error(err.message || 'Failed to connect Logitech device')
    },
  })
}

export function useReconnectDevice(options?: { onOpenError?: (error: HidppOpenError) => void }) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (device: Pick<OpenLogiDevice, 'id' | 'isDemo' | 'name'>) =>
      openLogiManager.reconnectDevice(device.id),
    onSuccess: (result, vars) => {
      const key = vars.isDemo ? demoDevicesQueryKey : liveDevicesQueryKey
      queryClient.setQueryData(key, result.devices)
      toast.success(
        vars.isDemo
          ? `Refreshed ${result.device.name}`
          : `Reconnected ${result.device.name} via WebHID`,
      )
    },
    onError: async (err: Error, vars) => {
      if (!vars.isDemo) {
        await queryClient.invalidateQueries({ queryKey: liveDevicesQueryKey })
      }
      if (err instanceof HidppOpenError && options?.onOpenError) {
        options.onOpenError(err)
        return
      }
      toast.error(err.message || `Failed to reconnect ${vars.name}`)
    },
  })
}

export function useRemoveDevice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (device: Pick<OpenLogiDevice, 'id' | 'isDemo' | 'name'>) =>
      openLogiManager.removeDevice(device.id),
    onSuccess: (devices, vars) => {
      const key = vars.isDemo ? demoDevicesQueryKey : liveDevicesQueryKey
      queryClient.setQueryData(key, devices)
      toast.success(`Removed ${vars.name}`)
    },
    onError: (err: Error, vars) => {
      toast.error(err.message || `Failed to remove ${vars.name}`)
    },
  })
}

export function useRestoreDemoDevices() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => openLogiManager.restoreDemoDevices(),
    onSuccess: (devices) => {
      queryClient.setQueryData(demoDevicesQueryKey, devices)
      toast.success('Restored Virtual Lab devices')
    },
  })
}

function patchDeviceInCache(
  queryClient: ReturnType<typeof useQueryClient>,
  updated: OpenLogiDevice,
) {
  const key = updated.isDemo ? demoDevicesQueryKey : liveDevicesQueryKey
  queryClient.setQueryData<OpenLogiDevice[]>(key, (prev) =>
    prev ? prev.map((d) => (d.id === updated.id ? updated : d)) : [updated],
  )
}

export function useApplyDpi() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ApplyDpiPayload) => openLogiManager.applyDpi(payload),
    onSuccess: (updated) => {
      patchDeviceInCache(queryClient, updated)
      const label = updated.dpi?.independentXY
        ? `${updated.dpi.currentX} × ${updated.dpi.currentY} DPI`
        : `${updated.dpi?.currentX} DPI`
      toast.success(`Applied ${label} to ${updated.name}`)
    },
    onError: (err: Error) => {
      toast.error(`DPI write failed: ${err.message}`)
    },
  })
}

export function useApplyRgb() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ApplyRgbPayload) => openLogiManager.applyRgb(payload),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      if (vars.effect === 'disabled') {
        toast.success(
          vars.persistToFlash
            ? 'Turned off zone lighting (saved to EEPROM)'
            : 'Turned off zone lighting (RAM preview)',
        )
        return
      }
      toast.success(
        vars.persistToFlash
          ? `Saved ${vars.effect} lighting (${vars.colorHex}) to device EEPROM`
          : `Applied live ${vars.effect} preview (${vars.colorHex}) to RAM`,
      )
    },
    onError: (err: Error) => {
      toast.error(`RGB write failed: ${err.message}`)
    },
  })
}

export function useSetRgbPower() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ApplyRgbPowerPayload) => openLogiManager.setRgbPower(payload),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      const target = vars.persistToFlash ? 'saved to EEPROM' : 'RAM only'
      toast.success(
        vars.enabled ? `Turned on RGB lighting (${target})` : `Turned off RGB lighting (${target})`,
      )
    },
    onError: (err: Error) => {
      toast.error(`RGB power toggle failed: ${err.message}`)
    },
  })
}

export function useApplyButtonMapping() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ApplyButtonMappingPayload) => openLogiManager.applyButtonMapping(payload),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      toast.success(
        vars.mode === 'onboard'
          ? 'Saved button binding to mouse onboard profile (0x8100)'
          : vars.mode === 'persistent'
            ? `Flashed persistent remap for 0x${vars.cid.toString(16).toUpperCase()} to device memory`
            : `Updated hardware CID remap for 0x${vars.cid.toString(16).toUpperCase()}`,
      )
    },
    onError: (err: Error) => {
      toast.error(`Button remap failed: ${err.message}`)
    },
  })
}

export function useResetButtonMapping() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      deviceId,
      cid,
      host,
      buttonIndex,
    }: {
      deviceId: string
      cid: number
      host?: number
      buttonIndex?: number
    }) => openLogiManager.resetButtonMapping(deviceId, cid, host, buttonIndex),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      toast.success(
        vars.buttonIndex !== undefined
          ? `Restored button ${vars.buttonIndex + 1} to factory ROM default`
          : `Reset control 0x${vars.cid.toString(16).toUpperCase()} to factory default`,
      )
    },
    onError: (err: Error) => {
      toast.error(`Reset failed: ${err.message}`)
    },
  })
}

export function useSetReportRate() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ deviceId, hz }: { deviceId: string; hz: number }) =>
      openLogiManager.setReportRate(deviceId, hz),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      toast.success(`Polling rate set to ${vars.hz} Hz`)
    },
    onError: (err: Error) => {
      toast.error(`Report rate write failed: ${err.message}`)
    },
  })
}

export function useSetOnboardProfile() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      deviceId,
      mode,
      activeProfile,
    }: {
      deviceId: string
      mode: 'onboard' | 'host'
      activeProfile?: number
    }) => openLogiManager.setOnboardProfile(deviceId, mode, activeProfile),
    onSuccess: (updated, vars) => {
      patchDeviceInCache(queryClient, updated)
      toast.success(
        vars.mode === 'onboard'
          ? `Switched to Onboard Mode${vars.activeProfile ? ` (Profile ${vars.activeProfile})` : ''}`
          : 'Switched device to Host Mode',
      )
    },
    onError: (err: Error) => {
      toast.error(`Onboard mode switch failed: ${err.message}`)
    },
  })
}
