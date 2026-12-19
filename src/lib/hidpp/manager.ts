import {
  DEFAULT_SW_ID,
  DIRECT_DEVICE_INDEX,
  KNOWN_GAMING_PIDS,
  LONG_REPORT_ID,
  RECEIVER_PIDS,
  SHORT_REPORT_ID,
  WEBHID_FILTERS,
} from './constants'
import { createDemoDevices } from './demo'
import {
  claimRgbEffectsSwControl,
  encodeOnboardButtonBinding,
  enumerateFeatures,
  hexToRgb,
  pingHidpp20,
  readBattery,
  readButtons,
  readDeviceInfo,
  readDeviceNameAndType,
  readDpiState,
  readOnboardButtons,
  readOnboardState,
  readReceiverSlotBounds,
  readReportRate,
  readRgbState,
  resetOnboardButtonBinding,
  resetPersistentButtonAction,
  writeCidHardwareRemap,
  writeDpi,
  writeOnboardButtonBinding,
  writeOnboardMode,
  writeOnboardProfile,
  writePersistentButtonAction,
  writeReportRate,
  writeRgbEffect,
} from './features'
import { HidppTransport, isWebHidSupported, supportsHidppLongReports } from './transport'
import type {
  ApplyButtonMappingPayload,
  ApplyDpiPayload,
  ApplyRgbPayload,
  ApplyRgbPowerPayload,
  OpenLogiDevice,
  PacketLogEntry,
  RgbEffectKind,
  RgbZoneState,
  TransportKind,
} from './types'

interface LiveDeviceBinding {
  transport: HidppTransport
  device: OpenLogiDevice
}

export type ConnectWebHidResult =
  | { status: 'cancelled'; devices: [] }
  | { status: 'connected'; devices: OpenLogiDevice[] }
  | { status: 'no-response'; devices: [] }

const MAX_PACKET_LOGS = 120

function normalizeDeviceName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^logitech\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function hasPeripheralCapabilities(device: {
  dpi?: unknown
  rgb?: unknown
  battery?: unknown
  reportRate?: unknown
  onboard?: unknown
  buttons: unknown[]
}): boolean {
  return Boolean(
    device.dpi ||
    device.rgb ||
    device.battery ||
    device.reportRate ||
    device.onboard ||
    device.buttons.length > 0,
  )
}

function scoreDeviceBinding(device: OpenLogiDevice): number {
  let score = 0
  if (device.unitId) score += 100
  if (device.dpi) score += 20
  if (device.rgb) score += 10
  if (device.battery) score += 10
  if (device.buttons.length > 0) score += 10
  if (device.reportRate) score += 5
  if (device.onboard) score += 5
  if (device.transport.startsWith('receiver-')) score += 15
  score += Math.min(device.features.length, 30)
  return score
}

class OpenLogiManager {
  private readonly liveBindings = new Map<string, LiveDeviceBinding>()
  private readonly dismissedLiveIds = new Set<string>()
  private readonly demoDevices = new Map<string, OpenLogiDevice>()
  private readonly demoCatalogCount: number
  private packetLogs: PacketLogEntry[] = []
  private readonly packetListeners = new Set<() => void>()
  private probeQueue: Promise<unknown> = Promise.resolve()
  private reconnectInFlight: Promise<OpenLogiDevice[]> | null = null

  constructor() {
    const initialDemos = createDemoDevices()
    this.demoCatalogCount = initialDemos.length
    for (const dev of initialDemos) {
      this.demoDevices.set(dev.id, dev)
    }
  }

  getDemoCatalogCount(): number {
    return this.demoCatalogCount
  }

  getPacketLogs(): PacketLogEntry[] {
    return this.packetLogs
  }

  clearPacketLogs(): void {
    this.packetLogs = []
    this.notifyPacketListeners()
  }

  subscribePackets(listener: () => void): () => void {
    this.packetListeners.add(listener)
    return () => {
      this.packetListeners.delete(listener)
    }
  }

  private pushPacket(entry: PacketLogEntry): void {
    this.packetLogs = [entry, ...this.packetLogs].slice(0, MAX_PACKET_LOGS)
    this.notifyPacketListeners()
  }

  private notifyPacketListeners(): void {
    for (const fn of this.packetListeners) fn()
  }

  private emitDemoExchange(
    deviceId: string,
    deviceIndex: number,
    featureIndex: number,
    fnId: number,
    txParams: number[],
    summary: string,
  ): void {
    const isLong = txParams.length > 3
    const reportId = isLong ? LONG_REPORT_ID : SHORT_REPORT_ID
    const txLen = isLong ? 20 : 7
    const tx = Array.from<number>({ length: txLen }).fill(0)
    tx[0] = reportId
    tx[1] = deviceIndex & 0xff
    tx[2] = featureIndex & 0xff
    tx[3] = ((fnId & 0x0f) << 4) | DEFAULT_SW_ID
    for (let i = 0; i < Math.min(txParams.length, txLen - 4); i++) {
      tx[4 + i] = txParams[i] & 0xff
    }

    const now = Date.now()
    this.pushPacket({
      id: `${now}-${Math.random().toString(36).slice(2, 7)}-tx`,
      timestamp: now,
      direction: 'tx',
      deviceId,
      reportId,
      bytes: tx,
      summary,
    })

    const rx = [...tx]
    this.pushPacket({
      id: `${now + 2}-${Math.random().toString(36).slice(2, 7)}-rx`,
      timestamp: now + 2,
      direction: 'rx',
      deviceId,
      reportId,
      bytes: rx,
      summary: `ACK · ${summary}`,
    })
  }

  async listLiveDevices(): Promise<OpenLogiDevice[]> {
    return Array.from(this.liveBindings.values()).map((b) => structuredClone(b.device))
  }

  async listDemoDevices(): Promise<OpenLogiDevice[]> {
    return Array.from(this.demoDevices.values()).map((d) => structuredClone(d))
  }

  private enqueueProbe<T>(task: () => Promise<T>): Promise<T> {
    const next = this.probeQueue.then(task, task)
    this.probeQueue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  private findTransportForHidDevice(hidDevice: HIDDevice): HidppTransport | undefined {
    for (const binding of this.liveBindings.values()) {
      if (binding.transport.device === hidDevice) {
        return binding.transport
      }
    }
    return undefined
  }

  private async releaseTransportIfUnused(transport: HidppTransport): Promise<void> {
    let stillUsedByBinding = false
    let otherUsesSameHidDevice = false
    for (const binding of this.liveBindings.values()) {
      if (binding.transport === transport) {
        stillUsedByBinding = true
        break
      }
      if (binding.transport.device === transport.device) {
        otherUsesSameHidDevice = true
      }
    }
    if (!stillUsedByBinding) {
      await transport.close(!otherUsesSameHidDevice).catch(() => undefined)
    }
  }

  async reconnectAuthorizedDevices(): Promise<OpenLogiDevice[]> {
    if (!isWebHidSupported()) return this.listLiveDevices()
    if (this.reconnectInFlight) return this.reconnectInFlight

    const run = this.enqueueProbe(async () => {
      const authorized = (await navigator.hid.getDevices()).filter(
        (d) => d.vendorId === 0x046d && supportsHidppLongReports(d),
      )
      // Probe known receivers (e.g. 0xC547) BEFORE Linux hid-logitech-dj child nodes (e.g. 0x4093)
      // so receiver routes win deduplication immediately.
      authorized.sort((a, b) => {
        const aRec = RECEIVER_PIDS[a.productId] ? 0 : 1
        const bRec = RECEIVER_PIDS[b.productId] ? 0 : 1
        return aRec - bRec
      })
      for (const hidDevice of authorized) {
        try {
          await this.probeHidDevice(hidDevice, { skipDismissed: true })
        } catch {
          // Ignore sleeping or non-HID++ previously authorized collections during auto-reconnect
        }
      }
      return this.listLiveDevices()
    }).finally(() => {
      if (this.reconnectInFlight === run) {
        this.reconnectInFlight = null
      }
    })

    this.reconnectInFlight = run
    return run
  }

  private findDuplicateLiveBinding(candidate: {
    hidDevice: HIDDevice
    unitId?: string
    name: string
    deviceIndex: number
    isReceiver: boolean
  }): [string, LiveDeviceBinding] | undefined {
    const candidateNorm = normalizeDeviceName(candidate.name)

    for (const entry of this.liveBindings.entries()) {
      const binding = entry[1]
      const existing = binding.device

      // 1. Primary hardware deduplication: 4-byte 0x0003 unitId (exact physical device match)
      if (candidate.unitId && existing.unitId && candidate.unitId === existing.unitId) {
        return entry
      }

      // 2. Same OS WebHID handle + same HID++ slot index (prevents duplicate cards on re-probe)
      if (
        binding.transport.device === candidate.hidDevice &&
        existing.deviceIndex === candidate.deviceIndex
      ) {
        return entry
      }

      // 3. Fallback when 0x0003 unitId is unavailable on either side:
      //    match receiver <-> Linux hid-logitech-dj child node by normalized name + slot
      //    (never merges two distinct physical receivers without unitIds)
      if (!candidate.unitId || !existing.unitId) {
        const existingIsReceiver = existing.transport.startsWith('receiver-')
        if (existingIsReceiver === candidate.isReceiver) continue

        if (normalizeDeviceName(existing.name) !== candidateNorm) continue

        const nonReceiverIndex = existingIsReceiver ? candidate.deviceIndex : existing.deviceIndex
        if (
          existing.deviceIndex === candidate.deviceIndex ||
          nonReceiverIndex === DIRECT_DEVICE_INDEX
        ) {
          return entry
        }
      }
    }
    return undefined
  }

  async requestAndConnectDevice(): Promise<ConnectWebHidResult> {
    if (!isWebHidSupported()) {
      throw new Error(
        'WebHID is not available in this browser. Use a Chromium-based browser (Chrome, Edge, Brave, Arc) over HTTPS.',
      )
    }

    // Must run directly inside user gesture activation before awaiting probeQueue
    let picked: HIDDevice[]
    try {
      picked = await navigator.hid.requestDevice({ filters: WEBHID_FILTERS })
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled', devices: [] }
      }
      throw err
    }

    if (picked.length === 0) {
      return { status: 'cancelled', devices: [] }
    }

    const sorted = [...picked].toSorted((a, b) => {
      const aRec = RECEIVER_PIDS[a.productId] ? 0 : 1
      const bRec = RECEIVER_PIDS[b.productId] ? 0 : 1
      return aRec - bRec
    })

    const discovered = await this.enqueueProbe(async () => {
      const found: OpenLogiDevice[] = []
      for (const hidDevice of sorted) {
        const devices = await this.probeHidDevice(hidDevice)
        for (const dev of devices) {
          this.dismissedLiveIds.delete(dev.id)
        }
        found.push(...devices)
      }
      return found
    })

    if (discovered.length === 0) {
      return { status: 'no-response', devices: [] }
    }

    return { status: 'connected', devices: discovered }
  }

  async removeDevice(deviceId: string): Promise<OpenLogiDevice[]> {
    if (this.demoDevices.has(deviceId)) {
      this.demoDevices.delete(deviceId)
      return this.listDemoDevices()
    }

    return this.enqueueProbe(async () => {
      const binding = this.liveBindings.get(deviceId)
      if (!binding) {
        return this.listLiveDevices()
      }

      const hidDevice = binding.transport.device
      this.liveBindings.delete(deviceId)
      this.dismissedLiveIds.add(deviceId)

      let otherUsesSameHidDevice = false
      for (const other of this.liveBindings.values()) {
        if (other.transport.device === hidDevice) {
          otherUsesSameHidDevice = true
          break
        }
      }

      await this.releaseTransportIfUnused(binding.transport)

      if (!otherUsesSameHidDevice && typeof hidDevice.forget === 'function') {
        await hidDevice.forget().catch(() => undefined)
      }

      return this.listLiveDevices()
    })
  }

  async restoreDemoDevices(): Promise<OpenLogiDevice[]> {
    this.demoDevices.clear()
    for (const dev of createDemoDevices()) {
      this.demoDevices.set(dev.id, dev)
    }
    return this.listDemoDevices()
  }

  async reconnectDevice(
    deviceId: string,
  ): Promise<{ device: OpenLogiDevice; devices: OpenLogiDevice[] }> {
    const existingDemo = this.demoDevices.get(deviceId)
    if (existingDemo) {
      const baseline = createDemoDevices().find((d) => d.id === deviceId) ?? existingDemo
      const refreshed = structuredClone(baseline)
      this.demoDevices.set(deviceId, refreshed)
      this.emitDemoExchange(
        refreshed.id,
        refreshed.deviceIndex,
        0,
        1,
        [0, 0, 0xaa],
        'Root::ping(reconnect)',
      )
      return {
        device: structuredClone(refreshed),
        devices: await this.listDemoDevices(),
      }
    }

    return this.enqueueProbe(async () => {
      const binding = this.liveBindings.get(deviceId)
      if (!binding) {
        throw new Error('Device is no longer connected')
      }

      const prevDevice = structuredClone(binding.device)
      const prevHidDevice = binding.transport.device
      this.dismissedLiveIds.delete(deviceId)

      // Detach and fully close every binding sharing this OS WebHID handle so we get a clean reopen
      const transportsToClose = new Set<HidppTransport>()
      for (const [key, entry] of this.liveBindings.entries()) {
        if (entry.transport.device === prevHidDevice) {
          this.liveBindings.delete(key)
          transportsToClose.add(entry.transport)
        }
      }
      for (const transport of transportsToClose) {
        await transport.close(true).catch(() => undefined)
      }

      // If the device/receiver was physically replugged, prefer the freshly authorized handle
      let targets: HIDDevice[] = [prevHidDevice]
      if (isWebHidSupported()) {
        const authorized = await navigator.hid.getDevices()
        if (!authorized.includes(prevHidDevice)) {
          const matching = authorized.filter(
            (d) =>
              d.vendorId === 0x046d &&
              d.productId === prevHidDevice.productId &&
              supportsHidppLongReports(d),
          )
          if (matching.length > 0) {
            targets = matching
          }
        }
      }

      const discovered: OpenLogiDevice[] = []
      for (const target of targets) {
        const found = await this.probeHidDevice(target, { skipDismissed: true })
        discovered.push(...found)
      }

      const refreshed =
        discovered.find((d) => d.id === prevDevice.id) ??
        (prevDevice.unitId ? discovered.find((d) => d.unitId === prevDevice.unitId) : undefined) ??
        discovered.find(
          (d) => d.productId === prevDevice.productId && d.deviceIndex === prevDevice.deviceIndex,
        ) ??
        discovered[0]

      if (!refreshed) {
        throw new Error(
          `Could not reconnect to ${prevDevice.name}. Wake or replug the device, then try again.`,
        )
      }

      return {
        device: structuredClone(refreshed),
        devices: await this.listLiveDevices(),
      }
    })
  }

  private async probeHidDevice(
    hidDevice: HIDDevice,
    options?: { skipDismissed?: boolean },
  ): Promise<OpenLogiDevice[]> {
    if (!supportsHidppLongReports(hidDevice)) {
      return []
    }

    const receiverMeta = RECEIVER_PIDS[hidDevice.productId]
    const baseLogId = `hid-${hidDevice.productId.toString(16)}`
    const existingTransport = this.findTransportForHidDevice(hidDevice)
    const transport =
      existingTransport ??
      new HidppTransport(hidDevice, {
        logId: baseLogId,
        onPacket: (entry) => this.pushPacket(entry),
      })

    if (!existingTransport) {
      await transport.open()
    }

    const receiverBounds = receiverMeta
      ? await readReceiverSlotBounds(transport, receiverMeta.brand)
      : undefined
    const effectiveMaxSlots = receiverMeta ? (receiverBounds?.maxSlots ?? receiverMeta.slots) : 0
    const expectedPairings = receiverBounds?.pairingCount

    const candidateIndices = receiverMeta
      ? expectedPairings === 0
        ? []
        : Array.from({ length: effectiveMaxSlots }, (_, idx) => idx + 1)
      : [DIRECT_DEVICE_INDEX, 1, 2, 3, 4, 5, 6]

    const found: OpenLogiDevice[] = []
    const seenIndices = new Set<number>()
    const sleepingSlots: number[] = []
    let matchedReceiverDevices = 0

    const shouldStopProbing = (): boolean =>
      !receiverMeta ||
      (expectedPairings !== undefined && matchedReceiverDevices >= expectedPairings)

    for (const candidateIndex of candidateIndices) {
      const ping = await pingHidpp20(transport, candidateIndex, {
        timeoutMs: 400,
        matchAnyDeviceIndex: !receiverMeta,
      })
      if (ping.status === 'asleep') {
        sleepingSlots.push(ping.slot)
        continue
      }
      if (ping.status !== 'ok') continue

      const deviceIndex = ping.resolvedIndex
      if (seenIndices.has(deviceIndex)) continue
      seenIndices.add(deviceIndex)
      const protocolVersion = ping.version

      const features = await enumerateFeatures(transport, deviceIndex)
      const identity = await readDeviceNameAndType(transport, deviceIndex, features)
      // Skip receiver hardware entries themselves (0x0005 DeviceType 7 = Receiver)
      if (identity.isReceiver) {
        continue
      }

      const [deviceInfo, battery, dpi, rgb, buttonInfo, onboard, reportRate] = await Promise.all([
        readDeviceInfo(transport, deviceIndex, features),
        readBattery(transport, deviceIndex, features),
        readDpiState(transport, deviceIndex, features),
        readRgbState(transport, deviceIndex, features),
        readButtons(transport, deviceIndex, features),
        readOnboardState(transport, deviceIndex, features),
        readReportRate(transport, deviceIndex, features),
      ])
      const unitId = deviceInfo.unitId

      const resolvedButtons =
        buttonInfo.buttons.length > 0
          ? buttonInfo.buttons
          : onboard?.supportsButtonWrite
            ? await readOnboardButtons(transport, deviceIndex, features, onboard)
            : []

      const hasCapabilities = hasPeripheralCapabilities({
        dpi,
        rgb,
        battery,
        reportRate,
        onboard,
        buttons: resolvedButtons,
      })

      // Skip phantom/ghost receiver slots (e.g. receiver stubs or empty slots with no
      // peripheral identity and no capabilities, which would otherwise show as "USB Receiver")
      if (
        receiverMeta &&
        (features.length <= 1 || (!hasCapabilities && identity.kind === 'other'))
      ) {
        continue
      }

      if (receiverMeta) {
        matchedReceiverDevices += 1
      }

      const transportKind: TransportKind = receiverMeta
        ? receiverMeta.brand === 'Bolt'
          ? 'receiver-bolt'
          : receiverMeta.brand === 'Lightspeed'
            ? 'receiver-lightspeed'
            : 'receiver-unifying'
        : hidDevice.collections.some((c) => c.usagePage === 0xff43 && c.usage === 0x0202)
          ? 'bluetooth'
          : 'usb'

      const matchedKnownModelId = deviceInfo.modelIds.find((pid) => pid in KNOWN_GAMING_PIDS)
      const resolvedProductId = matchedKnownModelId ?? deviceInfo.modelId ?? hidDevice.productId
      const knownPid =
        matchedKnownModelId !== undefined
          ? KNOWN_GAMING_PIDS[matchedKnownModelId]
          : KNOWN_GAMING_PIDS[hidDevice.productId]
      const resolvedName =
        identity.name ||
        knownPid?.name ||
        hidDevice.productName ||
        `Logitech Device (0x${resolvedProductId.toString(16)})`

      const resolvedKind = identity.kind !== 'other' ? identity.kind : (knownPid?.kind ?? 'other')

      const id = unitId
        ? `hid-unit-${unitId}`
        : `hid-${resolvedProductId.toString(16)}-slot-${deviceIndex}`

      if (options?.skipDismissed && this.dismissedLiveIds.has(id)) {
        if (shouldStopProbing()) break
        continue
      }

      const openLogiDevice: OpenLogiDevice = {
        id,
        unitId,
        name: resolvedName,
        kind: resolvedKind,
        transport: transportKind,
        isDemo: false,
        productId: resolvedProductId,
        modelIds: deviceInfo.modelIds.length > 0 ? deviceInfo.modelIds : undefined,
        receiverProductId: receiverMeta ? hidDevice.productId : undefined,
        deviceIndex,
        protocolVersion,
        receiverName: receiverMeta?.name,
        battery,
        features,
        dpi,
        rgb,
        buttons: resolvedButtons,
        supportsPersistentRemap: buttonInfo.supportsPersistentRemap,
        onboard,
        reportRate,
      }

      // Deduplicate same physical device opened via both receiver (0xC547) & Linux DJ child (0x4093),
      // or re-probed on the same WebHID handle
      const dup = this.findDuplicateLiveBinding({
        hidDevice,
        unitId,
        name: resolvedName,
        deviceIndex,
        isReceiver: transportKind.startsWith('receiver-'),
      })

      if (dup) {
        const [dupKey, dupBinding] = dup
        const sameHidDevice = dupBinding.transport.device === transport.device
        const existingScore = scoreDeviceBinding(dupBinding.device)
        const incomingScore = scoreDeviceBinding(openLogiDevice)

        if (sameHidDevice ? incomingScore < existingScore : existingScore >= incomingScore) {
          // Keep existing preferred/richer binding (e.g. receiver route beats Linux DJ child)
          found.push(structuredClone(dupBinding.device))
          if (shouldStopProbing()) break
          continue
        }

        // Replace older / child route with preferred binding
        this.liveBindings.delete(dupKey)
        this.liveBindings.set(id, { transport, device: openLogiDevice })
        if (dupBinding.transport !== transport) {
          await this.releaseTransportIfUnused(dupBinding.transport)
        }
        found.push(structuredClone(openLogiDevice))
        if (shouldStopProbing()) break
        continue
      }

      this.liveBindings.set(id, { transport, device: openLogiDevice })
      found.push(structuredClone(openLogiDevice))

      // Stop once we've probed a non-receiver handle or accounted for every paired slot on the receiver
      if (shouldStopProbing()) break
    }

    if (!existingTransport) {
      await this.releaseTransportIfUnused(transport)
    }

    if (found.length === 0) {
      if (sleepingSlots.length > 0) {
        throw new Error(
          `Logitech receiver responded, but your paired device (slot ${sleepingSlots[0]}) is asleep or powered off (HID++ 0x08). Move or click your mouse to wake it up, then click Connect again.`,
        )
      }
    }

    return found
  }

  async applyDpi(payload: ApplyDpiPayload): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(payload.deviceId)
    if (live) {
      await writeDpi(
        live.transport,
        live.device.deviceIndex,
        live.device.features,
        payload.dpiX,
        payload.dpiY,
        payload.lod,
      )
      if (live.device.dpi) {
        live.device.dpi = {
          ...live.device.dpi,
          currentX: payload.dpiX,
          currentY: live.device.dpi.independentXY ? payload.dpiY : payload.dpiX,
          lod: payload.lod ?? live.device.dpi.lod,
        }
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(payload.deviceId)
    if (!demo || !demo.dpi) {
      throw new Error('Device not found or DPI feature unavailable')
    }

    const feat = demo.features.find((f) => f.id === demo.dpi?.featureId)
    const lodByte = payload.lod === 'low' ? 1 : payload.lod === 'high' ? 3 : 2
    const txParams =
      demo.dpi.featureId === 0x2202
        ? [
            0,
            (payload.dpiX >> 8) & 0xff,
            payload.dpiX & 0xff,
            (payload.dpiY >> 8) & 0xff,
            payload.dpiY & 0xff,
            lodByte,
          ]
        : [0, (payload.dpiX >> 8) & 0xff, payload.dpiX & 0xff]

    this.emitDemoExchange(
      demo.id,
      demo.deviceIndex,
      feat?.index ?? 7,
      demo.dpi.featureId === 0x2202 ? 6 : 3,
      txParams,
      `${demo.dpi.featureId === 0x2202 ? 'ExtendedDpi::setSensorDpiParameters' : 'AdjustableDpi::setSensorDpi'}(${payload.dpiX}${demo.dpi.independentXY ? `×${payload.dpiY}` : ''})`,
    )

    demo.dpi = {
      ...demo.dpi,
      currentX: payload.dpiX,
      currentY: demo.dpi.independentXY ? payload.dpiY : payload.dpiX,
      lod: payload.lod ?? demo.dpi.lod,
    }
    return structuredClone(demo)
  }

  private resolveRestoredEffect(zone: RgbZoneState): Exclude<RgbEffectKind, 'disabled'> {
    if (zone.effect !== 'disabled') return zone.effect
    if (zone.lastActiveEffect) return zone.lastActiveEffect
    const firstActive = zone.supportedEffects.find(
      (ef): ef is Exclude<RgbEffectKind, 'disabled'> => ef !== 'disabled',
    )
    return firstActive ?? 'fixed'
  }

  private emitDemoRgbExchange(
    demo: OpenLogiDevice,
    params: {
      zoneIndex: number
      effect: RgbEffectKind
      colorHex: string
      speedMs: number
      brightness: number
      persistToFlash: boolean
    },
  ): void {
    if (!demo.rgb) return
    const feat = demo.features.find((f) => f.id === demo.rgb?.featureId)
    const is8071 = demo.rgb.featureId === 0x8071
    const isOff = params.effect === 'disabled' || params.brightness <= 0
    const effectCode = isOff
      ? 0
      : params.effect === 'fixed'
        ? 1
        : params.effect === 'breathing'
          ? 2
          : params.effect === 'cycling'
            ? 3
            : 4
    const persistenceByte = is8071
      ? params.persistToFlash
        ? 0x03
        : 0x01
      : params.persistToFlash
        ? 0x01
        : 0x00

    let effectParams: number[]
    if (isOff) {
      effectParams = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    } else {
      const [rawR, rawG, rawB] = hexToRgb(params.colorHex)
      const scale = Math.max(0, Math.min(100, params.brightness)) / 100
      const r = Math.round(rawR * scale)
      const g = Math.round(rawG * scale)
      const b = Math.round(rawB * scale)
      const speedHi = (params.speedMs >> 8) & 0xff
      const speedLo = params.speedMs & 0xff
      effectParams =
        params.effect === 'breathing'
          ? is8071
            ? [r, g, b, speedHi, speedLo, params.brightness, 0, 0, 0, 0]
            : [r, g, b, speedHi, speedLo, 0x00, params.brightness, 0, 0, 0]
          : params.effect === 'cycling' || params.effect === 'wave'
            ? [0, 0, 0, 0, 0, speedHi, speedLo, params.brightness, 0, 0]
            : [r, g, b, 0, 0, 0, 0, 0, 0, 0]
    }

    const summaryDetail = isOff ? 'disabled' : `${params.effect}, ${params.colorHex}`
    this.emitDemoExchange(
      demo.id,
      demo.deviceIndex,
      feat?.index ?? 9,
      is8071 ? 1 : 3,
      [params.zoneIndex, effectCode, ...effectParams, persistenceByte],
      `${is8071 ? 'RgbEffects::setRgbClusterEffect' : 'ColorLedEffects::setZoneEffect'}(z=${params.zoneIndex}, ${summaryDetail}, ${params.persistToFlash ? 'EEPROM' : 'RAM'})`,
    )
  }

  async applyRgb(payload: ApplyRgbPayload): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(payload.deviceId)
    if (live) {
      const existingZone = live.device.rgb?.zones.find((z) => z.zoneIndex === payload.zoneIndex)
      await writeRgbEffect(live.transport, live.device.deviceIndex, live.device.features, {
        ...payload,
        effectIndexMap: existingZone?.effectIndexMap,
        supportsNonVolatile: existingZone?.supportsNonVolatile,
      })
      if (live.device.rgb) {
        live.device.rgb.zones = live.device.rgb.zones.map((z) =>
          z.zoneIndex === payload.zoneIndex
            ? {
                ...z,
                effect: payload.effect,
                lastActiveEffect:
                  payload.effect !== 'disabled'
                    ? payload.effect
                    : (z.lastActiveEffect ?? (z.effect !== 'disabled' ? z.effect : 'fixed')),
                colorHex: payload.colorHex,
                speedMs: payload.speedMs,
                brightness: payload.brightness,
              }
            : z,
        )
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(payload.deviceId)
    if (!demo || !demo.rgb) {
      throw new Error('Device not found or RGB feature unavailable')
    }

    this.emitDemoRgbExchange(demo, payload)

    demo.rgb = {
      ...demo.rgb,
      zones: demo.rgb.zones.map((z) =>
        z.zoneIndex === payload.zoneIndex
          ? {
              ...z,
              effect: payload.effect,
              lastActiveEffect:
                payload.effect !== 'disabled'
                  ? payload.effect
                  : (z.lastActiveEffect ?? (z.effect !== 'disabled' ? z.effect : 'fixed')),
              colorHex: payload.colorHex,
              speedMs: payload.speedMs,
              brightness: payload.brightness,
            }
          : z,
      ),
    }

    return structuredClone(demo)
  }

  async setRgbPower(payload: ApplyRgbPowerPayload): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(payload.deviceId)
    if (live) {
      if (!live.device.rgb) {
        throw new Error('Device does not expose 0x8070 or 0x8071 RGB lighting feature')
      }

      // Claim 0x8071 software control once before updating all zones rather than per zone
      await claimRgbEffectsSwControl(live.transport, live.device.deviceIndex, live.device.features)

      const nextZones: RgbZoneState[] = []
      const zones = live.device.rgb.zones
      for (let i = 0; i < zones.length; i++) {
        const zone = zones[i]
        const targetEffect: RgbEffectKind = payload.enabled
          ? this.resolveRestoredEffect(zone)
          : 'disabled'
        const targetBrightness = zone.brightness > 0 ? zone.brightness : 100

        await writeRgbEffect(live.transport, live.device.deviceIndex, live.device.features, {
          zoneIndex: zone.zoneIndex,
          effect: targetEffect,
          colorHex: zone.colorHex,
          speedMs: zone.speedMs,
          brightness: targetBrightness,
          persistToFlash: payload.persistToFlash,
          effectIndexMap: zone.effectIndexMap,
          supportsNonVolatile: zone.supportsNonVolatile,
          skipSwControl: true,
        })

        // Pace multi-zone writes slightly (matches OpenLogi's 8ms FRAME_GAP) so controllers
        // don't drop back-to-back cluster effect reports
        if (i + 1 < zones.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 10))
        }

        nextZones.push({
          ...zone,
          effect: targetEffect,
          lastActiveEffect:
            targetEffect !== 'disabled'
              ? targetEffect
              : (zone.lastActiveEffect ?? (zone.effect !== 'disabled' ? zone.effect : 'fixed')),
          brightness: targetBrightness,
        })
      }

      live.device.rgb = {
        ...live.device.rgb,
        zones: nextZones,
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(payload.deviceId)
    if (!demo || !demo.rgb) {
      throw new Error('Device not found or RGB feature unavailable')
    }

    const nextZones: RgbZoneState[] = []
    for (const zone of demo.rgb.zones) {
      const targetEffect: RgbEffectKind = payload.enabled
        ? this.resolveRestoredEffect(zone)
        : 'disabled'
      const targetBrightness = zone.brightness > 0 ? zone.brightness : 100

      this.emitDemoRgbExchange(demo, {
        zoneIndex: zone.zoneIndex,
        effect: targetEffect,
        colorHex: zone.colorHex,
        speedMs: zone.speedMs,
        brightness: targetBrightness,
        persistToFlash: payload.persistToFlash,
      })

      nextZones.push({
        ...zone,
        effect: targetEffect,
        lastActiveEffect:
          targetEffect !== 'disabled'
            ? targetEffect
            : (zone.lastActiveEffect ?? (zone.effect !== 'disabled' ? zone.effect : 'fixed')),
        brightness: targetBrightness,
      })
    }

    demo.rgb = {
      ...demo.rgb,
      zones: nextZones,
    }
    return structuredClone(demo)
  }

  async applyButtonMapping(payload: ApplyButtonMappingPayload): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(payload.deviceId)
    if (live) {
      if (payload.mode === 'onboard') {
        if (!live.device.onboard?.supportsButtonWrite) {
          throw new Error('Device does not support 0x8100 onboard profile button writes')
        }
        const matchedButton = live.device.buttons.find((b) => b.cid === payload.cid)
        const buttonIndex = payload.buttonIndex ?? matchedButton?.onboardBinding?.buttonIndex
        if (buttonIndex === undefined) {
          throw new Error('Could not resolve onboard button slot index')
        }
        const mods = payload.modifiers ?? { ctrl: false, shift: false, alt: false, meta: false }
        const rawAction = encodeOnboardButtonBinding(
          payload.onboardKind ?? 'disabled',
          payload.usageCode ?? 0,
          mods,
        )
        const updatedBinding = await writeOnboardButtonBinding(
          live.transport,
          live.device.deviceIndex,
          live.device.features,
          live.device.onboard,
          buttonIndex,
          rawAction,
        )
        live.device.buttons = live.device.buttons.map((b) =>
          b.cid === payload.cid ? { ...b, onboardBinding: updatedBinding } : b,
        )
        return structuredClone(live.device)
      }

      if (payload.mode === 'persistent') {
        await writePersistentButtonAction(
          live.transport,
          live.device.deviceIndex,
          live.device.features,
          payload.cid,
          payload.host ?? 0,
          payload.kind ?? 'empty',
          payload.usageCode ?? 0,
          payload.modifiers ?? { ctrl: false, shift: false, alt: false, meta: false },
        )
        live.device.buttons = live.device.buttons.map((b) =>
          b.cid === payload.cid
            ? {
                ...b,
                persistentAction: {
                  host: payload.host ?? 0,
                  kind: payload.kind ?? 'empty',
                  usageCode: payload.usageCode ?? 0,
                  modifiers: payload.modifiers ?? {
                    ctrl: false,
                    shift: false,
                    alt: false,
                    meta: false,
                  },
                  isRemapped: true,
                },
              }
            : b,
        )
      } else {
        await writeCidHardwareRemap(
          live.transport,
          live.device.deviceIndex,
          live.device.features,
          payload.cid,
          payload.targetCid ?? null,
        )
        live.device.buttons = live.device.buttons.map((b) =>
          b.cid === payload.cid ? { ...b, cidRemap: payload.targetCid ?? null } : b,
        )
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(payload.deviceId)
    if (!demo) throw new Error('Device not found')

    if (payload.mode === 'onboard') {
      const matchedButton = demo.buttons.find((b) => b.cid === payload.cid)
      const buttonIndex = payload.buttonIndex ?? matchedButton?.onboardBinding?.buttonIndex ?? 0
      const mods = payload.modifiers ?? { ctrl: false, shift: false, alt: false, meta: false }
      const kind = payload.onboardKind ?? 'disabled'
      const code = payload.usageCode ?? 0
      const rawBytes = encodeOnboardButtonBinding(kind, code, mods)
      const feat = demo.features.find((f) => f.id === 0x8100)
      this.emitDemoExchange(
        demo.id,
        demo.deviceIndex,
        feat?.index ?? 8,
        7,
        [buttonIndex, ...rawBytes],
        `OnboardProfiles::writeButton(slot=${buttonIndex}, ${kind})`,
      )
      demo.buttons = demo.buttons.map((b) =>
        b.cid === payload.cid
          ? {
              ...b,
              onboardBinding: {
                buttonIndex,
                kind,
                code,
                modifiers: mods,
                rawBytes,
              },
            }
          : b,
      )
      return structuredClone(demo)
    }

    if (payload.mode === 'persistent') {
      const feat = demo.features.find((f) => f.id === 0x1c00)
      const mods = payload.modifiers ?? { ctrl: false, shift: false, alt: false, meta: false }
      const modMask =
        (mods.ctrl ? 1 : 0) | (mods.shift ? 2 : 0) | (mods.alt ? 4 : 0) | (mods.meta ? 8 : 0)
      const usage = payload.usageCode ?? 0
      this.emitDemoExchange(
        demo.id,
        demo.deviceIndex,
        feat?.index ?? 6,
        4,
        [
          (payload.cid >> 8) & 0xff,
          payload.cid & 0xff,
          payload.host ?? 0,
          payload.kind === 'keyboard'
            ? 1
            : payload.kind === 'mouseButton'
              ? 2
              : payload.kind === 'consumerControl'
                ? 7
                : 0,
          (usage >> 8) & 0xff,
          usage & 0xff,
          modMask,
        ],
        `PersistentRemappableAction::set(cid=0x${payload.cid.toString(16)}, ${payload.kind})`,
      )

      demo.buttons = demo.buttons.map((b) =>
        b.cid === payload.cid
          ? {
              ...b,
              persistentAction: {
                host: payload.host ?? 0,
                kind: payload.kind ?? 'empty',
                usageCode: usage,
                modifiers: mods,
                isRemapped: true,
              },
            }
          : b,
      )
    } else {
      const feat = demo.features.find((f) => f.id === 0x1b04)
      const target = payload.targetCid ?? 0
      this.emitDemoExchange(
        demo.id,
        demo.deviceIndex,
        feat?.index ?? 5,
        3,
        [(payload.cid >> 8) & 0xff, payload.cid & 0xff, 0, (target >> 8) & 0xff, target & 0xff],
        `ReprogControlsV4::setCidReporting(0x${payload.cid.toString(16)} → 0x${target.toString(16)})`,
      )
      demo.buttons = demo.buttons.map((b) =>
        b.cid === payload.cid ? { ...b, cidRemap: payload.targetCid ?? null } : b,
      )
    }

    return structuredClone(demo)
  }

  async resetButtonMapping(
    deviceId: string,
    cid: number,
    host = 0,
    buttonIndex?: number,
  ): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(deviceId)
    if (live) {
      const matchedButton = live.device.buttons.find((b) => b.cid === cid)
      const onboardBtnIdx = buttonIndex ?? matchedButton?.onboardBinding?.buttonIndex
      if (onboardBtnIdx !== undefined && live.device.onboard?.supportsButtonWrite) {
        const restored = await resetOnboardButtonBinding(
          live.transport,
          live.device.deviceIndex,
          live.device.features,
          live.device.onboard,
          onboardBtnIdx,
        )
        live.device.buttons = live.device.buttons.map((b) =>
          b.cid === cid ? { ...b, onboardBinding: restored } : b,
        )
        return structuredClone(live.device)
      }

      await resetPersistentButtonAction(
        live.transport,
        live.device.deviceIndex,
        live.device.features,
        cid,
        host,
      )
      live.device.buttons = live.device.buttons.map((b) =>
        b.cid === cid && b.persistentAction
          ? {
              ...b,
              cidRemap: null,
              persistentAction: { ...b.persistentAction, isRemapped: false },
            }
          : b,
      )
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(deviceId)
    if (!demo) throw new Error('Device not found')

    const feat = demo.features.find((f) => f.id === 0x1c00)
    this.emitDemoExchange(
      demo.id,
      demo.deviceIndex,
      feat?.index ?? 6,
      5,
      [(cid >> 8) & 0xff, cid & 0xff, host],
      `PersistentRemappableAction::reset(cid=0x${cid.toString(16)})`,
    )

    demo.buttons = demo.buttons.map((b) =>
      b.cid === cid
        ? {
            ...b,
            cidRemap: null,
            persistentAction: b.persistentAction
              ? { ...b.persistentAction, isRemapped: false }
              : undefined,
          }
        : b,
    )
    return structuredClone(demo)
  }

  async setReportRate(deviceId: string, hz: number): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(deviceId)
    if (live) {
      await writeReportRate(live.transport, live.device.deviceIndex, live.device.features, hz)
      if (live.device.reportRate) {
        live.device.reportRate = { ...live.device.reportRate, currentHz: hz }
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(deviceId)
    if (!demo || !demo.reportRate) throw new Error('Device does not support report rate')
    const feat = demo.features.find((f) => f.id === 0x8060)
    const ms = Math.max(1, Math.round(1000 / hz))
    this.emitDemoExchange(
      demo.id,
      demo.deviceIndex,
      feat?.index ?? 8,
      2,
      [ms, 0, 0],
      `AdjustableReportRate::setReportRate(${hz}Hz)`,
    )
    demo.reportRate = { ...demo.reportRate, currentHz: hz }
    return structuredClone(demo)
  }

  async setOnboardProfile(
    deviceId: string,
    mode: 'onboard' | 'host',
    activeProfile?: number,
  ): Promise<OpenLogiDevice> {
    const live = this.liveBindings.get(deviceId)
    if (live) {
      await writeOnboardMode(live.transport, live.device.deviceIndex, live.device.features, mode)
      if (mode === 'onboard' && activeProfile) {
        await writeOnboardProfile(
          live.transport,
          live.device.deviceIndex,
          live.device.features,
          activeProfile,
        )
      }
      if (live.device.onboard) {
        live.device.onboard = {
          ...live.device.onboard,
          mode,
          activeProfile:
            mode === 'onboard' ? (activeProfile ?? live.device.onboard.activeProfile) : null,
        }
        if (
          live.device.onboard.supportsButtonWrite &&
          live.device.buttons.some((b) => b.onboardBinding)
        ) {
          const refreshedButtons = await readOnboardButtons(
            live.transport,
            live.device.deviceIndex,
            live.device.features,
            live.device.onboard,
          )
          if (refreshedButtons.length > 0) {
            live.device.buttons = refreshedButtons
          }
        }
      }
      return structuredClone(live.device)
    }

    const demo = this.demoDevices.get(deviceId)
    if (!demo || !demo.onboard) throw new Error('Device does not support 0x8100 OnboardProfiles')
    const feat = demo.features.find((f) => f.id === 0x8100)
    this.emitDemoExchange(
      demo.id,
      demo.deviceIndex,
      feat?.index ?? 10,
      1,
      [mode === 'host' ? 2 : 1, 0, 0],
      `OnboardProfiles::setMode(${mode})`,
    )
    if (mode === 'onboard' && activeProfile) {
      this.emitDemoExchange(
        demo.id,
        demo.deviceIndex,
        feat?.index ?? 10,
        3,
        [0, activeProfile, 0],
        `OnboardProfiles::setCurrentProfile(${activeProfile})`,
      )
    }
    demo.onboard = {
      ...demo.onboard,
      mode,
      activeProfile: mode === 'onboard' ? (activeProfile ?? demo.onboard.activeProfile) : null,
    }
    return structuredClone(demo)
  }
}

export const openLogiManager = new OpenLogiManager()
