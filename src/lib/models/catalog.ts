import type { OpenLogiDevice } from '#/lib/hidpp/types'

export interface MaterialOverride {
  color?: string
  metalness?: number
  roughness?: number
  clearcoat?: number
  clearcoatRoughness?: number
  /** Apply procedural Logitech matte polymer micro-grain bump + roughness map */
  polymerGrain?: boolean
  /** Strip baked clay vertex colors when replacing flat clay finishes */
  disableVertexColors?: boolean
  /** Keep embedded GLB textures intact */
  preserveTexture?: boolean
  /** Optional external texture URL to load as baseColor map (e.g. G435 headset colorways) */
  baseColorMapUrl?: string
}

export interface ColorwaySpec {
  id: string
  /** Official Logitech colorway name */
  label: string
  /** Primary swatch hex */
  swatch: string
  /** Optional secondary swatch hex for two-tone factory editions (e.g. Black & Neon Yellow) */
  accentSwatch?: string
  /** Material overrides keyed by lowercase GLB material name */
  materials: Record<string, MaterialOverride>
}

export interface ModelSpec {
  id: string
  label: string
  url: string
  /** Official Logitech / Logitech G product or support page URL */
  officialUrl?: string
  rotation?: [number, number, number]
  targetSize: number
  /** Material name prefixes/exact names whose emissive channel responds to LIGHTSYNC RGB */
  rgbMaterialNames: string[]
  /** Mesh/node names whose material should receive RGB glow */
  rgbNodeNames: string[]
  /** Node names to hide (e.g., USB cable when displaying wireless G502 LIGHTSPEED) */
  hiddenNodeNames?: string[]
  cidToNodeName?: Record<number, string>
  /** Official Logitech factory colorways available for this specific product */
  colorways: ColorwaySpec[]
  credit: string
  license: string
}

/**
 * Official colorways for the procedural MX Master 3S fallback (Graphite & Pale Gray).
 */
export const PROCEDURAL_MX_COLORWAYS: Array<{
  id: string
  label: string
  swatch: string
  accentSwatch?: string
  palette: { body: string; trim: string; wheel: string; buttons: string }
}> = [
  {
    id: 'graphite',
    label: 'Graphite',
    swatch: '#1c1d24',
    accentSwatch: '#a6acb8',
    palette: { body: '#18181f', trim: '#23242e', wheel: '#bfc4d4', buttons: '#2c2d3a' },
  },
  {
    id: 'pale-gray',
    label: 'Pale Gray',
    swatch: '#c9ccd4',
    accentSwatch: '#9fa5b4',
    palette: { body: '#c4c7d0', trim: '#b4b8c4', wheel: '#cfd3de', buttons: '#8c92a4' },
  },
]

const CLASSIC_G502_CIDS: Record<number, string> = {
  0x0050: 'Mouse Left Button_Mouse Black_0',
  0x0051: 'Mouse Right Button_Mouse Black_0',
  0x0052: 'Mouse Wheel_Mouse Wheel_0',
  0x0053: 'Mouse Side G4_Mouse Black Gloss_0',
  0x0056: 'Mouse Side G5_Mouse Black Gloss_0',
  0x00c4: 'Mouse Wheel Toggle_Mouse Black Gloss_0',
  0x00ed: 'Mouse Side G-Shift_Mouse Black Gloss_0',
  0x00fd: 'Mouse Top G9_Mouse Black Gloss_0',
}

const G502_BLACK_MATERIALS: Record<string, MaterialOverride> = {
  mouse_black: {
    color: '#15161d',
    roughness: 0.58,
    metalness: 0.04,
    clearcoat: 0.08,
    clearcoatRoughness: 0.55,
    polymerGrain: true,
  },
  mouse_dark_grey: {
    color: '#252632',
    roughness: 0.56,
    metalness: 0.08,
    polymerGrain: true,
  },
  mouse_black_gloss: {
    color: '#1c1d27',
    roughness: 0.24,
    metalness: 0.25,
    clearcoat: 0.35,
    clearcoatRoughness: 0.2,
  },
  mouse_black_rough: {
    color: '#0e0f14',
    roughness: 0.72,
    metalness: 0.04,
    polymerGrain: true,
  },
  mouse_wheel: { color: '#6b7085', roughness: 0.28, metalness: 0.8 },
}

export const MODEL_CATALOG: Record<string, ModelSpec> = {
  // Logitech G PRO X SUPERLIGHT: Black, White, Magenta, Red
  'g-pro-x-superlight': {
    id: 'g-pro-x-superlight',
    label: 'G PRO X SUPERLIGHT',
    url: '/models/g-pro-x-superlight.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/pro-x-superlight-wireless-mouse',
    rotation: [0, Math.PI * 0.15, 0],
    targetSize: 2.35,
    rgbMaterialNames: [],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#15151a',
        materials: {
          frame: {
            color: '#15151a',
            roughness: 0.62,
            metalness: 0.04,
            clearcoat: 0.1,
            clearcoatRoughness: 0.55,
            polymerGrain: true,
            disableVertexColors: true,
          },
          metal: {
            color: '#cfd4de',
            roughness: 0.36,
            metalness: 0.35,
            clearcoat: 0.15,
            clearcoatRoughness: 0.35,
            disableVertexColors: true,
          },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d6d8df',
        materials: {
          frame: {
            color: '#c6c9d2',
            roughness: 0.5,
            metalness: 0.02,
            clearcoat: 0.14,
            clearcoatRoughness: 0.45,
            polymerGrain: true,
            disableVertexColors: true,
          },
          metal: {
            color: '#1c1d24',
            roughness: 0.56,
            metalness: 0.18,
            disableVertexColors: true,
          },
        },
      },
      {
        id: 'magenta',
        label: 'Magenta',
        swatch: '#cf1e6b',
        materials: {
          frame: {
            color: '#b81d5c',
            roughness: 0.52,
            metalness: 0.05,
            clearcoat: 0.12,
            clearcoatRoughness: 0.48,
            polymerGrain: true,
            disableVertexColors: true,
          },
          metal: {
            color: '#18141c',
            roughness: 0.48,
            metalness: 0.25,
            disableVertexColors: true,
          },
        },
      },
      {
        id: 'red',
        label: 'Red',
        swatch: '#c91f28',
        materials: {
          frame: {
            color: '#b51d24',
            roughness: 0.52,
            metalness: 0.05,
            clearcoat: 0.12,
            clearcoatRoughness: 0.48,
            polymerGrain: true,
            disableVertexColors: true,
          },
          metal: {
            color: '#18161a',
            roughness: 0.48,
            metalness: 0.25,
            disableVertexColors: true,
          },
        },
      },
    ],
    credit: '3D model by zhe_kan / runqiuw',
    license: 'CC BY 4.0',
  },

  // Logitech G502 X LIGHTSPEED / PLUS: Black, White
  'g502-x-lightspeed': {
    id: 'g502-x-lightspeed',
    label: 'G502 X LIGHTSPEED',
    url: '/models/g502-x-lightspeed.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g502-x-wireless-lightforce',
    rotation: [0, -Math.PI * 0.15, 0],
    targetSize: 2.5,
    rgbMaterialNames: [],
    rgbNodeNames: ['Index-side trim'],
    cidToNodeName: {
      0x0050: 'Primary click',
      0x0051: 'Secondary click',
      0x0052: 'Wheel click',
      0x0053: 'Back thumb button',
      0x0056: 'Forward thumb button',
      0x00c4: 'Wheel mode',
      0x00ed: 'DPI shift paddle',
      0x00fd: 'DPI switch',
    },
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#181920',
        materials: {
          'graphite housing': {
            color: '#181920',
            roughness: 0.58,
            metalness: 0.05,
            clearcoat: 0.08,
            clearcoatRoughness: 0.55,
            polymerGrain: true,
          },
          'satin click plates': {
            color: '#121319',
            roughness: 0.48,
            metalness: 0.08,
            clearcoat: 0.14,
            clearcoatRoughness: 0.42,
            polymerGrain: true,
          },
          'thumb controls': {
            color: '#2c2d3c',
            roughness: 0.36,
            metalness: 0.34,
            clearcoat: 0.18,
            clearcoatRoughness: 0.35,
          },
          'dark moulded base': {
            color: '#0c0c10',
            roughness: 0.72,
            metalness: 0.04,
            polymerGrain: true,
          },
          'low-friction skates': { color: '#cfd3de', roughness: 0.38, metalness: 0.02 },
          'rubber scroll wheel': { color: '#3b3e52', roughness: 0.4, metalness: 0.52 },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        materials: {
          'graphite housing': {
            color: '#c8cbd4',
            roughness: 0.48,
            metalness: 0.02,
            clearcoat: 0.12,
            clearcoatRoughness: 0.46,
            polymerGrain: true,
          },
          'satin click plates': {
            color: '#bcbec9',
            roughness: 0.42,
            metalness: 0.04,
            clearcoat: 0.16,
            clearcoatRoughness: 0.4,
            polymerGrain: true,
          },
          'thumb controls': { color: '#6b7085', roughness: 0.38, metalness: 0.28 },
          'dark moulded base': {
            color: '#1b1d26',
            roughness: 0.66,
            metalness: 0.06,
            polymerGrain: true,
          },
          'low-friction skates': { color: '#d8dce6', roughness: 0.35, metalness: 0.02 },
          'rubber scroll wheel': { color: '#393d4f', roughness: 0.44, metalness: 0.42 },
        },
      },
    ],
    credit: '3D model by Okopchi / motive-models',
    license: 'CC BY 4.0',
  },

  // Logitech G502 HERO: Black, SE (Black & White), K/DA Edition
  'g502-hero': {
    id: 'g502-hero',
    label: 'G502 HERO (Wired)',
    url: '/models/g502-hero.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g502-hero-gaming-mouse',
    rotation: [0, Math.PI * 0.2, 0],
    targetSize: 2.55,
    rgbMaterialNames: ['mouse_led'],
    rgbNodeNames: [],
    cidToNodeName: CLASSIC_G502_CIDS,
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#15161d',
        materials: G502_BLACK_MATERIALS,
      },
      {
        id: 'se',
        label: 'SE (Black & White)',
        swatch: '#181920',
        accentSwatch: '#d6d8df',
        materials: {
          mouse_black: {
            color: '#16171f',
            roughness: 0.56,
            metalness: 0.04,
            clearcoat: 0.08,
            polymerGrain: true,
          },
          mouse_dark_grey: {
            color: '#c8cbd4',
            roughness: 0.48,
            metalness: 0.03,
            polymerGrain: true,
          },
          mouse_black_gloss: {
            color: '#cfd2dc',
            roughness: 0.28,
            metalness: 0.14,
            clearcoat: 0.28,
          },
          mouse_black_rough: { color: '#111218', roughness: 0.7, metalness: 0.04 },
          mouse_wheel: { color: '#9ea4b8', roughness: 0.26, metalness: 0.82 },
        },
      },
      {
        id: 'kda',
        label: 'K/DA Edition',
        swatch: '#d2d5de',
        accentSwatch: '#252636',
        materials: {
          mouse_black: {
            color: '#c6c9d2',
            roughness: 0.48,
            metalness: 0.02,
            clearcoat: 0.14,
            polymerGrain: true,
          },
          mouse_dark_grey: {
            color: '#242533',
            roughness: 0.54,
            metalness: 0.08,
            polymerGrain: true,
          },
          mouse_black_gloss: {
            color: '#1b1c26',
            roughness: 0.24,
            metalness: 0.28,
            clearcoat: 0.35,
          },
          mouse_black_rough: { color: '#13141c', roughness: 0.68, metalness: 0.05 },
          mouse_wheel: { color: '#9da3b8', roughness: 0.28, metalness: 0.78 },
        },
      },
    ],
    credit: '3D model by creamycreamcreme',
    license: 'CC BY 4.0',
  },

  // Logitech G502 LIGHTSPEED: Black (flagship retail finish)
  'g502-lightspeed': {
    id: 'g502-lightspeed',
    label: 'G502 LIGHTSPEED',
    url: '/models/g502-hero.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g502-lightspeed-wireless-gaming-mouse',
    rotation: [0, Math.PI * 0.2, 0],
    targetSize: 2.45,
    rgbMaterialNames: ['mouse_led'],
    rgbNodeNames: [],
    hiddenNodeNames: ['Mouse Wire', 'Mouse Wire Head'],
    cidToNodeName: CLASSIC_G502_CIDS,
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#15161d',
        materials: G502_BLACK_MATERIALS,
      },
    ],
    credit: '3D model by creamycreamcreme',
    license: 'CC BY 4.0',
  },

  // Logitech G703 LIGHTSPEED: Black, White
  'g703-lightspeed': {
    id: 'g703-lightspeed',
    label: 'G703 LIGHTSPEED HERO',
    url: '/models/g703-g603-lightspeed.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g703-hero-wireless-gaming-mouse',
    rotation: [0, Math.PI * 0.12, 0],
    targetSize: 2.38,
    rgbMaterialNames: [],
    rgbNodeNames: ['top_panel_led_0'],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#171820',
        materials: {
          matt_plastic_grey: {
            color: '#171820',
            roughness: 0.56,
            metalness: 0.04,
            clearcoat: 0.1,
            clearcoatRoughness: 0.5,
            polymerGrain: true,
          },
          matt_plastic_black: {
            color: '#121319',
            roughness: 0.64,
            metalness: 0.04,
            polymerGrain: true,
          },
          glossy_plastic_black: {
            color: '#20222e',
            roughness: 0.24,
            metalness: 0.22,
            clearcoat: 0.35,
          },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        accentSwatch: '#1b1d24',
        materials: {
          matt_plastic_grey: {
            color: '#c8cbd4',
            roughness: 0.48,
            metalness: 0.02,
            clearcoat: 0.14,
            polymerGrain: true,
          },
          matt_plastic_black: {
            color: '#1a1b22',
            roughness: 0.66,
            metalness: 0.04,
            polymerGrain: true,
          },
          glossy_plastic_black: { color: '#2b2d3a', roughness: 0.28, metalness: 0.24 },
        },
      },
    ],
    credit: '3D model by Aditya Graphical',
    license: 'CC BY 4.0',
  },

  // Logitech G604 LIGHTSPEED: Black (only official colorway; discontinued, no active product page)
  'g604-lightspeed': {
    id: 'g604-lightspeed',
    label: 'G604 LIGHTSPEED',
    url: '/models/g604-lightspeed.glb',
    rotation: [0, Math.PI * 0.15, 0],
    targetSize: 2.45,
    rgbMaterialNames: [],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#181920',
        materials: {
          material_0: { color: '#b8bcc8', roughness: 0.62, metalness: 0.04, preserveTexture: true },
        },
      },
    ],
    credit: '3D model by joelskerman',
    license: 'CC BY 4.0',
  },

  // Logitech G203 LIGHTSYNC: Black, White, Lilac, Blue
  'g203-lightsync': {
    id: 'g203-lightsync',
    label: 'G203 LIGHTSYNC',
    url: '/models/g203-lightsync.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g203-lightsync-rgb-gaming-mouse',
    rotation: [0, Math.PI * 0.85, 0],
    targetSize: 2.3,
    rgbMaterialNames: ['standardSurface12'],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#181922',
        materials: {
          standardsurface13: {
            color: '#1a1b24',
            roughness: 0.54,
            metalness: 0.06,
            preserveTexture: true,
          },
          standardsurface14: {
            color: '#12131a',
            roughness: 0.6,
            metalness: 0.05,
            preserveTexture: true,
          },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        materials: {
          standardsurface13: {
            color: '#c8cbd4',
            roughness: 0.48,
            metalness: 0.02,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#b6bac6',
            roughness: 0.54,
            metalness: 0.03,
            polymerGrain: true,
          },
        },
      },
      {
        id: 'lilac',
        label: 'Lilac',
        swatch: '#9b86d1',
        materials: {
          standardsurface13: {
            color: '#8f7bc7',
            roughness: 0.5,
            metalness: 0.04,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#6b56a6',
            roughness: 0.56,
            metalness: 0.04,
            polymerGrain: true,
          },
        },
      },
      {
        id: 'blue',
        label: 'Blue',
        swatch: '#2563c9',
        materials: {
          standardsurface13: {
            color: '#2458b3',
            roughness: 0.5,
            metalness: 0.05,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#183c7d',
            roughness: 0.56,
            metalness: 0.05,
            polymerGrain: true,
          },
        },
      },
    ],
    credit: '3D model by JorgeAlfredOwO',
    license: 'CC BY 4.0',
  },

  // Logitech G305 LIGHTSPEED: Black, White, Lilac, Blue, Mint
  'g305-lightspeed': {
    id: 'g305-lightspeed',
    label: 'G305 LIGHTSPEED',
    url: '/models/g203-lightsync.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g305-lightspeed-wireless-gaming-mouse',
    rotation: [0, Math.PI * 0.85, 0],
    targetSize: 2.3,
    rgbMaterialNames: [],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#16171e',
        materials: {
          standardsurface13: {
            color: '#16171e',
            roughness: 0.58,
            metalness: 0.04,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#111218',
            roughness: 0.62,
            metalness: 0.04,
            polymerGrain: true,
          },
          standardsurface12: { color: '#14151c', roughness: 0.6, metalness: 0.04 },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        materials: {
          standardsurface13: {
            color: '#c8cbd4',
            roughness: 0.48,
            metalness: 0.02,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#b6bac6',
            roughness: 0.54,
            metalness: 0.03,
            polymerGrain: true,
          },
          standardsurface12: { color: '#c4c7d0', roughness: 0.5, metalness: 0.02 },
        },
      },
      {
        id: 'lilac',
        label: 'Lilac',
        swatch: '#9b86d1',
        materials: {
          standardsurface13: {
            color: '#8f7bc7',
            roughness: 0.5,
            metalness: 0.04,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#6b56a6',
            roughness: 0.54,
            metalness: 0.05,
            polymerGrain: true,
          },
          standardsurface12: { color: '#7c67b8', roughness: 0.52, metalness: 0.04 },
        },
      },
      {
        id: 'blue',
        label: 'Blue',
        swatch: '#2563c9',
        materials: {
          standardsurface13: {
            color: '#2458b3',
            roughness: 0.5,
            metalness: 0.05,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#183c7d',
            roughness: 0.56,
            metalness: 0.05,
            polymerGrain: true,
          },
          standardsurface12: { color: '#1d4b9c', roughness: 0.52, metalness: 0.05 },
        },
      },
      {
        id: 'mint',
        label: 'Mint',
        swatch: '#78c9ba',
        materials: {
          standardsurface13: {
            color: '#6cb8aa',
            roughness: 0.5,
            metalness: 0.03,
            polymerGrain: true,
          },
          standardsurface14: {
            color: '#4d9185',
            roughness: 0.55,
            metalness: 0.04,
            polymerGrain: true,
          },
          standardsurface12: { color: '#5da698', roughness: 0.52, metalness: 0.03 },
        },
      },
    ],
    credit: 'Shared G203/G305 shell by JorgeAlfredOwO',
    license: 'CC BY 4.0',
  },

  // Logitech G915 X LIGHTSPEED: Black, White
  'g915-x-lightspeed': {
    id: 'g915-x-lightspeed',
    label: 'G915 X LIGHTSPEED',
    url: '/models/g915-x-lightspeed.glb',
    officialUrl:
      'https://www.logitechg.com/en-us/shop/p/g915-x-wireless-mechanical-gaming-keyboard',
    rotation: [0.16, 0, 0],
    targetSize: 3.15,
    rgbMaterialNames: ['Translucent key legend', 'Status lamp'],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black',
        label: 'Black',
        swatch: '#181922',
        accentSwatch: '#44485c',
        materials: {
          'satin brushed aluminum': {
            color: '#3f4354',
            roughness: 0.34,
            metalness: 0.82,
            clearcoat: 0.1,
            clearcoatRoughness: 0.35,
          },
          'graphite pbt keycaps': {
            color: '#15161e',
            roughness: 0.64,
            metalness: 0.04,
            polymerGrain: true,
          },
          'switch recesses': { color: '#0a0a0f', roughness: 0.78, metalness: 0.03 },
          'lower shell': { color: '#181924', roughness: 0.58, metalness: 0.14, polymerGrain: true },
          'translucent key legend': { color: '#e9d5ff', roughness: 0.3, metalness: 0.0 },
          'status lamp': { color: '#c4b5fd', roughness: 0.25, metalness: 0.0 },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        accentSwatch: '#aeb4c4',
        materials: {
          'satin brushed aluminum': { color: '#aeb4c4', roughness: 0.32, metalness: 0.76 },
          'graphite pbt keycaps': {
            color: '#c7cad4',
            roughness: 0.54,
            metalness: 0.02,
            polymerGrain: true,
          },
          'switch recesses': { color: '#8b91a3', roughness: 0.68, metalness: 0.04 },
          'lower shell': { color: '#b8bdd0', roughness: 0.52, metalness: 0.1, polymerGrain: true },
          'translucent key legend': { color: '#a855f7', roughness: 0.3, metalness: 0.0 },
          'status lamp': { color: '#8b5cf6', roughness: 0.25, metalness: 0.0 },
        },
      },
    ],
    credit: '3D model by motive-models',
    license: 'GPL-3.0',
  },

  // Logitech G915 TKL LIGHTSPEED: Carbon (Black), White
  'g915-tkl': {
    id: 'g915-tkl',
    label: 'G915 TKL LIGHTSPEED',
    url: '/models/g915-tkl.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g915-tkl-wireless',
    rotation: [0.16, 0, 0],
    targetSize: 3.05,
    rgbMaterialNames: ['rampshader', 'anisotropic'],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'carbon',
        label: 'Carbon',
        swatch: '#181922',
        accentSwatch: '#44485c',
        materials: {
          phonge4: { color: '#404456', roughness: 0.3, metalness: 0.84 },
          lambert1: { color: '#15161e', roughness: 0.62, metalness: 0.05, polymerGrain: true },
          lambert25: { color: '#171822', roughness: 0.62, metalness: 0.05, polymerGrain: true },
          lambert31: { color: '#14151c', roughness: 0.64, metalness: 0.04 },
          lambert32: { color: '#181924', roughness: 0.6, metalness: 0.05 },
        },
      },
      {
        id: 'white',
        label: 'White',
        swatch: '#d2d5de',
        accentSwatch: '#aeb4c4',
        materials: {
          phonge4: { color: '#b6bccb', roughness: 0.3, metalness: 0.74 },
          lambert1: { color: '#c8cbd4', roughness: 0.52, metalness: 0.03, polymerGrain: true },
          lambert25: { color: '#c2c5cf', roughness: 0.52, metalness: 0.03, polymerGrain: true },
          lambert31: { color: '#b8bcc8', roughness: 0.56, metalness: 0.03 },
          lambert32: { color: '#c4c8d2', roughness: 0.54, metalness: 0.03 },
        },
      },
    ],
    credit: '3D model by 21CCG0006 (Logicool G913 TKL)',
    license: 'CC BY 4.0',
  },

  // Logitech G512 / G513: Carbon (Dark Aluminum), Silver (G513 Silver)
  'g512-carbon': {
    id: 'g512-carbon',
    label: 'G512 / G513 Carbon RGB',
    url: '/models/g512-carbon.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g512-mechanical-gaming-keyboard',
    rotation: [0.16, 0, 0],
    targetSize: 3.15,
    rgbMaterialNames: ['tasten_emission'],
    rgbNodeNames: [],
    hiddenNodeNames: ['Camera'],
    colorways: [
      {
        id: 'carbon',
        label: 'Carbon',
        swatch: '#1c1d26',
        accentSwatch: '#3b3f52',
        materials: {
          tastatur_seite: { color: '#2b2e3c', roughness: 0.36, metalness: 0.78 },
          tastatur_untergrund: {
            color: '#383c4d',
            roughness: 0.34,
            metalness: 0.72,
            preserveTexture: true,
          },
          tasten: { color: '#1c1d26', roughness: 0.6, metalness: 0.05, preserveTexture: true },
        },
      },
      {
        id: 'silver',
        label: 'Silver (G513)',
        swatch: '#b8becd',
        accentSwatch: '#1b1c24',
        materials: {
          tastatur_seite: { color: '#aeb5c6', roughness: 0.3, metalness: 0.82 },
          tastatur_untergrund: { color: '#bfc5d4', roughness: 0.28, metalness: 0.78 },
          tasten: { color: '#181922', roughness: 0.62, metalness: 0.04, polymerGrain: true },
        },
      },
    ],
    credit: '3D model by BlackCube',
    license: 'CC BY 4.0',
  },

  // Logitech G435 LIGHTSPEED Headset: Black & Neon Yellow, Off-White & Lilac, Blue & Raspberry
  'g435-headset': {
    id: 'g435-headset',
    label: 'G435 LIGHTSPEED Headset',
    url: '/models/g435-headset.glb',
    officialUrl: 'https://www.logitechg.com/en-us/shop/p/g435-wireless-bluetooth-gaming-headset',
    rotation: [0, Math.PI * 0.15, 0],
    targetSize: 2.4,
    rgbMaterialNames: [],
    rgbNodeNames: [],
    colorways: [
      {
        id: 'black-yellow',
        label: 'Black & Neon Yellow',
        swatch: '#1b1d24',
        accentSwatch: '#d9f932',
        materials: {
          material_151: {
            color: '#d4d6de',
            roughness: 0.68,
            metalness: 0.08,
            baseColorMapUrl: '/models/textures/g435_black.jpg',
          },
        },
      },
      {
        id: 'white-lilac',
        label: 'Off-White & Lilac',
        swatch: '#d6d8e0',
        accentSwatch: '#a78bfa',
        materials: {
          material_151: {
            color: '#d4d6de',
            roughness: 0.64,
            metalness: 0.06,
            baseColorMapUrl: '/models/textures/g435_white.jpg',
          },
        },
      },
      {
        id: 'blue-raspberry',
        label: 'Blue & Raspberry',
        swatch: '#2956b2',
        accentSwatch: '#e11d74',
        materials: {
          material_151: {
            color: '#d8dae2',
            roughness: 0.66,
            metalness: 0.08,
            baseColorMapUrl: '/models/textures/g435_blue.jpg',
          },
        },
      },
    ],
    credit: '3D model by VagnerZNMods / g435-hub',
    license: 'CC BY 4.0',
  },
}

function hasDevicePid(device: OpenLogiDevice, ...pids: number[]): boolean {
  if (pids.includes(device.productId)) return true
  if (device.modelIds?.some((id) => pids.includes(id))) return true
  return false
}

export function resolveModelForDevice(
  device: OpenLogiDevice,
  options?: { allowGenericFallback?: boolean },
): ModelSpec | null {
  const allowGenericFallback = options?.allowGenericFallback ?? true
  const name = device.name.toLowerCase()

  // Pass 1: Match by device name or device-specific USB PID / HID++ 0x0003 WPID
  if (
    name.includes('g502 x') ||
    hasDevicePid(device, 0x409f, 0xc098) ||
    device.id === 'demo-g502x'
  ) {
    return MODEL_CATALOG['g502-x-lightspeed']
  }
  if (
    (name.includes('g502') && name.includes('lightspeed')) ||
    hasDevicePid(device, 0x407f, 0xc08d) ||
    device.id === 'demo-g502ls'
  ) {
    return MODEL_CATALOG['g502-lightspeed']
  }
  if (name.includes('g502') || hasDevicePid(device, 0xc08b) || device.id === 'demo-g502hero') {
    return MODEL_CATALOG['g502-hero']
  }

  if (
    name.includes('pro x') ||
    name.includes('superlight') ||
    name.includes('g pro') ||
    hasDevicePid(device, 0x4093, 0x40b8, 0x4079, 0xc088) ||
    device.id === 'demo-prox'
  ) {
    return MODEL_CATALOG['g-pro-x-superlight']
  }

  if (
    name.includes('g703') ||
    name.includes('g603') ||
    name.includes('g403') ||
    hasDevicePid(device, 0x4086, 0xc090, 0x4070, 0xc087, 0x406c) ||
    device.id === 'demo-g703'
  ) {
    return MODEL_CATALOG['g703-lightspeed']
  }

  if (name.includes('g604') || hasDevicePid(device, 0x4085, 0xb024) || device.id === 'demo-g604') {
    return MODEL_CATALOG['g604-lightspeed']
  }

  if (
    name.includes('g305') ||
    name.includes('g304') ||
    hasDevicePid(device, 0x4074) ||
    device.id === 'demo-g305'
  ) {
    return MODEL_CATALOG['g305-lightspeed']
  }

  if (
    name.includes('g203') ||
    name.includes('g102') ||
    hasDevicePid(device, 0xc092, 0xc084) ||
    device.id === 'demo-g203'
  ) {
    return MODEL_CATALOG['g203-lightsync']
  }

  if (
    name.includes('g435') ||
    name.includes('g733') ||
    hasDevicePid(device, 0x0adf, 0x0ab5, 0x0b1f) ||
    device.id === 'demo-g435'
  ) {
    return MODEL_CATALOG['g435-headset']
  }

  if (
    name.includes('g512') ||
    name.includes('g513') ||
    name.includes('g413') ||
    hasDevicePid(device, 0xc33c) ||
    device.id === 'demo-g512'
  ) {
    return MODEL_CATALOG['g512-carbon']
  }

  if (
    name.includes('g915 tkl') ||
    name.includes('g913') ||
    hasDevicePid(device, 0x408e, 0xc343) ||
    device.id === 'demo-g915tkl'
  ) {
    return MODEL_CATALOG['g915-tkl']
  }

  if (
    name.includes('g915') ||
    name.includes('g815') ||
    hasDevicePid(device, 0xc33f, 0x407c) ||
    device.id === 'demo-g915x'
  ) {
    return MODEL_CATALOG['g915-x-lightspeed']
  }

  // Pass 2: Receiver PID and device-kind fallback only when neither firmware name nor 0x0003 modelId matched
  if (allowGenericFallback) {
    const receiverPid = device.receiverProductId ?? device.productId
    if (receiverPid === 0xc53f) {
      return MODEL_CATALOG['g305-lightspeed']
    }
    if (receiverPid === 0xc547 || receiverPid === 0xc54d) {
      return MODEL_CATALOG['g-pro-x-superlight']
    }
    if (receiverPid === 0xc541) {
      return MODEL_CATALOG['g915-x-lightspeed']
    }
    if (device.kind === 'headset') {
      return MODEL_CATALOG['g435-headset']
    }
    if (device.kind === 'keyboard') {
      return MODEL_CATALOG['g915-x-lightspeed']
    }
  }

  return null
}

export function resolveOfficialPageUrl(device: OpenLogiDevice): string | null {
  const name = device.name.toLowerCase()

  // Distinct SKUs sharing a 3D model or using a procedural fallback
  if (name.includes('g502 x plus')) {
    return 'https://www.logitechg.com/en-us/shop/p/g502-x-plus-wireless-lightforce'
  }
  if (name.includes('superlight 2 dex') || hasDevicePid(device, 0x40b8)) {
    return 'https://www.logitechg.com/en-us/shop/p/pro-x-superlight-2-dex'
  }
  if (name.includes('g733') || hasDevicePid(device, 0x0ab5, 0x0b1f)) {
    return 'https://www.logitechg.com/en-us/shop/p/g733-rgb-wireless-headset'
  }
  if (name.includes('g815') || hasDevicePid(device, 0xc33f)) {
    return 'https://www.logitechg.com/en-us/shop/p/g815-low-profile-rgb-mechanical-gaming-keyboard'
  }
  if (name.includes('mx master 3s') || device.id === 'demo-mx3s') {
    return 'https://www.logitech.com/en-us/shop/p/mx-master-3s'
  }

  // Discontinued or distinct siblings that borrow another product's 3D model
  if (
    name.includes('g603') ||
    hasDevicePid(device, 0x406c, 0xc084, 0x4079, 0xc088) ||
    name.includes('g403') ||
    name.includes('g413') ||
    name.includes('prodigy') ||
    (name.includes('g pro') && !name.includes('pro x') && !name.includes('superlight'))
  ) {
    return null
  }

  return resolveModelForDevice(device, { allowGenericFallback: false })?.officialUrl ?? null
}
