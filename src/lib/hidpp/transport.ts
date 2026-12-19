import {
  DEFAULT_SW_ID,
  HIDPP20_ERROR_NAMES,
  LONG_PAYLOAD_LEN,
  LONG_REPORT_ID,
  SHORT_PAYLOAD_LEN,
  SHORT_REPORT_ID,
} from './constants'
import type { PacketLogEntry } from './types'

export class HidppError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message)
    this.name = 'HidppError'
  }
}

export class HidppOpenError extends HidppError {
  constructor(
    public readonly deviceName: string,
    public readonly causeMessage: string,
  ) {
    super(
      `Failed to open "${deviceName}" (${causeMessage}). On Linux, Chromium needs udev uaccess permission on /dev/hidraw* for vendor 046d.`,
    )
    this.name = 'HidppOpenError'
  }
}

type PendingRequest =
  | {
      kind: 'v20'
      deviceIndex: number
      matchAnyDeviceIndex?: boolean
      featureIndex: number
      functionId: number
      swId: number
      resolve: (result: { deviceIndex: number; payload: Uint8Array }) => void
      reject: (err: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  | {
      kind: 'v10'
      deviceIndex: number
      subId: number
      registerAddress: number
      echoByte?: number
      resolve: (result: { deviceIndex: number; payload: Uint8Array }) => void
      reject: (err: Error) => void
      timer: ReturnType<typeof setTimeout>
    }

export type PacketListener = (entry: PacketLogEntry) => void

export function isWebHidSupported(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator && !!navigator.hid
}

export function hexBytes(bytes: Uint8Array | number[]): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
}

export function getDeviceReportIds(device: HIDDevice): Set<number> {
  const reportIds = new Set<number>()
  for (const col of device.collections) {
    for (const r of col.outputReports ?? []) {
      if (typeof r.reportId === 'number') reportIds.add(r.reportId)
    }
    for (const r of col.inputReports ?? []) {
      if (typeof r.reportId === 'number') reportIds.add(r.reportId)
    }
  }
  return reportIds
}

/**
 * HID++ 2.0 feature reads (0x0003 DeviceInfo, 0x0005 Name, 0x2201 DPI list,
 * 0x1B04/0x1C00 buttons, 0x8070/0x8071 RGB) require 20-byte Long reports (0x11).
 * Short-only (0x10) split collections can respond to ping but fail every long read,
 * producing degraded "USB Receiver" ghost entries.
 */
export function supportsHidppLongReports(device: HIDDevice): boolean {
  const reportIds = getDeviceReportIds(device)
  return reportIds.size === 0 || reportIds.has(LONG_REPORT_ID)
}

export class HidppTransport {
  private readonly pending: PendingRequest[] = []
  private readonly supportsShort: boolean
  private readonly supportsLong: boolean
  private readonly swId: number
  private readonly boundOnInputReport: (event: HIDInputReportEvent) => void
  private readonly logId: string
  private readonly onPacket?: PacketListener
  private txQueue: Promise<unknown> = Promise.resolve()

  constructor(
    public readonly device: HIDDevice,
    options?: { swId?: number; logId?: string; onPacket?: PacketListener },
  ) {
    this.swId = options?.swId ?? DEFAULT_SW_ID
    this.logId = options?.logId ?? `hid-${device.productId.toString(16)}`
    this.onPacket = options?.onPacket

    const reportIds = getDeviceReportIds(device)

    this.supportsShort = reportIds.has(SHORT_REPORT_ID)
    this.supportsLong = reportIds.has(LONG_REPORT_ID) || !this.supportsShort

    this.boundOnInputReport = this.handleInputReport.bind(this)
  }

  async open(): Promise<void> {
    if (!this.device.opened) {
      try {
        await this.device.open()
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        throw new HidppOpenError(this.device.productName || 'Logitech device', msg)
      }
    }
    this.device.addEventListener('inputreport', this.boundOnInputReport)
  }

  async close(closeDevice = true): Promise<void> {
    this.device.removeEventListener('inputreport', this.boundOnInputReport)
    while (this.pending.length > 0) {
      const req = this.pending.shift()
      if (req) {
        clearTimeout(req.timer)
        req.reject(new HidppError('HID++ transport closed'))
      }
    }
    if (closeDevice && this.device.opened) {
      await this.device.close()
    }
  }

  /**
   * Sends a HID++ 2.0 request and awaits the correlated reply.
   * Automatically widens short (0x10) requests to 20-byte long (0x11) reports
   * when the opened WebHID collection only exposes 0x11 (BLE-direct & Windows split collections).
   */
  async sendV20(
    deviceIndex: number,
    featureIndex: number,
    functionId: number,
    params: number[] = [],
    options?: { forceLong?: boolean; timeoutMs?: number; summary?: string },
  ): Promise<Uint8Array> {
    const res = await this.sendV20WithIndex(deviceIndex, featureIndex, functionId, params, options)
    return res.payload
  }

  async sendV20WithIndex(
    deviceIndex: number,
    featureIndex: number,
    functionId: number,
    params: number[] = [],
    options?: {
      forceLong?: boolean
      timeoutMs?: number
      summary?: string
      matchAnyDeviceIndex?: boolean
    },
  ): Promise<{ deviceIndex: number; payload: Uint8Array }> {
    const run = () =>
      this.sendV20WithIndexUnqueued(deviceIndex, featureIndex, functionId, params, options)
    const next = this.txQueue.then(run, run)
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  private async sendV20WithIndexUnqueued(
    deviceIndex: number,
    featureIndex: number,
    functionId: number,
    params: number[] = [],
    options?: {
      forceLong?: boolean
      timeoutMs?: number
      summary?: string
      matchAnyDeviceIndex?: boolean
    },
  ): Promise<{ deviceIndex: number; payload: Uint8Array }> {
    const useLong =
      options?.forceLong || params.length > 3 || (!this.supportsShort && this.supportsLong)

    const reportId = useLong ? LONG_REPORT_ID : SHORT_REPORT_ID
    const payloadLen = useLong ? LONG_PAYLOAD_LEN : SHORT_PAYLOAD_LEN
    const buffer = new Uint8Array(payloadLen)

    buffer[0] = deviceIndex & 0xff
    buffer[1] = featureIndex & 0xff
    buffer[2] = ((functionId & 0x0f) << 4) | (this.swId & 0x0f)

    for (let i = 0; i < Math.min(params.length, payloadLen - 3); i++) {
      buffer[3 + i] = params[i] & 0xff
    }

    const timeoutMs = options?.timeoutMs ?? 2500

    return new Promise<{ deviceIndex: number; payload: Uint8Array }>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.pending.indexOf(req)
        if (idx !== -1) this.pending.splice(idx, 1)
        reject(
          new HidppError(
            `HID++ timeout (dev=0x${deviceIndex.toString(16)}, feat=0x${featureIndex.toString(16)}, fn=${functionId})`,
          ),
        )
      }, timeoutMs)

      const req: PendingRequest = {
        kind: 'v20',
        deviceIndex,
        matchAnyDeviceIndex: options?.matchAnyDeviceIndex,
        featureIndex,
        functionId,
        swId: this.swId,
        resolve,
        reject,
        timer,
      }

      this.pending.push(req)

      this.emitPacket(
        'tx',
        reportId,
        buffer,
        options?.summary ??
          `dev 0x${deviceIndex.toString(16).padStart(2, '0')} · feat[${featureIndex}] fn ${functionId}`,
      )

      this.device.sendReport(reportId, buffer).catch((err: unknown) => {
        const idx = this.pending.indexOf(req)
        if (idx !== -1) this.pending.splice(idx, 1)
        clearTimeout(timer)
        reject(
          err instanceof Error
            ? new HidppError(`WebHID sendReport failed: ${err.message}`)
            : new HidppError('WebHID sendReport failed'),
        )
      })
    })
  }

  /**
   * Sends a HID++ 1.0 RAP register read (0x81 short or 0x83 long) and awaits the correlated reply.
   */
  async readRegisterV10(
    deviceIndex: number,
    registerAddress: number,
    params: number[] = [],
    options?: { long?: boolean; echoByte?: number; timeoutMs?: number; summary?: string },
  ): Promise<Uint8Array> {
    const run = () => this.readRegisterV10Unqueued(deviceIndex, registerAddress, params, options)
    const next = this.txQueue.then(run, run)
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  private async readRegisterV10Unqueued(
    deviceIndex: number,
    registerAddress: number,
    params: number[] = [],
    options?: { long?: boolean; echoByte?: number; timeoutMs?: number; summary?: string },
  ): Promise<Uint8Array> {
    const subId = options?.long ? 0x83 : 0x81
    const useLong = !this.supportsShort && this.supportsLong
    const reportId = useLong ? LONG_REPORT_ID : SHORT_REPORT_ID
    const payloadLen = useLong ? LONG_PAYLOAD_LEN : SHORT_PAYLOAD_LEN
    const buffer = new Uint8Array(payloadLen)

    buffer[0] = deviceIndex & 0xff
    buffer[1] = subId
    buffer[2] = registerAddress & 0xff

    for (let i = 0; i < Math.min(params.length, payloadLen - 3); i++) {
      buffer[3 + i] = params[i] & 0xff
    }

    const timeoutMs = options?.timeoutMs ?? 450

    const res = await new Promise<{ deviceIndex: number; payload: Uint8Array }>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = this.pending.indexOf(req)
          if (idx !== -1) this.pending.splice(idx, 1)
          reject(
            new HidppError(
              `HID++ 1.0 timeout (dev=0x${deviceIndex.toString(16)}, sub=0x${subId.toString(16)}, reg=0x${registerAddress.toString(16)})`,
            ),
          )
        }, timeoutMs)

        const req: PendingRequest = {
          kind: 'v10',
          deviceIndex,
          subId,
          registerAddress: registerAddress & 0xff,
          echoByte: options?.echoByte,
          resolve,
          reject,
          timer,
        }

        this.pending.push(req)

        this.emitPacket(
          'tx',
          reportId,
          buffer,
          options?.summary ??
            `HID++ 1.0 read reg 0x${registerAddress.toString(16).padStart(2, '0')} (dev 0x${deviceIndex.toString(16).padStart(2, '0')})`,
        )

        this.device.sendReport(reportId, buffer).catch((err: unknown) => {
          const idx = this.pending.indexOf(req)
          if (idx !== -1) this.pending.splice(idx, 1)
          clearTimeout(timer)
          reject(
            err instanceof Error
              ? new HidppError(`WebHID sendReport failed: ${err.message}`)
              : new HidppError('WebHID sendReport failed'),
          )
        })
      },
    )

    return res.payload
  }

  private handleInputReport(event: HIDInputReportEvent): void {
    const { reportId, data } = event
    if (reportId !== SHORT_REPORT_ID && reportId !== LONG_REPORT_ID) {
      return
    }

    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    if (bytes.length < 6) return

    const deviceIndex = bytes[0]
    const subOrFeature = bytes[1]
    const funcSw = bytes[2]

    // HID++ 2.0 error frame: featureByte == 0xFF
    if (subOrFeature === 0xff && bytes.length >= 6) {
      const errFeature = bytes[2]
      const errFnSw = bytes[3]
      const errFn = (errFnSw >> 4) & 0x0f
      const errSw = errFnSw & 0x0f
      const errCode = bytes[4]

      this.emitPacket(
        'rx',
        reportId,
        bytes,
        `HID++ 2.0 Error: ${HIDPP20_ERROR_NAMES[errCode] ?? `0x${errCode.toString(16)}`}`,
      )

      const matchIdx = this.pending.findIndex(
        (r) =>
          r.kind === 'v20' &&
          (r.matchAnyDeviceIndex || r.deviceIndex === deviceIndex) &&
          r.featureIndex === errFeature &&
          r.functionId === errFn &&
          r.swId === errSw,
      )
      if (matchIdx !== -1) {
        const [req] = this.pending.splice(matchIdx, 1)
        clearTimeout(req.timer)
        const name = HIDPP20_ERROR_NAMES[errCode] ?? `Unknown(0x${errCode.toString(16)})`
        req.reject(new HidppError(`HID++ 2.0 error: ${name}`, errCode))
      }
      return
    }

    // HID++ 1.0 error frame: subId == 0x8F (also triggered when pinging a HID++ 1.0 receiver/device or sleeping wireless device)
    if (subOrFeature === 0x8f && bytes.length >= 6) {
      const errSubId = bytes[2]
      const errReg = bytes[3]
      const errCode = bytes[4]
      const errFn = (errReg >> 4) & 0x0f
      const errSw = errReg & 0x0f

      const errLabel =
        errCode === 0x08
          ? 'ResourceError (Device asleep / unreachable)'
          : errCode === 0x01
            ? 'InvalidSubId'
            : `0x${errCode.toString(16)}`

      this.emitPacket('rx', reportId, bytes, `HID++ 1.0 Error: ${errLabel}`)

      const matchIdx = this.pending.findIndex((r) => {
        if (r.kind === 'v10') {
          return (
            r.deviceIndex === deviceIndex && r.subId === errSubId && r.registerAddress === errReg
          )
        }
        return (
          (r.matchAnyDeviceIndex || r.deviceIndex === deviceIndex) &&
          r.featureIndex === errSubId &&
          r.functionId === errFn &&
          r.swId === errSw
        )
      })
      if (matchIdx !== -1) {
        const [req] = this.pending.splice(matchIdx, 1)
        clearTimeout(req.timer)
        req.reject(new HidppError(`HID++ 1.0 error: ${errLabel}`, errCode))
      }
      return
    }

    // HID++ 1.0 RAP register reply (0x81 GetRegister / 0x83 GetLongRegister)
    const v10MatchIdx = this.pending.findIndex(
      (r) =>
        r.kind === 'v10' &&
        r.deviceIndex === deviceIndex &&
        r.subId === subOrFeature &&
        r.registerAddress === funcSw &&
        (r.echoByte === undefined || bytes[3] === r.echoByte),
    )

    if (v10MatchIdx !== -1) {
      const [req] = this.pending.splice(v10MatchIdx, 1)
      clearTimeout(req.timer)

      const extended = new Uint8Array(16)
      extended.set(bytes.slice(3, Math.min(bytes.length, 19)))

      this.emitPacket(
        'rx',
        reportId,
        bytes,
        `HID++ 1.0 reply dev 0x${deviceIndex.toString(16).padStart(2, '0')} · reg 0x${funcSw.toString(16).padStart(2, '0')}`,
      )

      req.resolve({ deviceIndex, payload: extended })
      return
    }

    const functionId = (funcSw >> 4) & 0x0f
    const swId = funcSw & 0x0f

    const matchIdx = this.pending.findIndex(
      (r) =>
        r.kind === 'v20' &&
        (r.matchAnyDeviceIndex || r.deviceIndex === deviceIndex) &&
        r.featureIndex === subOrFeature &&
        r.functionId === functionId &&
        r.swId === swId,
    )

    if (matchIdx !== -1) {
      const [req] = this.pending.splice(matchIdx, 1)
      clearTimeout(req.timer)

      // Pad payload out to 16 bytes for uniform decoding (mirrors openlogi-hidpp extend_payload)
      const extended = new Uint8Array(16)
      extended.set(bytes.slice(3, Math.min(bytes.length, 19)))

      this.emitPacket(
        'rx',
        reportId,
        bytes,
        `reply dev 0x${deviceIndex.toString(16).padStart(2, '0')} · feat[${subOrFeature}] fn ${functionId}`,
      )

      req.resolve({ deviceIndex, payload: extended })
    } else if (this.pending.length > 0) {
      this.emitPacket(
        'rx',
        reportId,
        bytes,
        `unmatched dev 0x${deviceIndex.toString(16).padStart(2, '0')} · feat[${subOrFeature}] fn ${functionId} sw 0x${swId.toString(16)}`,
      )
    }
  }

  private emitPacket(
    direction: 'tx' | 'rx',
    reportId: number,
    bytes: Uint8Array,
    summary: string,
  ): void {
    if (!this.onPacket) return
    this.onPacket({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      direction,
      deviceId: this.logId,
      reportId,
      bytes: [reportId, ...Array.from(bytes)],
      summary,
    })
  }
}
