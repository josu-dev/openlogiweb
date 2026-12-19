export type DeviceKind =
  | 'mouse'
  | 'keyboard'
  | 'trackball'
  | 'touchpad'
  | 'headset'
  | 'camera'
  | 'other'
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
  /** Last non-disabled effect for restoring lighting when toggling RGB back on */
  lastActiveEffect?: Exclude<RgbEffectKind, 'disabled'>
  colorHex: string
  speedMs: number
  brightness: number
  supportedEffects: RgbEffectKind[]
  /** Per-zone hardware effect table index discovered via 0x8070/0x8071 getInfo */
  effectIndexMap?: Partial<Record<RgbEffectKind, number>>
  /** Whether this specific zone/cluster supports EEPROM persistence */
  supportsNonVolatile?: boolean
}

export interface RgbState {
  featureId: 0x8070 | 0x8071
  supportsNonVolatile: boolean
  swControlActive: boolean
  zones: RgbZoneState[]
}

export type PersistentActionKind = 'empty' | 'keyboard' | 'mouseButton' | 'consumerControl'

export type OnboardButtonActionKind =
  | 'mouseButton'
  | 'keyboard'
  | 'consumerControl'
  | 'special'
  | 'macro'
  | 'disabled'

export interface OnboardButtonBinding {
  /** 0-based button index in the 0x8100 profile button table */
  buttonIndex: number
  kind: OnboardButtonActionKind
  /** Mouse button number (1-16), HID key usage, consumer usage, or special opcode */
  code: number
  modifiers: ModifierFlags
  /** Raw 4-byte hardware descriptor (preserved for macros / unknown opcodes) */
  rawBytes: [number, number, number, number]
}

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
  /** Active onboard flash binding via 0x8100 OnboardProfiles (Logitech G gaming mice) */
  onboardBinding?: OnboardButtonBinding
}

export interface OnboardProfileInfo {
  index: number
  name: string
  enabled: boolean
  sector?: number
}

export interface OnboardState {
  mode: 'onboard' | 'host'
  activeProfile: number | null
  profiles: OnboardProfileInfo[]
  memoryModel?: number
  profileFormat?: number
  macroFormat?: number
  profileCountOob?: number
  buttonCount?: number
  sectorCount?: number
  sectorSize?: number
  /** True when the 0x8100 profile binary format is verified safe for read/write button editing */
  supportsButtonWrite?: boolean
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
  /** Device product/model ID (prefers 0x0003 modelId/WPID over receiver USB PID) */
  productId: number
  /** All non-zero 16-bit model IDs reported by 0x0003 DeviceInformation */
  modelIds?: number[]
  /** USB PID of the receiver when connected through a Bolt/Unifying/Lightspeed/Nano receiver */
  receiverProductId?: number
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

export interface ApplyRgbPowerPayload {
  deviceId: string
  enabled: boolean
  persistToFlash: boolean
}

export interface ApplyButtonMappingPayload {
  deviceId: string
  cid: number
  mode: 'persistent' | 'cid-remap' | 'onboard'
  host?: number
  kind?: PersistentActionKind
  onboardKind?: OnboardButtonActionKind
  buttonIndex?: number
  usageCode?: number
  modifiers?: ModifierFlags
  targetCid?: number | null
}
