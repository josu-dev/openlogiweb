# OpenLogiWeb

Browser-based Logitech HID++ 2.0 device configurator powered by WebHID — configure DPI, LIGHTSYNC RGB, and button mappings with zero downloads.

## Features

- **WebHID & HID++ 2.0**: Connect directly to Logitech devices over USB, Logi Bolt, Unifying, Lightspeed, Nano receivers, or Bluetooth/BLE in Chromium-based browsers.
- **Sensor & Performance**: Configure DPI (including independent X/Y and lift-off distance where supported), polling rate, and onboard profiles.
- **LIGHTSYNC RGB**: Customize per-zone lighting effects (`fixed`, `breathing`, `cycling`, `wave`, or off) with live color previews.
- **Button Remapping**: Rebind programmable controls to mouse buttons, keyboard shortcuts, or media actions, with one-click reset.
- **Interactive 3D Viewer**: Real-time Three.js hardware viewer with official colorways, clickable button selection, and live RGB glow.
- **Emulation Lab (`/emulate`)**: Test the full configurator with simulated Logitech devices without physical hardware.
- **Wire Diagnostics**: Inspect live HID++ packet logs, enumerated device features, battery status, and copyable Linux `udev` rules.

## Tech Stack

- **Framework**: React 19, TanStack Start, TanStack Router, TanStack Query, TanStack Form
- **UI & Styling**: Tailwind CSS v4, shadcn/ui (Radix UI), Lucide icons, next-themes
- **3D Rendering**: Three.js
- **Hardware**: WebHID API with a custom HID++ 2.0 transport
- **Tooling**: TypeScript, Vite 8 (`@vitejs/plugin-basic-ssl` for local HTTPS), pnpm, Oxlint, Oxfmt

## Quick Start

### Prerequisites

- Node.js and [pnpm](https://pnpm.io/)
- A WebHID-capable browser (Chrome, Edge, or Brave)

### Run Locally

```bash
pnpm install
pnpm dev
```

Open `https://localhost:3000` (local HTTPS is enabled via a self-signed certificate for WebHID). Visit `/emulate` to try the app without connecting a device.

> **Linux users**: WebHID requires `hidraw` permissions for Logitech devices (`0x046d`). Copy the ready-to-run `udev` rule from the in-app **Diagnostics → Linux udev** tab.

### Scripts

```bash
pnpm dev        # Start dev server on https://localhost:3000
pnpm build      # Build for production
pnpm preview    # Preview production build
pnpm check      # Run lint, format check, and typecheck
```

## License

[MIT](./LICENSE)
