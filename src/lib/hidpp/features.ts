import { CONTROL_ID_NAMES, DEVICE_TYPE_NAMES, FEATURE_IDS, KNOWN_FEATURE_NAMES } from './constants'
import type { HidppTransport } from './transport'
import type {
  BatteryInfo,
  ButtonMappingEntry,
  DeviceKind,
  DpiState,
  FeatureEntry,
  ModifierFlags,
  OnboardProfileInfo,
  OnboardState,
  PersistentActionKind,
  ReportRateState,
  RgbEffectKind,
  RgbState,
  RgbZoneState,
} from './types'

function u16be(buf: Uint8Array, offset: number): number {
  return ((buf[offset] ?? 0) << 8) | (buf[offset + 1] ?? 0)
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  const parsed = Number.parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16)
  if (Number.isNaN(parsed)) return [139, 92, 246]
  return [(parsed >> 16) & 0xff, (parsed >> 8) & 0xff, parsed & 0xff]
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`
}

export type PingResult =
  | { status: 'ok'; version: string; resolvedIndex: number }
  | { status: 'asleep'; slot: number }
  | { status: 'none' }

export async function pingHidpp20(
  transport: HidppTransport,
  deviceIndex: number,
  options?: { timeoutMs?: number; matchAnyDeviceIndex?: boolean },
): Promise<PingResult> {
  try {
    const pingData = 0xaa
    const res = await transport.sendV20WithIndex(deviceIndex, 0x00, 0x01, [0x00, 0x00, pingData], {
      timeoutMs: options?.timeoutMs ?? 450,
      matchAnyDeviceIndex: options?.matchAnyDeviceIndex,
      summary: `Root::ping (slot 0x${deviceIndex.toString(16).padStart(2, '0')})`,
    })
    const major = res.payload[0] ?? 0
    const minor = res.payload[1] ?? 0
    const echoed = res.payload[2] ?? 0
    // Per HID++ 2.0 IRoot::getProtocolVersion, major >= 2 and byte 2 must echo pingData
    if (major < 2 || echoed !== pingData) {
      return { status: 'none' }
    }
    return {
      status: 'ok',
      version: `HID++ ${major}.${minor}`,
      resolvedIndex: res.deviceIndex,
    }
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 0x08) {
      return { status: 'asleep', slot: deviceIndex }
    }
    return { status: 'none' }
  }
}

export async function getFeatureInfo(
  transport: HidppTransport,
  deviceIndex: number,
  featureId: number,
): Promise<{ index: number; version: number } | null> {
  const res = await transport.sendV20(
    deviceIndex,
    0x00,
    0x00,
    [(featureId >> 8) & 0xff, featureId & 0xff, 0x00],
    { summary: `Root::getFeature(0x${featureId.toString(16).padStart(4, '0')})` },
  )
  const index = res[0]
  if (index === 0) return null
  return { index, version: res[2] ?? 0 }
}

export async function enumerateFeatures(
  transport: HidppTransport,
  deviceIndex: number,
): Promise<FeatureEntry[]> {
  const features: FeatureEntry[] = [{ id: 0x0000, index: 0, name: 'Root', version: 0 }]
  const fsInfo = await getFeatureInfo(transport, deviceIndex, FEATURE_IDS.FEATURE_SET)
  if (!fsInfo) return features

  const countRes = await transport.sendV20(deviceIndex, fsInfo.index, 0x00, [0, 0, 0], {
    summary: 'FeatureSet::getCount',
  })
  const count = Math.min(countRes[0] ?? 0, 64)

  for (let i = 1; i <= count; i++) {
    try {
      const item = await transport.sendV20(deviceIndex, fsInfo.index, 0x01, [i, 0, 0], {
        summary: `FeatureSet::getFeatureId(${i})`,
      })
      const id = u16be(item, 0)
      const version = item[3] ?? 0
      if (id !== 0) {
        features.push({
          id,
          index: i,
          name: KNOWN_FEATURE_NAMES[id] ?? `Feature 0x${id.toString(16).padStart(4, '0')}`,
          version,
        })
      }
    } catch {
      break
    }
  }

  return features
}

export async function readDeviceNameAndType(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<{ name?: string; kind: DeviceKind; isReceiver: boolean }> {
  const feat = features.find((f) => f.id === FEATURE_IDS.DEVICE_TYPE_AND_NAME)
  if (!feat) return { kind: 'other', isReceiver: false }

  let name: string | undefined
  let kind: DeviceKind = 'other'
  let isReceiver = false

  try {
    const lenRes = await transport.sendV20(deviceIndex, feat.index, 0x00, [0, 0, 0], {
      summary: 'DeviceName::getCount',
    })
    const totalLen = Math.min(lenRes[0] ?? 0, 64)
    const chars: number[] = []
    while (chars.length < totalLen) {
      const chunk = await transport.sendV20(deviceIndex, feat.index, 0x01, [chars.length, 0, 0], {
        summary: `DeviceName::getName(${chars.length})`,
      })
      const remaining = totalLen - chars.length
      for (let i = 0; i < Math.min(16, remaining); i++) {
        chars.push(chunk[i] ?? 0)
      }
    }
    const decoded = new TextDecoder().decode(new Uint8Array(chars)).replace(/\0+$/, '').trim()
    if (decoded) name = decoded
  } catch {
    // Ignore name read errors
  }

  try {
    const typeRes = await transport.sendV20(deviceIndex, feat.index, 0x02, [0, 0, 0], {
      summary: 'DeviceName::getType',
    })
    const rawType = typeRes[0] ?? 99
    // HID++ 2.0 0x0005 DeviceType 7 = Receiver
    isReceiver = rawType === 7
    kind = DEVICE_TYPE_NAMES[rawType] ?? 'other'
  } catch {
    // Fallback to other
  }

  return { name, kind, isReceiver }
}

export async function readUnitId(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<string | undefined> {
  const info = features.find((f) => f.id === FEATURE_IDS.DEVICE_INFORMATION)
  if (!info) return undefined
  try {
    // 0x0003 getDeviceInfo: bytes 1..5 carry the 4-byte hardware unitId
    const res = await transport.sendV20(deviceIndex, info.index, 0x00, [0, 0, 0], {
      summary: 'DeviceInformation::getDeviceInfo (unitId)',
    })
    const unitBytes = res.slice(1, 5)
    if (unitBytes.every((b) => b === 0)) return undefined
    return Array.from(unitBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  } catch {
    return undefined
  }
}

/**
 * Standard Li-ion discharge curve used by Solaar and Linux hid-logitech-hidpp
 * to map raw millivolt readings from 0x1001 BatteryVoltage / 0x1F20 AdcMeasurement
 * into a 0-100% battery estimate.
 */
const BATTERY_VOLTAGE_CURVE: ReadonlyArray<readonly [number, number]> = [
  [4186, 100],
  [4067, 90],
  [3989, 80],
  [3922, 70],
  [3859, 60],
  [3811, 50],
  [3778, 40],
  [3751, 30],
  [3717, 20],
  [3671, 10],
  [3646, 5],
  [3579, 2],
  [3500, 0],
]

function voltageMvToPercent(voltageMv: number): number {
  if (voltageMv >= BATTERY_VOLTAGE_CURVE[0][0]) return 100
  const lowest = BATTERY_VOLTAGE_CURVE[BATTERY_VOLTAGE_CURVE.length - 1]
  if (voltageMv <= lowest[0]) return 0

  for (let i = 0; i < BATTERY_VOLTAGE_CURVE.length - 1; i++) {
    const [highMv, highPct] = BATTERY_VOLTAGE_CURVE[i]
    const [lowMv, lowPct] = BATTERY_VOLTAGE_CURVE[i + 1]
    if (voltageMv >= lowMv) {
      const ratio = (voltageMv - lowMv) / (highMv - lowMv)
      return Math.round(lowPct + ratio * (highPct - lowPct))
    }
  }
  return 0
}

export async function readBattery(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<BatteryInfo | undefined> {
  const unified = features.find((f) => f.id === FEATURE_IDS.UNIFIED_BATTERY)
  if (unified) {
    try {
      const res = await transport.sendV20(deviceIndex, unified.index, 0x01, [0, 0, 0], {
        summary: 'UnifiedBattery::getStatus',
      })
      let level = Math.min(100, res[0] ?? 0)
      if (level === 0 && (res[1] ?? 0) !== 0) {
        const coarse = res[1] ?? 0
        if (coarse & 0x08) level = 90
        else if (coarse & 0x04) level = 50
        else if (coarse & 0x02) level = 20
        else if (coarse & 0x01) level = 5
      }
      const status = res[2] ?? 0
      return {
        level: status === 3 ? 100 : level,
        charging: status === 1 || status === 2,
        sourceFeature: FEATURE_IDS.UNIFIED_BATTERY,
      }
    } catch {
      // Fall through
    }
  }

  const legacy = features.find((f) => f.id === FEATURE_IDS.BATTERY_STATUS)
  if (legacy) {
    try {
      const res = await transport.sendV20(deviceIndex, legacy.index, 0x00, [0, 0, 0], {
        summary: 'BatteryStatus::getStatus',
      })
      const status = res[2] ?? 0
      return {
        level: status === 3 ? 100 : Math.min(100, res[0] ?? 0),
        charging: status === 1 || status === 2,
        sourceFeature: FEATURE_IDS.BATTERY_STATUS,
      }
    } catch {
      // Fall through
    }
  }

  const voltageFeat = features.find((f) => f.id === FEATURE_IDS.BATTERY_VOLTAGE)
  if (voltageFeat) {
    try {
      const res = await transport.sendV20(deviceIndex, voltageFeat.index, 0x00, [0, 0, 0], {
        summary: 'BatteryVoltage::getBatteryVoltage',
      })
      const voltageMv = u16be(res, 0)
      const flags = res[2] ?? 0
      if (voltageMv > 0) {
        const externalPower = (flags & 0x80) !== 0
        const chargeState = flags & 0x07
        const isCharging = externalPower && chargeState === 0
        const isFull = externalPower && chargeState === 1
        return {
          level: isFull ? 100 : voltageMvToPercent(voltageMv),
          charging: isCharging,
          sourceFeature: FEATURE_IDS.BATTERY_VOLTAGE,
          voltageMv,
        }
      }
    } catch {
      // Fall through
    }
  }

  const adcFeat = features.find((f) => f.id === FEATURE_IDS.ADC_MEASUREMENT)
  if (adcFeat) {
    try {
      const res = await transport.sendV20(deviceIndex, adcFeat.index, 0x00, [0, 0, 0], {
        summary: 'AdcMeasurement::getAdcMeasurement',
      })
      const voltageMv = u16be(res, 0)
      const flags = res[2] ?? 0
      if (voltageMv > 0) {
        const isCharging = flags === 0x03
        const isFull = flags === 0x07
        return {
          level: isFull ? 100 : voltageMvToPercent(voltageMv),
          charging: isCharging,
          sourceFeature: FEATURE_IDS.ADC_MEASUREMENT,
          voltageMv,
        }
      }
    } catch {
      // Ignore
    }
  }

  return undefined
}

/**
 * Decodes 0x2201 getSensorDpiList payload including compact range markers (0xE000 | step).
 * Directly mirrors openlogi-hidpp adjustable_dpi.rs:parse_dpi_list_payload.
 */
function parseAdjustableDpiList(bytes: Uint8Array): number[] {
  const values: number[] = []
  let offset = 0

  while (offset + 1 < bytes.length) {
    const val = u16be(bytes, offset)
    if (val === 0) break

    if (val >> 13 === 0b111) {
      const step = val & 0x1fff
      const start = values[values.length - 1]
      if (!step || start === undefined || offset + 3 >= bytes.length) break
      const last = u16be(bytes, offset + 2)
      for (let next = start + step; next < last; next += step) {
        values.push(next)
      }
      values.push(last)
      offset += 4
    } else {
      values.push(val)
      offset += 2
    }
  }

  return Array.from(new Set(values)).toSorted((a, b) => a - b)
}

export async function readDpiState(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<DpiState | undefined> {
  const adj = features.find((f) => f.id === FEATURE_IDS.ADJUSTABLE_DPI)
  if (adj) {
    try {
      const listRes = await transport.sendV20(deviceIndex, adj.index, 0x01, [0, 0, 0], {
        summary: 'AdjustableDpi::getSensorDpiList(0)',
      })
      const curRes = await transport.sendV20(deviceIndex, adj.index, 0x02, [0, 0, 0], {
        summary: 'AdjustableDpi::getSensorDpi(0)',
      })
      const supportedValues = parseAdjustableDpiList(listRes.slice(1))
      const currentX = u16be(curRes, 1) || supportedValues[0] || 1000
      const defaultX = adj.version >= 1 ? u16be(curRes, 3) || undefined : undefined
      const min = supportedValues[0] ?? 200
      const max = supportedValues[supportedValues.length - 1] ?? 8000
      const step = supportedValues.length >= 2 ? supportedValues[1] - supportedValues[0] : 50

      return {
        featureId: 0x2201,
        currentX,
        currentY: currentX,
        defaultX,
        min,
        max,
        step: Math.max(50, step),
        supportedValues,
        independentXY: false,
        supportsLod: false,
      }
    } catch {
      // Fall through to 0x2202
    }
  }

  const ext = features.find((f) => f.id === FEATURE_IDS.EXTENDED_ADJUSTABLE_DPI)
  if (ext) {
    try {
      const capRes = await transport.sendV20(deviceIndex, ext.index, 0x01, [0, 0, 0], {
        summary: 'ExtendedDpi::getSensorCapabilities(0)',
      })
      const capBits = capRes[2] ?? 0
      const independentXY = (capBits & 0x02) !== 0
      const supportsLod = (capBits & 0x04) !== 0

      const paramsRes = await transport.sendV20(deviceIndex, ext.index, 0x05, [0, 0, 0], {
        summary: 'ExtendedDpi::getSensorDpiParameters(0)',
      })
      const currentX = u16be(paramsRes, 1) || 1600
      const defaultX = u16be(paramsRes, 3) || undefined
      const currentY = independentXY ? u16be(paramsRes, 5) || currentX : currentX
      const lodByte = paramsRes[9] ?? 0
      const lod: 'low' | 'medium' | 'high' | undefined = supportsLod
        ? lodByte === 1
          ? 'low'
          : lodByte === 3
            ? 'high'
            : 'medium'
        : undefined

      return {
        featureId: 0x2202,
        currentX,
        currentY,
        defaultX,
        min: 100,
        max: 25600,
        step: 50,
        supportedValues: [400, 800, 1200, 1600, 2400, 3200, 6400, 12800],
        independentXY,
        supportsLod,
        lod,
      }
    } catch {
      return undefined
    }
  }

  return undefined
}

export async function writeDpi(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  dpiX: number,
  dpiY: number,
  lod?: 'low' | 'medium' | 'high',
): Promise<void> {
  const adj = features.find((f) => f.id === FEATURE_IDS.ADJUSTABLE_DPI)
  if (adj) {
    await transport.sendV20(deviceIndex, adj.index, 0x03, [0x00, (dpiX >> 8) & 0xff, dpiX & 0xff], {
      summary: `AdjustableDpi::setSensorDpi(${dpiX})`,
    })
    return
  }

  const ext = features.find((f) => f.id === FEATURE_IDS.EXTENDED_ADJUSTABLE_DPI)
  if (ext) {
    const lodByte = lod === 'low' ? 1 : lod === 'medium' ? 2 : lod === 'high' ? 3 : 0
    await transport.sendV20(
      deviceIndex,
      ext.index,
      0x06,
      [0x00, (dpiX >> 8) & 0xff, dpiX & 0xff, (dpiY >> 8) & 0xff, dpiY & 0xff, lodByte],
      { forceLong: true, summary: `ExtendedDpi::setSensorDpiParameters(${dpiX}x${dpiY})` },
    )
    return
  }

  throw new Error('Device does not expose 0x2201 or 0x2202 DPI feature')
}

export async function readRgbState(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<RgbState | undefined> {
  const colorLed = features.find((f) => f.id === FEATURE_IDS.COLOR_LED_EFFECTS)
  if (colorLed) {
    try {
      const info = await transport.sendV20(deviceIndex, colorLed.index, 0x00, [0, 0, 0], {
        summary: 'ColorLedEffects::getInfo',
      })
      const zoneCount = Math.min(info[0] ?? 1, 6)
      const zones: RgbZoneState[] = []
      const zoneNames = [
        'Primary Zone',
        'Logo Zone',
        'Side Strip',
        'Accent Zone',
        'Zone 5',
        'Zone 6',
      ]

      for (let z = 0; z < zoneCount; z++) {
        let colorHex = '#8b5cf6'
        try {
          const cur = await transport.sendV20(deviceIndex, colorLed.index, 0x0c, [z, 0, 0], {
            summary: `ColorLedEffects::getCurrentColor(${z})`,
          })
          colorHex = rgbToHex(cur[1] ?? 139, cur[2] ?? 92, cur[3] ?? 246)
        } catch {
          // Use default
        }
        zones.push({
          zoneIndex: z,
          name: zoneNames[z] ?? `Zone ${z + 1}`,
          effect: 'fixed',
          colorHex,
          speedMs: 4000,
          brightness: 100,
          supportedEffects: ['disabled', 'fixed', 'breathing', 'cycling', 'wave'],
        })
      }

      return {
        featureId: 0x8070,
        supportsNonVolatile: true,
        swControlActive: false,
        zones,
      }
    } catch {
      // Fall through to 0x8071
    }
  }

  const rgbEffects = features.find((f) => f.id === FEATURE_IDS.RGB_EFFECTS)
  if (rgbEffects) {
    try {
      const devInfo = await transport.sendV20(
        deviceIndex,
        rgbEffects.index,
        0x00,
        [0xff, 0xff, 0x00],
        { summary: 'RgbEffects::getDeviceInfo' },
      )
      const clusterCount = Math.min(devInfo[0] ?? 1, 6)
      const zones: RgbZoneState[] = []
      for (let c = 0; c < clusterCount; c++) {
        zones.push({
          zoneIndex: c,
          name: c === 0 ? 'Primary Cluster' : c === 1 ? 'Logo Cluster' : `Cluster ${c + 1}`,
          effect: 'fixed',
          colorHex: '#8b5cf6',
          speedMs: 4000,
          brightness: 100,
          supportedEffects: ['disabled', 'fixed', 'breathing', 'cycling', 'wave'],
        })
      }
      return {
        featureId: 0x8071,
        supportsNonVolatile: true,
        swControlActive: false,
        zones,
      }
    } catch {
      return undefined
    }
  }

  return undefined
}

const EFFECT_ID_MAP: Record<RgbEffectKind, number> = {
  disabled: 0,
  fixed: 1,
  breathing: 2,
  cycling: 3,
  wave: 4,
}

export async function writeRgbEffect(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  params: {
    zoneIndex: number
    effect: RgbEffectKind
    colorHex: string
    speedMs: number
    brightness: number
    persistToFlash: boolean
  },
): Promise<void> {
  const [rawR, rawG, rawB] = hexToRgb(params.colorHex)
  const scale = Math.max(0, Math.min(100, params.brightness)) / 100
  const r = Math.round(rawR * scale)
  const g = Math.round(rawG * scale)
  const b = Math.round(rawB * scale)
  const effectIdx = EFFECT_ID_MAP[params.effect]
  const speedHi = (params.speedMs >> 8) & 0xff
  const speedLo = params.speedMs & 0xff

  const colorLed = features.find((f) => f.id === FEATURE_IDS.COLOR_LED_EFFECTS)
  if (colorLed) {
    // 0x8070 setZoneEffect(zone, effectIndex, params[10], persistence)
    // persistence: 0 = Volatile (RAM), 1 = Volatile + NonVolatile (EEPROM)
    const persistence = params.persistToFlash ? 0x01 : 0x00
    const effectParams =
      params.effect === 'breathing'
        ? [r, g, b, speedHi, speedLo, 0x00, params.brightness, 0, 0, 0]
        : params.effect === 'cycling' || params.effect === 'wave'
          ? [0, 0, 0, 0, 0, speedHi, speedLo, params.brightness, 0, 0]
          : [r, g, b, 0, 0, 0, 0, 0, 0, 0]

    await transport.sendV20(
      deviceIndex,
      colorLed.index,
      0x03,
      [params.zoneIndex, effectIdx, ...effectParams, persistence],
      {
        forceLong: true,
        summary: `ColorLedEffects::setZoneEffect(z=${params.zoneIndex}, ${params.effect}, ${params.persistToFlash ? 'EEPROM' : 'RAM'})`,
      },
    )
    return
  }

  const rgbEffects = features.find((f) => f.id === FEATURE_IDS.RGB_EFFECTS)
  if (rgbEffects) {
    // 0x8071 requires software control bitmask before setting cluster effects
    await transport.sendV20(deviceIndex, rgbEffects.index, 0x05, [0x01, 0xff, 0x00], {
      summary: 'RgbEffects::setSwControl(ALL)',
    })
    // flags: bit 0 = VOLATILE, bit 1 = NON_VOLATILE
    const flags = params.persistToFlash ? 0x03 : 0x01
    const effectParams =
      params.effect === 'breathing'
        ? [r, g, b, speedHi, speedLo, params.brightness, 0, 0, 0, 0]
        : [r, g, b, 0, 0, 0, 0, 0, 0, 0]

    await transport.sendV20(
      deviceIndex,
      rgbEffects.index,
      0x01,
      [params.zoneIndex, effectIdx, ...effectParams, flags],
      {
        forceLong: true,
        summary: `RgbEffects::setRgbClusterEffect(c=${params.zoneIndex}, ${params.effect}, ${params.persistToFlash ? 'EEPROM' : 'RAM'})`,
      },
    )
    return
  }

  throw new Error('Device does not expose 0x8070 or 0x8071 RGB lighting feature')
}

function decodeModifiers(mask: number): ModifierFlags {
  return {
    ctrl: (mask & 0x01) !== 0 || (mask & 0x10) !== 0,
    shift: (mask & 0x02) !== 0 || (mask & 0x20) !== 0,
    alt: (mask & 0x04) !== 0 || (mask & 0x40) !== 0,
    meta: (mask & 0x08) !== 0 || (mask & 0x80) !== 0,
  }
}

function encodeModifiers(m: ModifierFlags): number {
  return (m.ctrl ? 0x01 : 0) | (m.shift ? 0x02 : 0) | (m.alt ? 0x04 : 0) | (m.meta ? 0x08 : 0)
}

function decodeActionKind(actionId: number): PersistentActionKind {
  switch (actionId) {
    case 0x01:
      return 'keyboard'
    case 0x02:
      return 'mouseButton'
    case 0x07:
      return 'consumerControl'
    default:
      return 'empty'
  }
}

function encodeActionKind(kind: PersistentActionKind): number {
  switch (kind) {
    case 'keyboard':
      return 0x01
    case 'mouseButton':
      return 0x02
    case 'consumerControl':
      return 0x07
    default:
      return 0x00
  }
}

export async function readButtons(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<{ buttons: ButtonMappingEntry[]; supportsPersistentRemap: boolean }> {
  const reprog = features.find((f) => f.id === FEATURE_IDS.REPROG_CONTROLS_V4)
  const persistent = features.find((f) => f.id === FEATURE_IDS.PERSISTENT_REMAPPABLE_ACTION)
  const buttons: ButtonMappingEntry[] = []

  if (reprog) {
    try {
      const countRes = await transport.sendV20(deviceIndex, reprog.index, 0x00, [0, 0, 0], {
        summary: 'ReprogControlsV4::getCount',
      })
      const count = Math.min(countRes[0] ?? 0, 24)

      for (let i = 0; i < count; i++) {
        try {
          const info = await transport.sendV20(deviceIndex, reprog.index, 0x01, [i], {
            forceLong: true,
            summary: `ReprogControlsV4::getCidInfo(${i})`,
          })
          const cid = u16be(info, 0)
          const taskId = u16be(info, 2)
          const flags = (info[4] ?? 0) | ((info[8] ?? 0) << 8)
          const group = info[6] ?? 0
          const groupMask = info[7] ?? 0

          let cidRemap: number | null = null
          try {
            const rep = await transport.sendV20(
              deviceIndex,
              reprog.index,
              0x02,
              [(cid >> 8) & 0xff, cid & 0xff, 0],
              { summary: `ReprogControlsV4::getCidReporting(0x${cid.toString(16)})` },
            )
            const mapped = u16be(rep, 3)
            cidRemap = mapped === 0 ? null : mapped
          } catch {
            // Optional
          }

          let persistentAction: ButtonMappingEntry['persistentAction']
          if (persistent) {
            try {
              const pRes = await transport.sendV20(
                deviceIndex,
                persistent.index,
                0x03,
                [(cid >> 8) & 0xff, cid & 0xff, 0x00],
                { summary: `PersistentAction::get(0x${cid.toString(16)})` },
              )
              persistentAction = {
                host: pRes[2] ?? 0,
                kind: decodeActionKind(pRes[3] ?? 0),
                usageCode: u16be(pRes, 4),
                modifiers: decodeModifiers(pRes[6] ?? 0),
                isRemapped: ((pRes[7] ?? 0) & 0x01) !== 0,
              }
            } catch {
              // Control may not be in 0x1C00 table
            }
          }

          buttons.push({
            cid,
            name: CONTROL_ID_NAMES[cid] ?? `Control 0x${cid.toString(16).padStart(4, '0')}`,
            defaultTaskId: taskId,
            reprogrammable: (flags & (1 << 4)) !== 0,
            divertable: (flags & (1 << 5)) !== 0,
            group,
            groupMask,
            cidRemap,
            persistentAction,
          })
        } catch {
          break
        }
      }
    } catch {
      // Ignore
    }
  }

  return {
    buttons,
    supportsPersistentRemap: Boolean(persistent),
  }
}

export async function writePersistentButtonAction(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  cid: number,
  host: number,
  kind: PersistentActionKind,
  usageCode: number,
  modifiers: ModifierFlags,
): Promise<void> {
  const persistent = features.find((f) => f.id === FEATURE_IDS.PERSISTENT_REMAPPABLE_ACTION)
  if (!persistent) {
    throw new Error('Device does not support 0x1C00 PersistentRemappableAction')
  }

  await transport.sendV20(
    deviceIndex,
    persistent.index,
    0x04,
    [
      (cid >> 8) & 0xff,
      cid & 0xff,
      host & 0xff,
      encodeActionKind(kind),
      (usageCode >> 8) & 0xff,
      usageCode & 0xff,
      encodeModifiers(modifiers),
    ],
    {
      forceLong: true,
      summary: `PersistentAction::set(cid=0x${cid.toString(16)}, ${kind})`,
    },
  )
}

export async function resetPersistentButtonAction(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  cid: number,
  host = 0,
): Promise<void> {
  const persistent = features.find((f) => f.id === FEATURE_IDS.PERSISTENT_REMAPPABLE_ACTION)
  if (!persistent) {
    throw new Error('Device does not support 0x1C00 PersistentRemappableAction')
  }
  await transport.sendV20(
    deviceIndex,
    persistent.index,
    0x05,
    [(cid >> 8) & 0xff, cid & 0xff, host & 0xff],
    { summary: `PersistentAction::reset(cid=0x${cid.toString(16)})` },
  )
}

export async function writeCidHardwareRemap(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  cid: number,
  targetCid: number | null,
): Promise<void> {
  const reprog = features.find((f) => f.id === FEATURE_IDS.REPROG_CONTROLS_V4)
  if (!reprog) {
    throw new Error('Device does not support 0x1B04 ReprogControlsV4')
  }
  const mapped = targetCid ?? 0
  await transport.sendV20(
    deviceIndex,
    reprog.index,
    0x03,
    [(cid >> 8) & 0xff, cid & 0xff, 0x00, (mapped >> 8) & 0xff, mapped & 0xff],
    {
      forceLong: true,
      summary: `ReprogControlsV4::setCidReporting(0x${cid.toString(16)} -> 0x${mapped.toString(16)})`,
    },
  )
}

export async function readOnboardState(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<OnboardState | undefined> {
  const onboard = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!onboard) return undefined

  try {
    const info = await transport.sendV20(deviceIndex, onboard.index, 0x00, [0, 0, 0], {
      summary: 'OnboardProfiles::getInfo',
    })
    const profileCount = Math.min(info[3] ?? 3, 5)
    const modeRes = await transport.sendV20(deviceIndex, onboard.index, 0x02, [0, 0, 0], {
      summary: 'OnboardProfiles::getMode',
    })
    const curRes = await transport.sendV20(deviceIndex, onboard.index, 0x04, [0, 0, 0], {
      summary: 'OnboardProfiles::getCurrentProfile',
    })

    const profiles: OnboardProfileInfo[] = Array.from({ length: profileCount }, (_, idx) => ({
      index: idx + 1,
      name: `Onboard Profile ${idx + 1}`,
      enabled: true,
    }))

    return {
      mode: modeRes[0] === 2 ? 'host' : 'onboard',
      activeProfile: curRes[1] ? curRes[1] : null,
      profiles,
    }
  } catch {
    return undefined
  }
}

export async function writeOnboardMode(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  mode: 'onboard' | 'host',
): Promise<void> {
  const onboard = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!onboard) throw new Error('Device does not support 0x8100 OnboardProfiles')
  await transport.sendV20(deviceIndex, onboard.index, 0x01, [mode === 'host' ? 2 : 1, 0, 0], {
    summary: `OnboardProfiles::setMode(${mode})`,
  })
}

export async function writeOnboardProfile(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  profileIndex: number,
): Promise<void> {
  const onboard = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!onboard) throw new Error('Device does not support 0x8100 OnboardProfiles')
  await transport.sendV20(deviceIndex, onboard.index, 0x03, [0, profileIndex & 0xff, 0], {
    summary: `OnboardProfiles::setCurrentProfile(${profileIndex})`,
  })
}

export async function readReportRate(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<ReportRateState | undefined> {
  const rr = features.find((f) => f.id === FEATURE_IDS.REPORT_RATE)
  if (!rr) return undefined
  try {
    const listRes = await transport.sendV20(deviceIndex, rr.index, 0x00, [0, 0, 0], {
      summary: 'ReportRate::getReportRateList',
    })
    const curRes = await transport.sendV20(deviceIndex, rr.index, 0x01, [0, 0, 0], {
      summary: 'ReportRate::getReportRate',
    })
    const mask = listRes[0] ?? 0
    const supportedHz: number[] = []
    for (let ms = 1; ms <= 8; ms++) {
      if ((mask & (1 << (ms - 1))) !== 0) {
        supportedHz.push(Math.round(1000 / ms))
      }
    }
    const curMs = Math.max(1, curRes[0] ?? 1)
    return {
      featureId: 0x8060,
      currentHz: Math.round(1000 / curMs),
      supportedHz: supportedHz.length
        ? supportedHz.toSorted((a, b) => a - b)
        : [125, 250, 500, 1000],
    }
  } catch {
    return undefined
  }
}

export async function writeReportRate(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  hz: number,
): Promise<void> {
  const rr = features.find((f) => f.id === FEATURE_IDS.REPORT_RATE)
  if (!rr) throw new Error('Device does not support 0x8060 AdjustableReportRate')
  const ms = Math.max(1, Math.min(8, Math.round(1000 / hz)))
  await transport.sendV20(deviceIndex, rr.index, 0x02, [ms, 0, 0], {
    summary: `ReportRate::setReportRate(${hz}Hz / ${ms}ms)`,
  })
}
