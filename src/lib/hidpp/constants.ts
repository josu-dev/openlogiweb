export const LOGITECH_VENDOR_ID = 0x046d

export const LINUX_UDEV_SNIPPET = `echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="046d", TAG+="uaccess"
SUBSYSTEM=="hidraw", KERNELS=="*:046D:*", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-openlogi-web.rules && sudo udevadm control --reload-rules && sudo udevadm trigger`

/**
 * Logitech vendor HID collections carrying HID++ traffic.
 * Mirrors openlogi-hid's HIDPP_LONG_COLLECTIONS so WebHID can legally open
 * vendor-defined usage pages without colliding with OS-protected mouse/keyboard pages.
 */
export const WEBHID_FILTERS: HIDDeviceFilter[] = [
  // USB direct, Unifying / Bolt / Lightspeed receivers, Bluetooth Classic
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff00, usage: 0x0002 },
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff00, usage: 0x0001 },
  // BLE-direct HID++ (long-only)
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff43, usage: 0x0202 },
  // Wired G-series keyboards (long + very-long)
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff43, usage: 0x0602 },
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff43, usage: 0x0604 },
  // MX Creative Keypad
  { vendorId: LOGITECH_VENDOR_ID, usagePage: 0xff43, usage: 0x1a02 },
]

export const SHORT_REPORT_ID = 0x10
export const SHORT_PAYLOAD_LEN = 6 // 7 bytes total including report ID
export const LONG_REPORT_ID = 0x11
export const LONG_PAYLOAD_LEN = 19 // 20 bytes total including report ID
export const VERY_LONG_REPORT_ID = 0x12
export const VERY_LONG_PAYLOAD_LEN = 63 // 64 bytes total including report ID

export const DIRECT_DEVICE_INDEX = 0xff
export const RECEIVER_DEVICE_INDEX = 0xff

/**
 * Software ID for HID++ 2.0 request/response correlation.
 * Never use 0x01 — reserved by Linux's hid-logitech-hidpp kernel driver.
 */
export const DEFAULT_SW_ID = 0x0a

export const RECEIVER_PIDS: Record<
  number,
  { name: string; brand: 'Bolt' | 'Unifying' | 'Lightspeed' | 'Nano'; slots: number }
> = {
  0xc548: { name: 'Logi Bolt Receiver', brand: 'Bolt', slots: 6 },
  0xc52b: { name: 'Logitech Unifying Receiver', brand: 'Unifying', slots: 6 },
  0xc532: { name: 'Logitech Unifying Receiver', brand: 'Unifying', slots: 6 },
  0xc539: { name: 'Logitech Lightspeed Receiver', brand: 'Lightspeed', slots: 6 },
  0xc53a: { name: 'POWERPLAY Lightspeed Receiver', brand: 'Lightspeed', slots: 6 },
  0xc53d: { name: 'Lightspeed Receiver (G613)', brand: 'Lightspeed', slots: 6 },
  0xc53f: { name: 'Lightspeed Nano Receiver (G305)', brand: 'Lightspeed', slots: 1 },
  0xc541: { name: 'Lightspeed Receiver (G915)', brand: 'Lightspeed', slots: 6 },
  0xc545: { name: 'Lightspeed Receiver (G502 X / Pro)', brand: 'Lightspeed', slots: 6 },
  0xc547: { name: 'Lightspeed Receiver (PRO X / G915 TKL)', brand: 'Lightspeed', slots: 6 },
  0xc54d: { name: 'Lightspeed Receiver (PRO X 2 DEX)', brand: 'Lightspeed', slots: 6 },
  0xc534: { name: 'Logitech Nano Receiver', brand: 'Nano', slots: 2 },
  0xc537: { name: 'Logitech Nano Receiver (G602)', brand: 'Nano', slots: 1 },
  0xc53e: { name: 'Logitech Nano Receiver (Spotlight)', brand: 'Nano', slots: 1 },
}

/**
 * Known Logitech G gaming USB PIDs and wireless WPIDs (cross-checked against openlogi fixtures).
 * Used to enhance display names and match 3D models on real WebHID connections.
 */
export const KNOWN_GAMING_PIDS: Record<
  number,
  { name: string; kind: 'mouse' | 'keyboard' | 'headset' }
> = {
  // Mice
  0xc08b: { name: 'Logitech G502 HERO', kind: 'mouse' },
  0xc08d: { name: 'Logitech G502 LIGHTSPEED', kind: 'mouse' },
  0x407f: { name: 'Logitech G502 LIGHTSPEED', kind: 'mouse' },
  0x409f: { name: 'Logitech G502 X LIGHTSPEED', kind: 'mouse' },
  0xc098: { name: 'Logitech G502 X LIGHTSPEED', kind: 'mouse' },
  0x4093: { name: 'Logitech G PRO X SUPERLIGHT', kind: 'mouse' },
  0x40b8: { name: 'Logitech G PRO X SUPERLIGHT 2 DEX', kind: 'mouse' },
  0xc088: { name: 'Logitech G PRO Wireless', kind: 'mouse' },
  0x4079: { name: 'Logitech G PRO Wireless', kind: 'mouse' },
  0x4074: { name: 'Logitech G305 LIGHTSPEED', kind: 'mouse' },
  0xc092: { name: 'Logitech G203 LIGHTSYNC', kind: 'mouse' },
  0xc084: { name: 'Logitech G203 Prodigy', kind: 'mouse' },
  0xc090: { name: 'Logitech G703 LIGHTSPEED HERO', kind: 'mouse' },
  0x4086: { name: 'Logitech G703 LIGHTSPEED HERO', kind: 'mouse' },
  0xc087: { name: 'Logitech G703 LIGHTSPEED', kind: 'mouse' },
  0x4070: { name: 'Logitech G703 LIGHTSPEED', kind: 'mouse' },
  0x406c: { name: 'Logitech G603 LIGHTSPEED', kind: 'mouse' },
  0x4085: { name: 'Logitech G604 LIGHTSPEED', kind: 'mouse' },
  0xb024: { name: 'Logitech G604 LIGHTSPEED', kind: 'mouse' },
  // Keyboards
  0xc33c: { name: 'Logitech G512 / G513 Carbon RGB', kind: 'keyboard' },
  0xc339: { name: 'Logitech G PRO Gaming Keyboard', kind: 'keyboard' },
  0xc33f: { name: 'Logitech G815 LIGHTSYNC', kind: 'keyboard' },
  0x407c: { name: 'Logitech G915 LIGHTSPEED', kind: 'keyboard' },
  0x408e: { name: 'Logitech G915 TKL LIGHTSPEED', kind: 'keyboard' },
  0xc343: { name: 'Logitech G915 TKL LIGHTSPEED', kind: 'keyboard' },
  // Headsets
  0x0adf: { name: 'Logitech G435 LIGHTSPEED', kind: 'headset' },
  0x0ab5: { name: 'Logitech G733 LIGHTSPEED', kind: 'headset' },
  0x0b1f: { name: 'Logitech G733 LIGHTSPEED', kind: 'headset' },
}

export const FEATURE_IDS = {
  ROOT: 0x0000,
  FEATURE_SET: 0x0001,
  DEVICE_INFORMATION: 0x0003,
  DEVICE_TYPE_AND_NAME: 0x0005,
  DEVICE_FRIENDLY_NAME: 0x0007,
  BATTERY_STATUS: 0x1000,
  BATTERY_VOLTAGE: 0x1001,
  UNIFIED_BATTERY: 0x1004,
  LED_CONTROL: 0x1300,
  CHANGE_HOST: 0x1814,
  HOSTS_INFO: 0x1815,
  BACKLIGHT2: 0x1982,
  REPROG_CONTROLS_V4: 0x1b04,
  PERSISTENT_REMAPPABLE_ACTION: 0x1c00,
  ADC_MEASUREMENT: 0x1f20,
  SMARTSHIFT: 0x2110,
  SMARTSHIFT_ENHANCED: 0x2111,
  HIRES_WHEEL: 0x2121,
  THUMBWHEEL: 0x2150,
  ADJUSTABLE_DPI: 0x2201,
  EXTENDED_ADJUSTABLE_DPI: 0x2202,
  REPORT_RATE: 0x8060,
  EXTENDED_REPORT_RATE: 0x8061,
  COLOR_LED_EFFECTS: 0x8070,
  RGB_EFFECTS: 0x8071,
  PER_KEY_LIGHTING: 0x8080,
  PER_KEY_LIGHTING_V2: 0x8081,
  ONBOARD_PROFILES: 0x8100,
  MOUSE_BUTTON_SPY: 0x8110,
} as const

export const KNOWN_FEATURE_NAMES: Record<number, string> = {
  0x0000: 'Root',
  0x0001: 'FeatureSet',
  0x0003: 'DeviceInformation',
  0x0005: 'DeviceTypeAndName',
  0x0007: 'DeviceFriendlyName',
  0x0020: 'ConfigChange',
  0x1000: 'BatteryStatus',
  0x1001: 'BatteryVoltage',
  0x1004: 'UnifiedBattery',
  0x1300: 'LedControl',
  0x1814: 'ChangeHost',
  0x1815: 'HostsInfo',
  0x1982: 'Backlight2',
  0x1990: 'Illumination',
  0x19b0: 'HapticFeedback',
  0x1b04: 'ReprogControlsV4',
  0x1c00: 'PersistentRemappableAction',
  0x1d4b: 'WirelessDeviceStatus',
  0x1f20: 'AdcMeasurement',
  0x2110: 'SmartShiftWheel',
  0x2111: 'SmartShiftWheelEnhanced',
  0x2121: 'HiResWheel',
  0x2150: 'Thumbwheel',
  0x2200: 'MousePointer',
  0x2201: 'AdjustableDpi',
  0x2202: 'ExtendedAdjustableDpi',
  0x2205: 'PointerMotionScaling',
  0x40a3: 'FnInversionMultiHost',
  0x4531: 'MultiPlatform',
  0x8010: 'GamingGKeys',
  0x8040: 'BrightnessControl',
  0x8060: 'AdjustableReportRate',
  0x8061: 'ExtendedAdjustableReportRate',
  0x8070: 'ColorLedEffects',
  0x8071: 'RgbEffects',
  0x8080: 'PerKeyLighting',
  0x8081: 'PerKeyLighting2',
  0x8090: 'ModeStatus',
  0x8100: 'OnboardProfiles',
  0x8110: 'MouseButtonSpy',
  0x8300: 'Sidetone',
  0x8310: 'Equalizer',
}

export const HIDPP20_ERROR_NAMES: Record<number, string> = {
  0x00: 'NoError',
  0x01: 'Unknown',
  0x02: 'InvalidArgument',
  0x03: 'OutOfRange',
  0x04: 'HwError',
  0x05: 'LogitechInternal',
  0x06: 'InvalidFeatureIndex',
  0x07: 'InvalidFunctionId',
  0x08: 'Busy',
  0x09: 'Unsupported',
}

export const DEVICE_TYPE_NAMES: Record<
  number,
  'keyboard' | 'mouse' | 'trackball' | 'touchpad' | 'headset' | 'other'
> = {
  0: 'keyboard',
  1: 'other',
  2: 'other',
  3: 'mouse',
  4: 'touchpad',
  5: 'trackball',
  6: 'other',
  7: 'other',
  8: 'headset',
}

export const CONTROL_ID_NAMES: Record<number, string> = {
  0x0050: 'Left Click',
  0x0051: 'Right Click',
  0x0052: 'Middle Click',
  0x0053: 'Back Button',
  0x0056: 'Forward Button',
  0x005b: 'Wheel Left Tilt',
  0x005d: 'Wheel Right Tilt',
  0x00bd: 'Back (Multi-Platform)',
  0x00c3: 'Gesture / Thumb Button',
  0x00c4: 'SmartShift / Mode Toggle',
  0x00ce: 'Back (Alternate)',
  0x00cf: 'Forward (Multi-Platform)',
  0x00d7: 'Easy-Switch / Host Button',
  0x00db: 'Back (Generic)',
  0x00ed: 'DPI Shift / Sniper',
  0x00fd: 'DPI Cycle',
  0x0100: 'G1 Key',
  0x0101: 'G2 Key',
  0x0102: 'G3 Key',
  0x0103: 'G4 Key',
  0x0104: 'G5 Key',
  0x0190: 'Haptic Sense Panel',
}

/**
 * Standard USB HID Keyboard Usage IDs (Usage Page 0x07) for 0x1C00 PersistentRemappableAction
 */
export const HID_KEYBOARD_USAGES: Array<{ code: number; label: string }> = [
  { code: 0x04, label: 'A' },
  { code: 0x05, label: 'B' },
  { code: 0x06, label: 'C' },
  { code: 0x07, label: 'D' },
  { code: 0x08, label: 'E' },
  { code: 0x09, label: 'F' },
  { code: 0x0a, label: 'G' },
  { code: 0x0b, label: 'H' },
  { code: 0x0c, label: 'I' },
  { code: 0x0d, label: 'J' },
  { code: 0x0e, label: 'K' },
  { code: 0x0f, label: 'L' },
  { code: 0x10, label: 'M' },
  { code: 0x11, label: 'N' },
  { code: 0x12, label: 'O' },
  { code: 0x13, label: 'P' },
  { code: 0x14, label: 'Q' },
  { code: 0x15, label: 'R' },
  { code: 0x16, label: 'S' },
  { code: 0x17, label: 'T' },
  { code: 0x18, label: 'U' },
  { code: 0x19, label: 'V' },
  { code: 0x1a, label: 'W' },
  { code: 0x1b, label: 'X' },
  { code: 0x1c, label: 'Y' },
  { code: 0x1d, label: 'Z' },
  { code: 0x1e, label: '1' },
  { code: 0x1f, label: '2' },
  { code: 0x20, label: '3' },
  { code: 0x21, label: '4' },
  { code: 0x22, label: '5' },
  { code: 0x28, label: 'Enter' },
  { code: 0x29, label: 'Escape' },
  { code: 0x2a, label: 'Backspace' },
  { code: 0x2b, label: 'Tab' },
  { code: 0x2c, label: 'Space' },
  { code: 0x3a, label: 'F1' },
  { code: 0x3b, label: 'F2' },
  { code: 0x3c, label: 'F3' },
  { code: 0x3d, label: 'F4' },
  { code: 0x3e, label: 'F5' },
  { code: 0x3f, label: 'F6' },
  { code: 0x40, label: 'F7' },
  { code: 0x41, label: 'F8' },
  { code: 0x42, label: 'F9' },
  { code: 0x43, label: 'F10' },
  { code: 0x44, label: 'F11' },
  { code: 0x45, label: 'F12' },
  { code: 0x49, label: 'Insert' },
  { code: 0x4a, label: 'Home' },
  { code: 0x4b, label: 'Page Up' },
  { code: 0x4c, label: 'Delete' },
  { code: 0x4d, label: 'End' },
  { code: 0x4e, label: 'Page Down' },
  { code: 0x4f, label: 'Right Arrow' },
  { code: 0x50, label: 'Left Arrow' },
  { code: 0x51, label: 'Down Arrow' },
  { code: 0x52, label: 'Up Arrow' },
]

export const HID_CONSUMER_USAGES: Array<{ code: number; label: string }> = [
  { code: 0x00cd, label: 'Play / Pause' },
  { code: 0x00b5, label: 'Next Track' },
  { code: 0x00b6, label: 'Previous Track' },
  { code: 0x00e2, label: 'Mute' },
  { code: 0x00e9, label: 'Volume Up' },
  { code: 0x00ea, label: 'Volume Down' },
  { code: 0x0224, label: 'Browser Back' },
  { code: 0x0225, label: 'Browser Forward' },
  { code: 0x0227, label: 'Browser Refresh' },
]

export const HID_MOUSE_BUTTONS: Array<{ code: number; label: string }> = [
  { code: 1, label: 'Left Click (Btn 1)' },
  { code: 2, label: 'Right Click (Btn 2)' },
  { code: 3, label: 'Middle Click (Btn 3)' },
  { code: 4, label: 'Back (Btn 4)' },
  { code: 5, label: 'Forward (Btn 5)' },
]

/**
 * Logitech HID++ 0x8100 OnboardProfiles special button actions (binding type 0x90).
 * Verified against libratbag hidpp20.h HIDPP20_BUTTON_SPECIAL_*.
 */
export const HID_ONBOARD_SPECIAL_ACTIONS: Array<{ code: number; label: string }> = [
  { code: 0x05, label: 'DPI Cycle' },
  { code: 0x03, label: 'DPI Up' },
  { code: 0x04, label: 'DPI Down' },
  { code: 0x07, label: 'DPI Shift' },
  { code: 0x06, label: 'Default DPI' },
  { code: 0x0a, label: 'Profile Cycle' },
  { code: 0x08, label: 'Next Profile' },
  { code: 0x09, label: 'Previous Profile' },
  { code: 0x0b, label: 'G-Shift' },
  { code: 0x01, label: 'Wheel Left Tilt' },
  { code: 0x02, label: 'Wheel Right Tilt' },
]
