import {
  CONTROL_ID_NAMES,
  DEVICE_TYPE_NAMES,
  FEATURE_IDS,
  KNOWN_FEATURE_NAMES,
  RECEIVER_DEVICE_INDEX,
} from './constants'
import type { HidppTransport } from './transport'
import type {
  BatteryInfo,
  ButtonMappingEntry,
  DeviceKind,
  DpiState,
  FeatureEntry,
  ModifierFlags,
  OnboardButtonActionKind,
  OnboardButtonBinding,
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

export interface ReceiverSlotBounds {
  /** Number of currently paired devices reported by HID++ 1.0 Register::Connections (0x02) */
  pairingCount?: number
  /** Maximum pairing slots reported by HID++ 1.0 Register::ReceiverInfo (0xB5/0x03) */
  maxSlots?: number
}

/**
 * Queries a Logitech receiver's HID++ 1.0 registers to learn its actual slot capacity and
 * active pairing count before pinging device slots, avoiding spurious ResourceError (0x08)
 * probes against empty slots on 1- or 2-device Lightspeed/Nano receivers.
 */
export async function readReceiverSlotBounds(
  transport: HidppTransport,
  brand: 'Bolt' | 'Unifying' | 'Lightspeed' | 'Nano',
): Promise<ReceiverSlotBounds> {
  const bounds: ReceiverSlotBounds = {}

  try {
    // HID++ 1.0 Register::Connections (0x02): payload[1] = count of paired devices
    const conn = await transport.readRegisterV10(RECEIVER_DEVICE_INDEX, 0x02, [0, 0, 0], {
      timeoutMs: 350,
      summary: 'Receiver::getPairingCount',
    })
    const count = conn[1]
    if (typeof count === 'number' && count <= 6) {
      bounds.pairingCount = count
    }
  } catch {
    // Fall back to static receiver metadata if the receiver rejects 0x81 0x02
  }

  if (brand !== 'Bolt') {
    try {
      // HID++ 1.0 Register::ReceiverInfo (0xB5) sub-register 0x03: payload[6] = pairing_slots
      const info = await transport.readRegisterV10(RECEIVER_DEVICE_INDEX, 0xb5, [0x03, 0, 0], {
        long: true,
        echoByte: 0x03,
        timeoutMs: 350,
        summary: 'Receiver::getInfo',
      })
      const slots = info[6]
      if (typeof slots === 'number' && slots >= 1 && slots <= 6) {
        bounds.maxSlots = slots
      }
    } catch {
      // Some older Nano receivers (e.g. 0xC534) omit 0xB5/0x03; fall back cleanly
    }
  }

  return bounds
}

export interface DeviceInfoMetadata {
  unitId?: string
  /** Primary non-zero 16-bit product/model ID (WPID/PID) from 0x0003 bytes 7..13 */
  modelId?: number
  /** All non-zero 16-bit model IDs declared in 0x0003 bytes 7..13 (up to 3 transports) */
  modelIds: number[]
  extendedModelId?: number
}

export async function readDeviceInfo(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<DeviceInfoMetadata> {
  const info = features.find((f) => f.id === FEATURE_IDS.DEVICE_INFORMATION)
  if (!info) return { modelIds: [] }
  try {
    // 0x0003 getDeviceInfo:
    //   byte 0: entityCount
    //   bytes 1..5: 4-byte hardware unitId
    //   bytes 5..7: transport bitmask (byte 6: bit 3 USB, bit 2 eQuad, bit 1 BTLE, bit 0 BT)
    //   bytes 7..13: three big-endian u16 modelIds (application PIDs / WPIDs per transport)
    //   byte 13: extendedModelId
    const res = await transport.sendV20(deviceIndex, info.index, 0x00, [0, 0, 0], {
      summary: 'DeviceInformation::getDeviceInfo',
    })
    const unitBytes = res.slice(1, 5)
    const unitId = unitBytes.every((b) => b === 0)
      ? undefined
      : Array.from(unitBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()

    const modelIds = [u16be(res, 7), u16be(res, 9), u16be(res, 11)].filter((id) => id !== 0)
    return {
      unitId,
      modelId: modelIds[0],
      modelIds,
      extendedModelId: res[13],
    }
  } catch {
    return { modelIds: [] }
  }
}

export async function readUnitId(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<string | undefined> {
  const info = await readDeviceInfo(transport, deviceIndex, features)
  return info.unitId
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

const CANONICAL_EFFECT_ORDER: ReadonlyArray<RgbEffectKind> = [
  'disabled',
  'fixed',
  'breathing',
  'cycling',
  'wave',
]

const LOCATION_NAMES: Record<number, string> = {
  1: 'Primary Zone',
  2: 'Logo Zone',
  3: 'Left Side',
  4: 'Right Side',
  5: 'Combined Zone',
  6: 'Primary Zone 1',
  7: 'Primary Zone 2',
  8: 'Primary Zone 3',
  9: 'Primary Zone 4',
  10: 'Primary Zone 5',
  11: 'Primary Zone 6',
}

function mapColorLedEffectId(effectId: number): RgbEffectKind | undefined {
  switch (effectId) {
    case 0x0000:
      return 'disabled'
    case 0x0001:
      return 'fixed'
    case 0x0002:
    case 0x000a:
      return 'breathing'
    case 0x0003:
      return 'cycling'
    case 0x0004:
      return 'wave'
    default:
      return undefined
  }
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
        let effectIndexMap: Partial<Record<RgbEffectKind, number>> | undefined
        let supportedEffects: RgbEffectKind[] = [
          'disabled',
          'fixed',
          'breathing',
          'cycling',
          'wave',
        ]
        let zoneName = zoneNames[z] ?? `Zone ${z + 1}`

        try {
          const zoneInfo = await transport.sendV20(deviceIndex, colorLed.index, 0x01, [z, 0, 0], {
            summary: `ColorLedEffects::getZoneInfo(${z})`,
          })
          const location = u16be(zoneInfo, 1)
          if (LOCATION_NAMES[location]) {
            zoneName = LOCATION_NAMES[location]
          }
          const effectCount = Math.min(zoneInfo[3] ?? 0, 16)
          if (effectCount > 0) {
            const discoveredMap: Partial<Record<RgbEffectKind, number>> = {}
            for (let e = 0; e < effectCount; e++) {
              try {
                const efInfo = await transport.sendV20(
                  deviceIndex,
                  colorLed.index,
                  0x02,
                  [z, e, 0],
                  { summary: `ColorLedEffects::getZoneEffectInfo(${z}, ${e})` },
                )
                const effectId = u16be(efInfo, 2)
                const kind = mapColorLedEffectId(effectId)
                if (kind && (discoveredMap[kind] === undefined || effectId === 0x000a)) {
                  discoveredMap[kind] = e
                }
              } catch {
                break
              }
            }

            if (Object.keys(discoveredMap).length > 0) {
              effectIndexMap = discoveredMap
              // Always offer 'disabled' if the zone supports native disabled OR fixed (#000000 fallback)
              supportedEffects = CANONICAL_EFFECT_ORDER.filter(
                (kind) =>
                  discoveredMap[kind] !== undefined ||
                  (kind === 'disabled' && discoveredMap.fixed !== undefined),
              )
            }
          }
        } catch {
          // Fall back to default effect assumptions if zone enumeration fails
        }

        let colorHex = '#8b5cf6'
        let initialEffect: RgbEffectKind = 'fixed'
        try {
          const cur = await transport.sendV20(deviceIndex, colorLed.index, 0x0c, [z, 0, 0], {
            summary: `ColorLedEffects::getCurrentColor(${z})`,
          })
          const r = cur[1] ?? 0
          const g = cur[2] ?? 0
          const b = cur[3] ?? 0
          if (r === 0 && g === 0 && b === 0) {
            initialEffect = 'disabled'
          } else {
            colorHex = rgbToHex(r, g, b)
          }
        } catch {
          // Use default
        }

        zones.push({
          zoneIndex: z,
          name: zoneName,
          effect: initialEffect,
          lastActiveEffect: 'fixed',
          colorHex,
          speedMs: 4000,
          brightness: 100,
          supportedEffects,
          effectIndexMap,
          supportsNonVolatile: true,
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
      // 0x8071 getInfo (device mode): bytes 0..1 echo 0xFF, 0xFF; byte 2 is cluster_count
      const devInfo = await transport.sendV20(
        deviceIndex,
        rgbEffects.index,
        0x00,
        [0xff, 0xff, 0x00],
        { summary: 'RgbEffects::getDeviceInfo' },
      )
      const clusterCount = Math.max(1, Math.min(devInfo[2] ?? 1, 6))
      const zones: RgbZoneState[] = []
      let anyNonVolatile = false

      for (let c = 0; c < clusterCount; c++) {
        let effectIndexMap: Partial<Record<RgbEffectKind, number>> | undefined
        let supportedEffects: RgbEffectKind[] = [
          'disabled',
          'fixed',
          'breathing',
          'cycling',
          'wave',
        ]
        let clusterName =
          c === 0 ? 'Primary Cluster' : c === 1 ? 'Logo Cluster' : `Cluster ${c + 1}`
        let supportsNonVolatile = true

        try {
          // 0x8071 getInfo (cluster mode): [cluster_index, 0xFF, 0x00]
          // payload[2..4] = location (u16be), payload[4] = effects_number, payload[6] = effect_persistency
          const clusterInfo = await transport.sendV20(
            deviceIndex,
            rgbEffects.index,
            0x00,
            [c, 0xff, 0x00],
            { summary: `RgbEffects::getClusterInfo(${c})` },
          )
          const location = u16be(clusterInfo, 2)
          if (LOCATION_NAMES[location]) {
            clusterName = LOCATION_NAMES[location]
          }
          supportsNonVolatile = (clusterInfo[6] ?? 1) !== 0
          const effectCount = Math.min(clusterInfo[4] ?? 0, 16)

          if (effectCount > 0) {
            const discoveredMap: Partial<Record<RgbEffectKind, number>> = {}
            for (let e = 0; e < effectCount; e++) {
              try {
                // 0x8071 getInfo (effect mode): [cluster_index, effect_index, 0x00]
                // payload[2..4] = effect_id (u16be)
                const efInfo = await transport.sendV20(
                  deviceIndex,
                  rgbEffects.index,
                  0x00,
                  [c, e, 0x00],
                  { summary: `RgbEffects::getEffectInfo(${c}, ${e})` },
                )
                const effectId = u16be(efInfo, 2)
                const kind = mapColorLedEffectId(effectId)
                if (kind && (discoveredMap[kind] === undefined || effectId === 0x000a)) {
                  discoveredMap[kind] = e
                }
              } catch {
                break
              }
            }

            if (Object.keys(discoveredMap).length > 0) {
              effectIndexMap = discoveredMap
              supportedEffects = CANONICAL_EFFECT_ORDER.filter(
                (kind) =>
                  discoveredMap[kind] !== undefined ||
                  (kind === 'disabled' && discoveredMap.fixed !== undefined),
              )
            }
          }
        } catch {
          // Fall back to default cluster metadata if enumeration fails
        }

        if (supportsNonVolatile) anyNonVolatile = true
        zones.push({
          zoneIndex: c,
          name: clusterName,
          effect: 'fixed',
          lastActiveEffect: 'fixed',
          colorHex: '#8b5cf6',
          speedMs: 4000,
          brightness: 100,
          supportedEffects,
          effectIndexMap,
          supportsNonVolatile,
        })
      }

      return {
        featureId: 0x8071,
        supportsNonVolatile: anyNonVolatile,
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

const ZERO_EFFECT_PARAMS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const

/**
 * 0x8071 SwControlFlags: bit 0 = ALL_CLUSTERS (required before setRgbClusterEffect),
 * bit 1 = POWER_MODES (required before setPowerMode).
 */
const RGB_SW_CONTROL_ALL_CLUSTERS = 0x01

export async function claimRgbEffectsSwControl(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
): Promise<boolean> {
  const rgbEffects = features.find((f) => f.id === FEATURE_IDS.RGB_EFFECTS)
  if (!rgbEffects) return false

  let prevControl = 0x00
  let prevEvents = 0x00
  try {
    // 0x8071 fn 5 (manageSwControl): GetOrSet=0 reads current control & event flags
    const current = await transport.sendV20(
      deviceIndex,
      rgbEffects.index,
      0x05,
      [0x00, 0x00, 0x00],
      {
        timeoutMs: 1200,
        summary: 'RgbEffects::getSwControl',
      },
    )
    prevControl = current[1] ?? 0x00
    prevEvents = current[2] ?? 0x00
    if ((prevControl & RGB_SW_CONTROL_ALL_CLUSTERS) !== 0) {
      return true
    }
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 0x08) {
      throw err
    }
  }

  try {
    // 0x8071 fn 5 (manageSwControl): GetOrSet=1, control=(prev | ALL_CLUSTERS), events=prev
    await transport.sendV20(
      deviceIndex,
      rgbEffects.index,
      0x05,
      [0x01, prevControl | RGB_SW_CONTROL_ALL_CLUSTERS, prevEvents],
      {
        timeoutMs: 1200,
        summary: 'RgbEffects::setSwControl(ALL_CLUSTERS)',
      },
    )
    return true
  } catch (err: unknown) {
    // Re-throw if the wireless device is asleep/unreachable (HID++ 1.0 ResourceError 0x08)
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 0x08) {
      throw err
    }
    // Continue and attempt fn 0x01 setRgbClusterEffect directly if setSwControl is unsupported
    return false
  }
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
    effectIndexMap?: Partial<Record<RgbEffectKind, number>>
    supportsNonVolatile?: boolean
    skipSwControl?: boolean
  },
): Promise<void> {
  const isOff = params.effect === 'disabled' || params.brightness <= 0
  const [rawR, rawG, rawB] = hexToRgb(params.colorHex)
  const clampedBrightness = Math.max(0, Math.min(100, params.brightness))
  const scale = clampedBrightness / 100
  const r = isOff ? 0 : Math.round(rawR * scale)
  const g = isOff ? 0 : Math.round(rawG * scale)
  const b = isOff ? 0 : Math.round(rawB * scale)
  const speedHi = (params.speedMs >> 8) & 0xff
  const speedLo = params.speedMs & 0xff

  const colorLed = features.find((f) => f.id === FEATURE_IDS.COLOR_LED_EFFECTS)
  if (colorLed) {
    // 0x8070 setZoneEffect(zone, effectIndex, params[10], persistence)
    // persistence: 0 = Volatile (RAM), 1 = Volatile + NonVolatile (EEPROM)
    const persistence = params.persistToFlash ? 0x01 : 0x00
    const indexMap = params.effectIndexMap
    let effectIdx: number
    let effectParams: number[]

    if (isOff) {
      // Use native 0x0000 Disabled index when advertised; otherwise fall back to Fixed (#000000)
      if (indexMap && indexMap.disabled === undefined && indexMap.fixed !== undefined) {
        effectIdx = indexMap.fixed
      } else {
        effectIdx = indexMap?.disabled ?? EFFECT_ID_MAP.disabled
      }
      effectParams = [...ZERO_EFFECT_PARAMS]
    } else {
      effectIdx = indexMap?.[params.effect] ?? EFFECT_ID_MAP[params.effect]
      effectParams =
        params.effect === 'breathing'
          ? [r, g, b, speedHi, speedLo, 0x00, clampedBrightness, 0, 0, 0]
          : params.effect === 'cycling' || params.effect === 'wave'
            ? [0, 0, 0, 0, 0, speedHi, speedLo, clampedBrightness, 0, 0]
            : [r, g, b, 0, 0, 0, 0, 0, 0, 0]
    }

    await transport.sendV20(
      deviceIndex,
      colorLed.index,
      0x03,
      [params.zoneIndex, effectIdx, ...effectParams, persistence],
      {
        forceLong: true,
        summary: `ColorLedEffects::setZoneEffect(z=${params.zoneIndex}, ${isOff ? 'disabled' : params.effect}, ${params.persistToFlash ? 'EEPROM' : 'RAM'})`,
      },
    )
    return
  }

  const rgbEffects = features.find((f) => f.id === FEATURE_IDS.RGB_EFFECTS)
  if (rgbEffects) {
    if (!params.skipSwControl) {
      await claimRgbEffectsSwControl(transport, deviceIndex, features)
    }
    // flags: bit 0 = VOLATILE, bit 1 = NON_VOLATILE (only when cluster supports EEPROM persistency)
    const allowNv = params.persistToFlash && params.supportsNonVolatile !== false
    const flags = allowNv ? 0x03 : 0x01
    const indexMap = params.effectIndexMap
    let effectIdx: number
    let effectParams: number[]

    if (isOff) {
      // Use native 0x0000 Disabled index when advertised; otherwise fall back to Fixed (#000000)
      if (indexMap && indexMap.disabled === undefined && indexMap.fixed !== undefined) {
        effectIdx = indexMap.fixed
      } else {
        effectIdx = indexMap?.disabled ?? EFFECT_ID_MAP.disabled
      }
      effectParams = [...ZERO_EFFECT_PARAMS]
    } else {
      effectIdx = indexMap?.[params.effect] ?? EFFECT_ID_MAP[params.effect]
      effectParams =
        params.effect === 'breathing'
          ? [r, g, b, speedHi, speedLo, clampedBrightness, 0, 0, 0, 0]
          : params.effect === 'cycling' || params.effect === 'wave'
            ? [0, 0, 0, 0, 0, speedHi, speedLo, clampedBrightness, 0, 0]
            : [r, g, b, 0, 0, 0, 0, 0, 0, 0]
    }

    await transport.sendV20(
      deviceIndex,
      rgbEffects.index,
      0x01,
      [params.zoneIndex, effectIdx, ...effectParams, flags],
      {
        forceLong: true,
        summary: `RgbEffects::setRgbClusterEffect(c=${params.zoneIndex}, ${isOff ? 'disabled' : params.effect}, ${allowNv ? 'EEPROM' : 'RAM'})`,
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

const ONBOARD_USER_DIRECTORY_SECTOR = 0x0000
const ONBOARD_ROM_DIRECTORY_SECTOR = 0x0100
const ONBOARD_BUTTONS_OFFSET = 0x20
const ONBOARD_NAME_OFFSET = 0xa0
const ONBOARD_NAME_LEN = 48
const ONBOARD_UNNAMED_PLACEHOLDER = 'PROFILE_NAME_DEFAULT'

const ONBOARD_BUTTON_SLOTS: ReadonlyArray<{ cid: number; name: string }> = [
  { cid: 0x0050, name: 'Left Click' },
  { cid: 0x0051, name: 'Right Click' },
  { cid: 0x0052, name: 'Middle Click' },
  { cid: 0x0053, name: 'Back Button' },
  { cid: 0x0056, name: 'Forward Button' },
  { cid: 0x00fd, name: 'DPI Cycle' },
]

/**
 * Logitech HID++ 2.0 CRC-16-CCITT (seed 0xFFFF, polynomial 0x1021), matching libratbag hidpp_crc_ccitt.
 */
export function hidppCrcCcitt(data: Uint8Array, length = data.length): number {
  let crc = 0xffff
  for (let i = 0; i < length; i++) {
    const temp = ((crc >> 8) ^ (data[i] ?? 0)) & 0xff
    crc = (crc << 8) & 0xffff
    let quick = (temp ^ (temp >> 4)) & 0xffff
    crc = (crc ^ quick) & 0xffff
    quick = (quick << 5) & 0xffff
    crc = (crc ^ quick) & 0xffff
    quick = (quick << 7) & 0xffff
    crc = (crc ^ quick) & 0xffff
  }
  return crc
}

function isOnboardSectorValid(data: Uint8Array, sectorSize: number): boolean {
  if (sectorSize < 4 || data.length < sectorSize) return false
  const expected = hidppCrcCcitt(data, sectorSize - 2)
  const stored = u16be(data, sectorSize - 2)
  return expected === stored
}

async function readOnboardSector(
  transport: HidppTransport,
  deviceIndex: number,
  featureIndex: number,
  sector: number,
  sectorSize: number,
): Promise<Uint8Array> {
  const alignedLen = Math.max(sectorSize, Math.ceil(sectorSize / 16) * 16)
  const buf = new Uint8Array(alignedLen).fill(0xff)
  const sectorHi = (sector >> 8) & 0xff
  const sectorLo = sector & 0xff

  for (let offset = 0; offset < sectorSize; offset += 16) {
    // Firmware rejects reads past sectorSize - 16 when sectorSize is not 16-byte aligned (e.g. 255)
    const readOffset = sectorSize - offset < 16 ? sectorSize - 16 : offset
    const chunk = await transport.sendV20(
      deviceIndex,
      featureIndex,
      0x05,
      [sectorHi, sectorLo, (readOffset >> 8) & 0xff, readOffset & 0xff],
      {
        forceLong: true,
        summary: `OnboardProfiles::memoryRead(0x${sector.toString(16).padStart(4, '0')}+0x${readOffset.toString(16).padStart(2, '0')})`,
      },
    )
    buf.set(chunk.subarray(0, 16), readOffset)
  }

  return buf
}

async function writeOnboardSector(
  transport: HidppTransport,
  deviceIndex: number,
  featureIndex: number,
  sector: number,
  sectorSize: number,
  source: Uint8Array,
): Promise<void> {
  if (sector >= ONBOARD_ROM_DIRECTORY_SECTOR) {
    throw new Error(`Refusing to write read-only ROM sector 0x${sector.toString(16)}`)
  }
  const alignedLen = Math.max(sectorSize, Math.ceil(sectorSize / 16) * 16)
  const buf = new Uint8Array(alignedLen).fill(0xff)
  buf.set(source.subarray(0, Math.min(source.length, alignedLen)))

  const crc = hidppCrcCcitt(buf, sectorSize - 2)
  buf[sectorSize - 2] = (crc >> 8) & 0xff
  buf[sectorSize - 1] = crc & 0xff

  // 0x8100 fn 6: memoryAddrWrite(sector, subAddr=0, count=sectorSize)
  await transport.sendV20(
    deviceIndex,
    featureIndex,
    0x06,
    [(sector >> 8) & 0xff, sector & 0xff, 0x00, 0x00, (sectorSize >> 8) & 0xff, sectorSize & 0xff],
    {
      forceLong: true,
      summary: `OnboardProfiles::memoryAddrWrite(0x${sector.toString(16).padStart(4, '0')}, ${sectorSize}B)`,
    },
  )

  // 0x8100 fn 7: memoryWrite(16 bytes per frame)
  for (let offset = 0; offset < sectorSize; offset += 16) {
    const chunk = Array.from(buf.subarray(offset, offset + 16))
    await transport.sendV20(deviceIndex, featureIndex, 0x07, chunk, {
      forceLong: true,
      summary: `OnboardProfiles::memoryWrite(0x${sector.toString(16).padStart(4, '0')}+0x${offset.toString(16).padStart(2, '0')})`,
    })
  }

  // 0x8100 fn 8: memoryWriteEnd
  await transport.sendV20(deviceIndex, featureIndex, 0x08, [0, 0, 0], {
    summary: `OnboardProfiles::memoryWriteEnd(0x${sector.toString(16).padStart(4, '0')})`,
  })
}

function decodeUtf16LeProfileName(bytes: Uint8Array): string | undefined {
  const units: number[] = []
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const unit = (bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8)
    if (unit === 0x0000 || unit === 0xffff) break
    units.push(unit)
  }
  const name = String.fromCharCode(...units).trim()
  if (!name || name === ONBOARD_UNNAMED_PLACEHOLDER) return undefined
  return name
}

function parseOnboardDirectory(
  bytes: Uint8Array,
  maxEntries: number,
): Array<{ index: number; sector: number; enabled: boolean }> {
  const entries: Array<{ index: number; sector: number; enabled: boolean }> = []
  for (let i = 0; i < maxEntries && i * 4 + 3 < bytes.length; i++) {
    const sector = u16be(bytes, i * 4)
    if (sector === 0xffff) break
    const index = sector & 0x00ff
    if (index === 0) continue
    entries.push({
      index,
      sector,
      enabled: (bytes[i * 4 + 2] ?? 0) !== 0,
    })
  }
  return entries
}

export function decodeOnboardButtonBinding(
  buttonIndex: number,
  sectorData: Uint8Array,
  offset = ONBOARD_BUTTONS_OFFSET + buttonIndex * 4,
): OnboardButtonBinding {
  const b0 = sectorData[offset] ?? 0xff
  const b1 = sectorData[offset + 1] ?? 0xff
  const b2 = sectorData[offset + 2] ?? 0xff
  const b3 = sectorData[offset + 3] ?? 0xff
  const rawBytes: [number, number, number, number] = [b0, b1, b2, b3]
  const emptyMods: ModifierFlags = { ctrl: false, shift: false, alt: false, meta: false }

  if (b0 === 0xff) {
    return { buttonIndex, kind: 'disabled', code: 0, modifiers: emptyMods, rawBytes }
  }
  if (b0 === 0x80) {
    if (b1 === 0x01) {
      const mask = (b2 << 8) | b3
      let btn = 1
      for (let bit = 0; bit < 16; bit++) {
        if ((mask & (1 << bit)) !== 0) {
          btn = bit + 1
          break
        }
      }
      return { buttonIndex, kind: 'mouseButton', code: btn, modifiers: emptyMods, rawBytes }
    }
    if (b1 === 0x02) {
      return {
        buttonIndex,
        kind: 'keyboard',
        code: b3,
        modifiers: decodeModifiers(b2),
        rawBytes,
      }
    }
    if (b1 === 0x03) {
      return {
        buttonIndex,
        kind: 'consumerControl',
        code: (b2 << 8) | b3,
        modifiers: emptyMods,
        rawBytes,
      }
    }
  }
  if (b0 === 0x90) {
    return { buttonIndex, kind: 'special', code: b1, modifiers: emptyMods, rawBytes }
  }
  if (b0 === 0x00) {
    return { buttonIndex, kind: 'macro', code: b1, modifiers: emptyMods, rawBytes }
  }
  return { buttonIndex, kind: 'disabled', code: 0, modifiers: emptyMods, rawBytes }
}

export function encodeOnboardButtonBinding(
  kind: OnboardButtonActionKind,
  code: number,
  modifiers: ModifierFlags,
): [number, number, number, number] {
  switch (kind) {
    case 'mouseButton': {
      const btn = Math.max(1, Math.min(16, code))
      const mask = 1 << (btn - 1)
      return [0x80, 0x01, (mask >> 8) & 0xff, mask & 0xff]
    }
    case 'keyboard':
      return [0x80, 0x02, encodeModifiers(modifiers), code & 0xff]
    case 'consumerControl':
      return [0x80, 0x03, (code >> 8) & 0xff, code & 0xff]
    case 'special':
      return [0x90, code & 0xff, 0x00, 0x00]
    case 'macro':
      return [0x00, code & 0xff, 0x00, 0x00]
    default:
      return [0xff, 0xff, 0xff, 0xff]
  }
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
    const memoryModel = info[0] ?? 0
    const profileFormat = info[1] ?? 0
    const macroFormat = info[2] ?? 0
    const profileCount = Math.min(info[3] ?? 3, 5)
    const profileCountOob = info[4] ?? 1
    const buttonCount = Math.min(info[5] ?? 0, 16)
    const sectorCount = info[6] ?? 0
    const sectorSize = u16be(info, 7)

    const modeRes = await transport.sendV20(deviceIndex, onboard.index, 0x02, [0, 0, 0], {
      summary: 'OnboardProfiles::getMode',
    })
    const curRes = await transport.sendV20(deviceIndex, onboard.index, 0x04, [0, 0, 0], {
      summary: 'OnboardProfiles::getCurrentProfile',
    })

    const supportsButtonWrite =
      memoryModel === 1 &&
      profileFormat >= 1 &&
      profileFormat <= 5 &&
      buttonCount > 0 &&
      sectorSize >= 254 &&
      sectorSize <= 512

    const profiles: OnboardProfileInfo[] = Array.from({ length: profileCount }, (_, idx) => ({
      index: idx + 1,
      name: `Onboard Profile ${idx + 1}`,
      enabled: idx === 0,
      sector: idx + 1,
    }))

    if (supportsButtonWrite) {
      try {
        let dirEntries: Array<{ index: number; sector: number; enabled: boolean }> = []
        try {
          const userDir = await readOnboardSector(
            transport,
            deviceIndex,
            onboard.index,
            ONBOARD_USER_DIRECTORY_SECTOR,
            sectorSize,
          )
          if (isOnboardSectorValid(userDir, sectorSize)) {
            dirEntries = parseOnboardDirectory(userDir, profileCount)
          }
        } catch {
          // Some mice (e.g. G305) reject reading an unwritten user directory; fall back to ROM
        }

        if (dirEntries.length === 0) {
          const romDir = await readOnboardSector(
            transport,
            deviceIndex,
            onboard.index,
            ONBOARD_ROM_DIRECTORY_SECTOR,
            sectorSize,
          )
          dirEntries = parseOnboardDirectory(romDir, Math.max(profileCount, profileCountOob))
        }

        for (const entry of dirEntries) {
          const slot = profiles.find((p) => p.index === entry.index)
          if (slot) {
            slot.enabled = entry.enabled
            slot.sector = entry.sector
          }
        }

        // Read UTF-16LE profile names for enabled profiles (formats 2-5)
        if (profileFormat >= 2 && profileFormat <= 5) {
          for (const slot of profiles) {
            if (!slot.enabled || slot.sector === undefined) continue
            try {
              const nameBytes = new Uint8Array(ONBOARD_NAME_LEN)
              for (let off = 0; off < ONBOARD_NAME_LEN; off += 16) {
                const absOff = ONBOARD_NAME_OFFSET + off
                const chunk = await transport.sendV20(
                  deviceIndex,
                  onboard.index,
                  0x05,
                  [
                    (slot.sector >> 8) & 0xff,
                    slot.sector & 0xff,
                    (absOff >> 8) & 0xff,
                    absOff & 0xff,
                  ],
                  {
                    forceLong: true,
                    summary: `OnboardProfiles::readName(p=${slot.index})`,
                  },
                )
                nameBytes.set(chunk.subarray(0, 16), off)
              }
              const parsedName = decodeUtf16LeProfileName(nameBytes)
              if (parsedName) {
                slot.name = parsedName
              }
            } catch {
              // Keep default profile label
            }
          }
        }
      } catch {
        // Keep basic profile metadata if directory read fails
      }
    }

    return {
      mode: modeRes[0] === 2 ? 'host' : 'onboard',
      activeProfile: curRes[1] ? curRes[1] : null,
      profiles,
      memoryModel,
      profileFormat,
      macroFormat,
      profileCountOob,
      buttonCount,
      sectorCount,
      sectorSize,
      supportsButtonWrite,
    }
  } catch {
    return undefined
  }
}

async function readActiveOnboardProfileSector(
  transport: HidppTransport,
  deviceIndex: number,
  featureIndex: number,
  onboard: OnboardState,
): Promise<{ activeProfileIndex: number; sectorData: Uint8Array; fromRom: boolean }> {
  const sectorSize = onboard.sectorSize ?? 255
  const activeProfileIndex =
    onboard.activeProfile ?? onboard.profiles.find((p) => p.enabled)?.index ?? 1
  const romSector =
    ONBOARD_ROM_DIRECTORY_SECTOR +
    Math.min(activeProfileIndex, Math.max(1, onboard.profileCountOob ?? 1))

  // Prefer user flash sector if its CRC is valid; otherwise fall back to immutable factory ROM
  try {
    const userData = await readOnboardSector(
      transport,
      deviceIndex,
      featureIndex,
      activeProfileIndex,
      sectorSize,
    )
    if (isOnboardSectorValid(userData, sectorSize)) {
      return { activeProfileIndex, sectorData: userData, fromRom: false }
    }
  } catch {
    // Fall through to factory ROM baseline
  }

  const romData = await readOnboardSector(
    transport,
    deviceIndex,
    featureIndex,
    romSector,
    sectorSize,
  )
  return { activeProfileIndex, sectorData: romData, fromRom: true }
}

export async function readOnboardButtons(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  onboard: OnboardState,
): Promise<ButtonMappingEntry[]> {
  const feat = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!feat || !onboard.supportsButtonWrite || !onboard.buttonCount || !onboard.sectorSize) {
    return []
  }

  try {
    const { sectorData } = await readActiveOnboardProfileSector(
      transport,
      deviceIndex,
      feat.index,
      onboard,
    )
    const buttons: ButtonMappingEntry[] = []
    for (let i = 0; i < onboard.buttonCount; i++) {
      const slotMeta = ONBOARD_BUTTON_SLOTS[i] ?? {
        cid: 0x8100 + i,
        name: `Button ${i + 1}`,
      }
      const binding = decodeOnboardButtonBinding(i, sectorData)
      buttons.push({
        cid: slotMeta.cid,
        name: slotMeta.name,
        defaultTaskId: slotMeta.cid,
        reprogrammable: true,
        divertable: false,
        group: 1,
        groupMask: 0x01,
        cidRemap: null,
        onboardBinding: binding,
      })
    }
    return buttons
  } catch {
    return []
  }
}

async function ensureOnboardUserDirectoryEnabled(
  transport: HidppTransport,
  deviceIndex: number,
  featureIndex: number,
  onboard: OnboardState,
  activeProfileIndex: number,
): Promise<void> {
  const sectorSize = onboard.sectorSize ?? 255
  const profileCount = onboard.profiles.length

  let existingDir: Uint8Array | null = null
  try {
    const candidate = await readOnboardSector(
      transport,
      deviceIndex,
      featureIndex,
      ONBOARD_USER_DIRECTORY_SECTOR,
      sectorSize,
    )
    if (isOnboardSectorValid(candidate, sectorSize)) {
      existingDir = candidate
    }
  } catch {
    existingDir = null
  }

  if (existingDir) {
    const entries = parseOnboardDirectory(existingDir, profileCount)
    const activeEntry = entries.find((e) => e.sector === activeProfileIndex && e.enabled)
    if (activeEntry) {
      return
    }
  }

  // Initialize or update the user directory sector (0x0000) to enable the written user profile
  const alignedLen = Math.max(sectorSize, Math.ceil(sectorSize / 16) * 16)
  const dir = new Uint8Array(alignedLen).fill(0xff)
  let pos = 0
  for (let i = 0; i < profileCount; i++) {
    const profileIdx = i + 1
    const wasEnabled = existingDir
      ? parseOnboardDirectory(existingDir, profileCount).some(
          (e) => e.sector === profileIdx && e.enabled,
        )
      : false
    dir[pos++] = 0x00
    dir[pos++] = profileIdx & 0xff
    dir[pos++] = profileIdx === activeProfileIndex || wasEnabled ? 0x01 : 0x00
    dir[pos++] = 0x00
  }
  dir[pos++] = 0xff
  dir[pos++] = 0xff
  dir[pos++] = 0x00
  dir[pos++] = 0x00

  await writeOnboardSector(
    transport,
    deviceIndex,
    featureIndex,
    ONBOARD_USER_DIRECTORY_SECTOR,
    sectorSize,
    dir,
  )
}

export async function writeOnboardButtonBinding(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  onboard: OnboardState,
  buttonIndex: number,
  rawAction: [number, number, number, number],
): Promise<OnboardButtonBinding> {
  const feat = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!feat || !onboard.supportsButtonWrite || !onboard.buttonCount || !onboard.sectorSize) {
    throw new Error('Device onboard profile format is not supported for button writes')
  }
  if (buttonIndex < 0 || buttonIndex >= onboard.buttonCount) {
    throw new Error(`Button index ${buttonIndex} out of range`)
  }

  const sectorSize = onboard.sectorSize
  const { activeProfileIndex, sectorData } = await readActiveOnboardProfileSector(
    transport,
    deviceIndex,
    feat.index,
    onboard,
  )

  const patched = new Uint8Array(sectorData)
  const offset = ONBOARD_BUTTONS_OFFSET + buttonIndex * 4
  patched[offset] = rawAction[0]
  patched[offset + 1] = rawAction[1]
  patched[offset + 2] = rawAction[2]
  patched[offset + 3] = rawAction[3]

  // Write ONLY the user profile sector (never ROM 0x0100+) with recomputed CRC-16-CCITT
  await writeOnboardSector(
    transport,
    deviceIndex,
    feat.index,
    activeProfileIndex,
    sectorSize,
    patched,
  )

  await ensureOnboardUserDirectoryEnabled(
    transport,
    deviceIndex,
    feat.index,
    onboard,
    activeProfileIndex,
  )

  // Re-activate profile so firmware immediately reloads the updated binding into active RAM
  if (onboard.mode === 'onboard') {
    await writeOnboardProfile(transport, deviceIndex, features, activeProfileIndex)
  }

  return decodeOnboardButtonBinding(buttonIndex, patched)
}

export async function resetOnboardButtonBinding(
  transport: HidppTransport,
  deviceIndex: number,
  features: FeatureEntry[],
  onboard: OnboardState,
  buttonIndex: number,
): Promise<OnboardButtonBinding> {
  const feat = features.find((f) => f.id === FEATURE_IDS.ONBOARD_PROFILES)
  if (!feat || !onboard.supportsButtonWrite || !onboard.buttonCount || !onboard.sectorSize) {
    throw new Error('Device onboard profile format is not supported for button reset')
  }

  const activeProfileIndex =
    onboard.activeProfile ?? onboard.profiles.find((p) => p.enabled)?.index ?? 1
  const romSector =
    ONBOARD_ROM_DIRECTORY_SECTOR +
    Math.min(activeProfileIndex, Math.max(1, onboard.profileCountOob ?? 1))

  // Read the factory default 4 bytes directly from the device's immutable ROM profile
  const romData = await readOnboardSector(
    transport,
    deviceIndex,
    feat.index,
    romSector,
    onboard.sectorSize,
  )
  const offset = ONBOARD_BUTTONS_OFFSET + buttonIndex * 4
  const defaultAction: [number, number, number, number] = [
    romData[offset] ?? 0xff,
    romData[offset + 1] ?? 0xff,
    romData[offset + 2] ?? 0xff,
    romData[offset + 3] ?? 0xff,
  ]

  return writeOnboardButtonBinding(
    transport,
    deviceIndex,
    features,
    onboard,
    buttonIndex,
    defaultAction,
  )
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
