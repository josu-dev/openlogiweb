export type DeviceKind = 'mouse' | 'keyboard' | 'trackball' | 'touchpad' | 'headset' | 'other'
export type TransportKind =
  | 'usb'
  | 'receiver-bolt'
  | 'receiver-unifying'
  | 'receiver-lightspeed'
  | 'bluetooth'
  | 'virtual'

export interface FeatureEntry {
  id: number
  index: number
  name: string
  version: number
}

export interface BatteryInfo {
  level: number
  charging: boolean
  sourceFeature: number
  voltageMv?: number
}

export interface DpiState {
  featureId: 0x2201 | 0x2202
  currentX: number
  currentY: number
  defaultX?: number
  min: number
  max: number
  step: number
  supportedValues: number[]
  independentXY: boolean
  supportsLod: boolean
  lod?: 'low' | 'medium' | 'high'
}

export type RgbEffectKind = 'disabled' | 'fixed' | 'breathing' | 'cycling' | 'wave'

export interface RgbZoneState {
  zoneIndex: number
  name: string
  effect: RgbEffectKind
  colorHex: string
  speedMs: number
  brightness: number
  supportedEffects: RgbEffectKind[]
}

export interface RgbState {
  featureId: 0x8070 | 0x8071
  supportsNonVolatile: boolean
  swControlActive: boolean
  zones: RgbZoneState[]
}

export type PersistentActionKind = 'empty' | 'keyboard' | 'mouseButton' | 'consumerControl'

export interface ModifierFlags {
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}

export interface ButtonMappingEntry {
  cid: number
  name: string
  defaultTaskId: number
  reprogrammable: boolean
  divertable: boolean
  group: number
  groupMask: number
  /** Active hardware CID-to-CID remap via 0x1B04 (null = default) */
  cidRemap: number | null
  /** Active persistent action via 0x1C00 (if device supports 0x1C00) */
  persistentAction?: {
    host: number
    kind: PersistentActionKind
    usageCode: number
    modifiers: ModifierFlags
    isRemapped: boolean
  }
}

export interface OnboardProfileInfo {
  index: number
  name: string
  enabled: boolean
}

export interface OnboardState {
  mode: 'onboard' | 'host'
  activeProfile: number | null
  profiles: OnboardProfileInfo[]
}

export interface ReportRateState {
  featureId: 0x8060 | 0x8061
  currentHz: number
  supportedHz: number[]
}

export interface OpenLogiDevice {
  id: string
  /** 4-byte unique hardware serial from HID++ 0x0003 DeviceInformation (hex string) */
  unitId?: string
  name: string
  kind: DeviceKind
  transport: TransportKind
  isDemo: boolean
  productId: number
  deviceIndex: number
  protocolVersion: string
  receiverName?: string
  battery?: BatteryInfo
  features: FeatureEntry[]
  dpi?: DpiState
  rgb?: RgbState
  buttons: ButtonMappingEntry[]
  supportsPersistentRemap: boolean
  onboard?: OnboardState
  reportRate?: ReportRateState
}

export interface PacketLogEntry {
  id: string
  timestamp: number
  direction: 'tx' | 'rx'
  deviceId: string
  reportId: number
  bytes: number[]
  summary: string
}

export interface ApplyDpiPayload {
  deviceId: string
  dpiX: number
  dpiY: number
  lod?: 'low' | 'medium' | 'high'
}

export interface ApplyRgbPayload {
  deviceId: string
  zoneIndex: number
  effect: RgbEffectKind
  colorHex: string
  speedMs: number
  brightness: number
  persistToFlash: boolean
}

export interface ApplyButtonMappingPayload {
  deviceId: string
  cid: number
  mode: 'persistent' | 'cid-remap'
  host?: number
  kind?: PersistentActionKind
  usageCode?: number
  modifiers?: ModifierFlags
  targetCid?: number | null
}
