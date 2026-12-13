import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { Badge } from '#/components/ui/badge'
import type { OpenLogiDevice, RgbEffectKind } from '#/lib/hidpp/types'
import {
  PROCEDURAL_MX_COLORWAYS,
  resolveModelForDevice,
  type ModelSpec,
} from '#/lib/models/catalog'

export type CameraPreset = 'hero' | 'side' | 'top'

export interface ZoomRequest {
  dir: 1 | -1
  id: number
}

const ZOOM_STEP_IN = 0.82
const ZOOM_STEP_OUT = 1 / ZOOM_STEP_IN

interface HardwareViewer3DProps {
  device: OpenLogiDevice
  theme: 'light' | 'dark'
  colorway: string
  preset: CameraPreset
  presetTrigger: number
  autoRotate: boolean
  /** Incrementing zoom command from the dock: dir 1 = zoom in, -1 = zoom out */
  zoomRequest?: ZoomRequest
  onUserInteract?: () => void
  previewColor?: string
  previewEffect?: RgbEffectKind
  highlightedCid?: number | null
  onSelectCid?: (cid: number) => void
  canvasHeightClass?: string
}

interface HighlightableMesh {
  cid: number
  mesh: THREE.Mesh
  baseEmissive: THREE.Color
  baseEmissiveIntensity: number
}

interface TrackedMaterial {
  material: THREE.MeshPhysicalMaterial
  nameLower: string
  originalMap: THREE.Texture | null
  originalVertexColors: boolean
}

interface StudioRig {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  hemi: THREE.HemisphereLight
  keyLight: THREE.DirectionalLight
  fillLight: THREE.DirectionalLight
  rimLight: THREE.DirectionalLight
  shadowMat: THREE.ShadowMaterial
  envTex: THREE.Texture | null
}

const CAMERA_FOV = 32
const DESKTOP_OVERLAY_BREAKPOINT = 1280

const CAMERA_PRESET_DIRECTIONS: Record<CameraPreset, THREE.Vector3> = {
  hero: new THREE.Vector3(2.25, 1.24, 2.35).normalize(),
  side: new THREE.Vector3(-3.05, 0.52, 0.4).normalize(),
  top: new THREE.Vector3(0.04, 3.13, 0.35).normalize(),
}

const DEFAULT_FALLBACK_BOX = new THREE.Box3(
  new THREE.Vector3(-1.2, 0.16, -1.2),
  new THREE.Vector3(1.2, 1.0, 1.2),
)

function applyViewportCameraProjection(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
) {
  const safeW = Math.max(width, 1)
  const safeH = Math.max(height, 1)
  camera.aspect = safeW / safeH

  // On desktop full-viewport mode, top header + title take slightly more height than
  // the bottom dock, so shift the projection center down slightly to visually center
  // the hardware in the open stage between them.
  if (safeW >= DESKTOP_OVERLAY_BREAKPOINT) {
    const verticalOffsetPx = Math.min(34, Math.round(safeH * 0.036))
    camera.setViewOffset(safeW, safeH, 0, -verticalOffsetPx, safeW, safeH)
  } else {
    camera.clearViewOffset()
  }
  camera.updateProjectionMatrix()
}

function computeFramedPresetPose(
  preset: CameraPreset,
  worldBox: THREE.Box3,
  width: number,
  height: number,
): { position: THREE.Vector3; target: THREE.Vector3; distance: number; maxDim: number } {
  const center = new THREE.Vector3()
  const size = new THREE.Vector3()
  worldBox.getCenter(center)
  worldBox.getSize(size)
  const maxDim = Math.max(size.x, size.y, size.z, 1)

  const target = center.clone()
  if (preset === 'top') {
    target.y = center.y * 0.65
  }

  const dir = CAMERA_PRESET_DIRECTIONS[preset]
  const safeW = Math.max(width, 1)
  const safeH = Math.max(height, 1)
  const aspect = safeW / safeH
  const tanHalfV = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5))
  const tanHalfH = tanHalfV * aspect

  const worldUp = new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(worldUp, dir)
  if (right.lengthSq() < 1e-6) {
    right.set(1, 0, 0)
  } else {
    right.normalize()
  }
  const camUp = new THREE.Vector3().crossVectors(dir, right).normalize()

  const corners = [
    new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.min.z),
    new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.max.z),
    new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.min.z),
    new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.max.z),
    new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.min.z),
    new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.max.z),
    new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.min.z),
    new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.max.z),
  ]

  let halfW = 0.5
  let halfH = 0.5
  let halfD = 0.5
  const rel = new THREE.Vector3()
  for (const corner of corners) {
    rel.subVectors(corner, target)
    halfW = Math.max(halfW, Math.abs(rel.dot(right)))
    halfH = Math.max(halfH, Math.abs(rel.dot(camUp)))
    halfD = Math.max(halfD, Math.abs(rel.dot(dir)))
  }

  // Keep broadside rotation inside the open center stage while auto-rotating
  if (preset !== 'top') {
    halfW = Math.max(halfW, Math.max(size.x, size.z) * 0.48)
  }

  const isDesktopOverlay = safeW >= DESKTOP_OVERLAY_BREAKPOINT
  let safeWidthFraction: number
  let safeHeightFraction: number

  if (isDesktopOverlay) {
    // Reserve symmetric clearance around center for the floating left/right sidebars
    const sideClearance = 392
    const symmetricSafeW = Math.max(safeW - sideClearance * 2, safeW * 0.36)
    safeWidthFraction = THREE.MathUtils.clamp(symmetricSafeW / safeW, 0.36, 0.56)

    // Reserve clearance for top header/title and bottom floating dock
    const verticalChrome = 230
    const safeHAvail = Math.max(safeH - verticalChrome, safeH * 0.52)
    safeHeightFraction = THREE.MathUtils.clamp(safeHAvail / safeH, 0.5, 0.72)
  } else {
    safeWidthFraction = 0.82
    safeHeightFraction = 0.76
  }

  const fillW = isDesktopOverlay ? 0.84 : 0.84
  const fillH = isDesktopOverlay ? 0.76 : 0.8

  const distH = halfW / (fillW * safeWidthFraction * tanHalfH) + halfD * 0.55
  const distV = halfH / (fillH * safeHeightFraction * tanHalfV) + halfD * 0.55
  const distance = Math.max(distH, distV, 2.2)

  const position = target.clone().addScaledVector(dir, distance)
  return { position, target, distance, maxDim }
}

const DEFAULT_PROCEDURAL_PALETTE = PROCEDURAL_MX_COLORWAYS[0].palette

function configureRepeatTexture(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(9, 9)
  tex.needsUpdate = true
  return tex
}

function createPolymerGrainTextures(): {
  bumpMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
} {
  const size = 256
  const bumpCanvas = document.createElement('canvas')
  bumpCanvas.width = size
  bumpCanvas.height = size
  const bCtx = bumpCanvas.getContext('2d')!
  const bImg = bCtx.createImageData(size, size)

  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = size
  roughCanvas.height = size
  const rCtx = roughCanvas.getContext('2d')!
  const rImg = rCtx.createImageData(size, size)

  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < size * size; i++) {
    const n = rand()
    const bumpVal = Math.floor(110 + n * 42)
    const roughVal = Math.floor(208 + n * 47)
    const o = i * 4
    bImg.data[o] = bumpVal
    bImg.data[o + 1] = bumpVal
    bImg.data[o + 2] = bumpVal
    bImg.data[o + 3] = 255

    rImg.data[o] = roughVal
    rImg.data[o + 1] = roughVal
    rImg.data[o + 2] = roughVal
    rImg.data[o + 3] = 255
  }
  bCtx.putImageData(bImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)

  return {
    bumpMap: configureRepeatTexture(new THREE.CanvasTexture(bumpCanvas)),
    roughnessMap: configureRepeatTexture(new THREE.CanvasTexture(roughCanvas)),
  }
}

function ensureBoxUVs(geometry: THREE.BufferGeometry): void {
  if (geometry.hasAttribute('uv')) return
  const pos = geometry.getAttribute('position')
  const norm = geometry.getAttribute('normal')
  if (!pos) return

  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  const span = box
    ? Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) || 1
    : 1

  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / span
    const y = pos.getY(i) / span
    const z = pos.getZ(i) / span
    const nx = norm ? Math.abs(norm.getX(i)) : 0
    const ny = norm ? Math.abs(norm.getY(i)) : 1
    const nz = norm ? Math.abs(norm.getZ(i)) : 0

    if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x
      uvs[i * 2 + 1] = z
    } else if (nx >= ny && nx >= nz) {
      uvs[i * 2] = z
      uvs[i * 2 + 1] = y
    } else {
      uvs[i * 2] = x
      uvs[i * 2 + 1] = y
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
}

function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  theme: 'light' | 'dark',
): THREE.Texture {
  const envScene = new THREE.Scene()

  if (theme === 'light') {
    envScene.background = new THREE.Color('#dde4ef')

    const overhead = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 5),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.45, 1.48, 1.54),
        side: THREE.DoubleSide,
      }),
    )
    overhead.position.set(0, 6.2, 0.5)
    overhead.lookAt(0, 0, 0)
    envScene.add(overhead)

    const leftBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 3.5),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.15, 1.2, 1.28),
        side: THREE.DoubleSide,
      }),
    )
    leftBounce.position.set(-6.2, 2.4, 2.2)
    leftBounce.lookAt(0, 0, 0)
    envScene.add(leftBounce)

    const rightFill = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 2.8),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.95, 1.0, 1.12),
        side: THREE.DoubleSide,
      }),
    )
    rightFill.position.set(5.5, 2.0, -3.5)
    rightFill.lookAt(0, 0, 0)
    envScene.add(rightFill)
  } else {
    envScene.background = new THREE.Color('#07090f')

    const topStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.2),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.15, 1.18, 1.26),
        side: THREE.DoubleSide,
      }),
    )
    topStrip.position.set(-1.4, 6.2, -0.8)
    topStrip.lookAt(0, 0, 0)
    envScene.add(topStrip)

    const sideStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(4.0, 1.0),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.68, 0.74, 0.88),
        side: THREE.DoubleSide,
      }),
    )
    sideStrip.position.set(-6.0, 2.2, 2.5)
    sideStrip.lookAt(0, 0, 0)
    envScene.add(sideStrip)

    const rimStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(4.5, 0.9),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.45, 0.72, 1.25),
        side: THREE.DoubleSide,
      }),
    )
    rimStrip.position.set(3.8, 2.2, -5.2)
    rimStrip.lookAt(0, 0, 0)
    envScene.add(rimStrip)
  }

  const pmrem = new THREE.PMREMGenerator(renderer)
  const tex = pmrem.fromScene(envScene, 0.08).texture
  pmrem.dispose()
  return tex
}

function applyStudioLighting(rig: StudioRig, theme: 'light' | 'dark') {
  const prevEnv = rig.envTex
  const nextEnv = createStudioEnvironment(rig.renderer, theme)
  rig.scene.environment = nextEnv
  rig.envTex = nextEnv
  prevEnv?.dispose()

  if (theme === 'light') {
    rig.renderer.toneMappingExposure = 1.08
    rig.hemi.color.set('#ffffff')
    rig.hemi.groundColor.set('#cbd5e1')
    rig.hemi.intensity = 1.05
    rig.keyLight.color.set('#ffffff')
    rig.keyLight.intensity = 1.65
    rig.fillLight.color.set('#e2e8f0')
    rig.fillLight.intensity = 0.62
    rig.rimLight.color.set('#93c5fd')
    rig.rimLight.intensity = 0.35
    rig.shadowMat.opacity = 0.15
  } else {
    rig.renderer.toneMappingExposure = 0.98
    rig.hemi.color.set('#cbd5e1')
    rig.hemi.groundColor.set('#05070c')
    rig.hemi.intensity = 0.2
    rig.keyLight.color.set('#f8fafc')
    rig.keyLight.intensity = 1.75
    rig.fillLight.color.set('#94a3b8')
    rig.fillLight.intensity = 0.3
    rig.rimLight.color.set('#3b82f6')
    rig.rimLight.intensity = 0.45
    rig.shadowMat.opacity = 0.56
  }
}

function upgradeToPhysical(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color.clone(),
    roughness: src.roughness,
    metalness: src.metalness,
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale.clone(),
    roughnessMap: src.roughnessMap,
    metalnessMap: src.metalnessMap,
    aoMap: src.aoMap,
    aoMapIntensity: src.aoMapIntensity,
    emissive: src.emissive.clone(),
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    vertexColors: src.vertexColors,
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
  })
}

function buildProceduralMouseGroup(grain: {
  bumpMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
}): {
  group: THREE.Group
  rgbMaterials: THREE.MeshPhysicalMaterial[]
  cidMeshes: HighlightableMesh[]
  trackedMaterials: TrackedMaterial[]
} {
  const group = new THREE.Group()
  const rgbMaterials: THREE.MeshPhysicalMaterial[] = []
  const cidMeshes: HighlightableMesh[] = []
  const trackedMaterials: TrackedMaterial[] = []

  const bodyMat = new THREE.MeshPhysicalMaterial({
    name: 'proc_body',
    color: new THREE.Color(DEFAULT_PROCEDURAL_PALETTE.body),
    roughness: 0.58,
    metalness: 0.04,
    clearcoat: 0.1,
    clearcoatRoughness: 0.52,
    bumpMap: grain.bumpMap,
    bumpScale: 0.0025,
    roughnessMap: grain.roughnessMap,
    envMapIntensity: 0.55,
  })
  const trimMat = new THREE.MeshPhysicalMaterial({
    name: 'proc_trim',
    color: new THREE.Color(DEFAULT_PROCEDURAL_PALETTE.trim),
    roughness: 0.48,
    metalness: 0.18,
    bumpMap: grain.bumpMap,
    bumpScale: 0.002,
    envMapIntensity: 0.6,
  })
  const wheelMat = new THREE.MeshPhysicalMaterial({
    name: 'proc_wheel',
    color: new THREE.Color(DEFAULT_PROCEDURAL_PALETTE.wheel),
    roughness: 0.24,
    metalness: 0.85,
    envMapIntensity: 0.9,
  })
  const ledMat = new THREE.MeshPhysicalMaterial({
    name: 'proc_led',
    color: new THREE.Color('#2563eb'),
    emissive: new THREE.Color('#2563eb'),
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.1,
  })

  trackedMaterials.push(
    { material: bodyMat, nameLower: 'proc_body', originalMap: null, originalVertexColors: false },
    { material: trimMat, nameLower: 'proc_trim', originalMap: null, originalVertexColors: false },
    { material: wheelMat, nameLower: 'proc_wheel', originalMap: null, originalVertexColors: false },
  )
  rgbMaterials.push(ledMat)

  const shellGeo = new THREE.SphereGeometry(1, 36, 24)
  shellGeo.scale(0.68, 0.42, 1.18)
  const shell = new THREE.Mesh(shellGeo, bodyMat)
  shell.position.set(0, 0.26, 0)
  shell.castShadow = true
  shell.receiveShadow = true
  group.add(shell)

  const wingGeo = new THREE.BoxGeometry(0.32, 0.14, 0.85)
  const wing = new THREE.Mesh(wingGeo, trimMat)
  wing.position.set(-0.62, 0.08, 0.1)
  wing.rotation.z = 0.22
  wing.castShadow = true
  wing.receiveShadow = true
  group.add(wing)

  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.16, 24)
  wheelGeo.rotateZ(Math.PI / 2)
  const wheel = new THREE.Mesh(wheelGeo, wheelMat)
  wheel.position.set(0, 0.56, -0.52)
  wheel.castShadow = true
  wheel.receiveShadow = true
  group.add(wheel)
  cidMeshes.push({
    cid: 0x0052,
    mesh: wheel,
    baseEmissive: new THREE.Color('#000000'),
    baseEmissiveIntensity: 0,
  })

  const sideSpecs: Array<{
    cid: number
    pos: [number, number, number]
    size: [number, number, number]
  }> = [
    { cid: 0x0056, pos: [-0.63, 0.34, -0.22], size: [0.09, 0.1, 0.26] },
    { cid: 0x0053, pos: [-0.65, 0.32, 0.12], size: [0.09, 0.1, 0.26] },
    { cid: 0x00c3, pos: [-0.71, 0.15, 0.08], size: [0.1, 0.08, 0.32] },
    { cid: 0x00c4, pos: [0, 0.64, -0.18], size: [0.12, 0.06, 0.18] },
  ]

  for (const spec of sideSpecs) {
    const mat = new THREE.MeshPhysicalMaterial({
      name: 'proc_buttons',
      color: new THREE.Color(DEFAULT_PROCEDURAL_PALETTE.buttons),
      roughness: 0.38,
      metalness: 0.32,
      envMapIntensity: 0.6,
    })
    trackedMaterials.push({
      material: mat,
      nameLower: 'proc_buttons',
      originalMap: null,
      originalVertexColors: false,
    })
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...spec.size), mat)
    mesh.position.set(...spec.pos)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    cidMeshes.push({
      cid: spec.cid,
      mesh,
      baseEmissive: new THREE.Color('#000000'),
      baseEmissiveIntensity: 0,
    })
  }

  const ringGeo = new THREE.TorusGeometry(0.18, 0.025, 12, 32)
  ringGeo.rotateX(Math.PI / 2)
  const emblem = new THREE.Mesh(ringGeo, ledMat)
  emblem.position.set(0, 0.62, 0.45)
  emblem.rotation.x = 0.25
  group.add(emblem)

  return { group, rgbMaterials, cidMeshes, trackedMaterials }
}

const externalTextureCache = new Map<string, THREE.Texture>()
const externalTextureLoader = new THREE.TextureLoader()

function loadGltfColorTexture(url: string): THREE.Texture {
  const cached = externalTextureCache.get(url)
  if (cached) return cached
  const tex = externalTextureLoader.load(url)
  tex.flipY = false
  tex.colorSpace = THREE.SRGBColorSpace
  externalTextureCache.set(url, tex)
  return tex
}

function applyColorwayToMaterials(
  tracked: TrackedMaterial[],
  spec: ModelSpec | null,
  colorwayId: string,
  grain: { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } | null,
) {
  if (!spec) {
    const found =
      PROCEDURAL_MX_COLORWAYS.find((c) => c.id === colorwayId) ?? PROCEDURAL_MX_COLORWAYS[0]
    const palette = found.palette
    for (const item of tracked) {
      if (item.nameLower === 'proc_body') item.material.color.set(palette.body)
      if (item.nameLower === 'proc_trim') item.material.color.set(palette.trim)
      if (item.nameLower === 'proc_wheel') item.material.color.set(palette.wheel)
      if (item.nameLower === 'proc_buttons') item.material.color.set(palette.buttons)
      item.material.needsUpdate = true
    }
    return
  }

  const colorwaySpec = spec.colorways.find((c) => c.id === colorwayId) ?? spec.colorways[0]
  if (!colorwaySpec) return
  const overrides = colorwaySpec.materials

  for (const item of tracked) {
    const ov = overrides[item.nameLower]
    if (!ov) continue

    if (ov.color) item.material.color.set(ov.color)
    if (typeof ov.metalness === 'number') item.material.metalness = ov.metalness
    if (typeof ov.roughness === 'number') item.material.roughness = ov.roughness
    item.material.clearcoat = ov.clearcoat ?? 0
    item.material.clearcoatRoughness = ov.clearcoatRoughness ?? 0.5

    if (ov.polymerGrain && grain && !ov.preserveTexture && !ov.baseColorMapUrl) {
      item.material.bumpMap = grain.bumpMap
      item.material.bumpScale = 0.0028
      item.material.roughnessMap = grain.roughnessMap
    } else if (!item.originalMap && !ov.baseColorMapUrl) {
      item.material.bumpMap = null
      item.material.roughnessMap = null
    }

    item.material.vertexColors = ov.disableVertexColors ? false : item.originalVertexColors
    if (ov.baseColorMapUrl) {
      item.material.map = loadGltfColorTexture(ov.baseColorMapUrl)
    } else if (item.originalMap) {
      item.material.map = ov.preserveTexture ? item.originalMap : null
    }

    item.material.envMapIntensity = (ov.metalness ?? item.material.metalness) > 0.4 ? 0.95 : 0.52
    item.material.needsUpdate = true
  }
}

export function HardwareViewer3D({
  device,
  theme,
  colorway,
  preset,
  presetTrigger,
  autoRotate,
  zoomRequest,
  onUserInteract,
  previewColor,
  previewEffect,
  highlightedCid,
  onSelectCid,
  canvasHeightClass = 'h-[400px] sm:h-[460px] lg:h-[520px] xl:h-dvh',
}: HardwareViewer3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const zoomTargetDistRef = useRef<number | null>(null)
  const modelWorldBoxRef = useRef<THREE.Box3 | null>(null)
  const hasUserMovedCameraRef = useRef(false)
  const trackedMaterialsRef = useRef<TrackedMaterial[]>([])
  const studioRigRef = useRef<StudioRig | null>(null)
  const grainRef = useRef<{
    bumpMap: THREE.CanvasTexture
    roughnessMap: THREE.CanvasTexture
  } | null>(null)

  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [errorForUrl, setErrorForUrl] = useState<{ url: string; message: string } | null>(null)
  const [hoveredCid, setHoveredCid] = useState<number | null>(null)

  const modelSpec: ModelSpec | null = resolveModelForDevice(device)
  const loading = modelSpec !== null && loadedUrl !== modelSpec.url
  const loadError = modelSpec && errorForUrl?.url === modelSpec.url ? errorForUrl.message : null

  useEffect(() => {
    applyColorwayToMaterials(trackedMaterialsRef.current, modelSpec, colorway, grainRef.current)
  }, [colorway, modelSpec])

  useEffect(() => {
    if (studioRigRef.current) {
      applyStudioLighting(studioRigRef.current, theme)
    }
  }, [theme])

  const resolvedEffect: RgbEffectKind = previewEffect ?? device.rgb?.zones[0]?.effect ?? 'fixed'
  const resolvedColorHex = previewColor ?? device.rgb?.zones[0]?.colorHex ?? '#2563eb'
  const hasRgb = Boolean(device.rgb)
  const resolvedHighlightedCid = highlightedCid ?? null

  const stateRef = useRef({
    colorHex: resolvedColorHex,
    effect: resolvedEffect,
    hasRgb,
    highlightedCid: resolvedHighlightedCid,
    autoRotate,
    preset,
    colorway,
    theme,
    onSelectCid,
    onUserInteract,
  })

  useEffect(() => {
    stateRef.current = {
      colorHex: resolvedColorHex,
      effect: resolvedEffect,
      hasRgb,
      highlightedCid: resolvedHighlightedCid,
      autoRotate,
      preset,
      colorway,
      theme,
      onSelectCid,
      onUserInteract,
    }
  })

  const cameraTargetPosRef = useRef<THREE.Vector3 | null>(null)
  const orbitTargetRef = useRef<THREE.Vector3 | null>(null)

  useEffect(() => {
    if (presetTrigger === 0) return
    const container = containerRef.current
    const width = container?.clientWidth || window.innerWidth || 1280
    const height = container?.clientHeight || window.innerHeight || 720
    const pose = computeFramedPresetPose(
      preset,
      modelWorldBoxRef.current ?? DEFAULT_FALLBACK_BOX,
      width,
      height,
    )
    hasUserMovedCameraRef.current = false
    zoomTargetDistRef.current = null
    cameraTargetPosRef.current = pose.position
    orbitTargetRef.current = pose.target
    if (controlsRef.current) {
      controlsRef.current.maxDistance = Math.max(12, pose.distance * 2.2)
    }
  }, [preset, presetTrigger])

  // Smooth dolly in/out driven by the bottom dock +/- buttons
  useEffect(() => {
    if (!zoomRequest || zoomRequest.id === 0) return
    const cam = cameraRef.current
    const ctl = controlsRef.current
    if (!cam || !ctl) return
    hasUserMovedCameraRef.current = true
    // Finish any in-flight preset transition at its destination distance
    const baseDist =
      zoomTargetDistRef.current ??
      (cameraTargetPosRef.current && orbitTargetRef.current
        ? cameraTargetPosRef.current.distanceTo(orbitTargetRef.current)
        : cam.position.distanceTo(ctl.target))
    const factor = zoomRequest.dir > 0 ? ZOOM_STEP_IN : ZOOM_STEP_OUT
    zoomTargetDistRef.current = THREE.MathUtils.clamp(
      baseDist * factor,
      ctl.minDistance,
      ctl.maxDistance,
    )
  }, [zoomRequest])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    trackedMaterialsRef.current = []
    modelWorldBoxRef.current = null
    hasUserMovedCameraRef.current = false

    const grain = createPolymerGrainTextures()
    grainRef.current = grain

    const width = container.clientWidth || window.innerWidth || 480
    const height = container.clientHeight || window.innerHeight || 420

    const scene = new THREE.Scene()

    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, 0.05, 100)
    applyViewportCameraProjection(camera, width, height)
    const initPose = computeFramedPresetPose(
      stateRef.current.preset,
      DEFAULT_FALLBACK_BOX,
      width,
      height,
    )
    camera.position.copy(initPose.position)
    cameraRef.current = camera
    zoomTargetDistRef.current = null

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const hemi = new THREE.HemisphereLight('#ffffff', '#05070c', 0.5)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.7)
    keyLight.position.set(-2.2, 5.2, 1.8)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    keyLight.shadow.camera.near = 1
    keyLight.shadow.camera.far = 16
    keyLight.shadow.camera.left = -3.2
    keyLight.shadow.camera.right = 3.2
    keyLight.shadow.camera.top = 3.2
    keyLight.shadow.camera.bottom = -3.2
    keyLight.shadow.bias = -0.0004
    keyLight.shadow.normalBias = 0.018
    keyLight.shadow.radius = 5.5
    scene.add(keyLight)

    const fillLight = new THREE.DirectionalLight('#cbd5e1', 0.4)
    fillLight.position.set(2.8, 1.8, 3.2)
    scene.add(fillLight)

    const rimLight = new THREE.DirectionalLight('#3b82f6', 0.4)
    rimLight.position.set(2.4, 1.8, -3.6)
    scene.add(rimLight)

    const underGlow = new THREE.PointLight('#2563eb', 0, 4.2, 2.0)
    underGlow.position.set(0, -0.25, 0)
    scene.add(underGlow)

    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.25 })
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), shadowMat)
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.position.y = -0.02
    shadowPlane.receiveShadow = true
    scene.add(shadowPlane)

    const rig: StudioRig = {
      scene,
      renderer,
      hemi,
      keyLight,
      fillLight,
      rimLight,
      shadowMat,
      envTex: null,
    }
    studioRigRef.current = rig
    applyStudioLighting(rig, stateRef.current.theme)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.enablePan = false
    controls.minDistance = 0.9
    controls.maxDistance = Math.max(12, initPose.distance * 2.2)
    controls.maxPolarAngle = Math.PI * 0.48
    controls.target.copy(initPose.target)
    controls.update()
    controlsRef.current = controls

    const modelRoot = new THREE.Group()
    scene.add(modelRoot)

    const rgbMaterials: THREE.MeshPhysicalMaterial[] = []
    const cidMeshes: HighlightableMesh[] = []

    const registerHardwareObject = (
      rootObj: THREE.Object3D,
      spec: ModelSpec | null,
      preTracked?: TrackedMaterial[],
    ) => {
      if (spec?.hiddenNodeNames && spec.hiddenNodeNames.length > 0) {
        const hiddenSet = new Set(spec.hiddenNodeNames.map((n) => n.toLowerCase()))
        const toRemove: THREE.Object3D[] = []
        rootObj.traverse((node) => {
          if (node.name && hiddenSet.has(node.name.toLowerCase())) {
            toRemove.push(node)
          }
        })
        for (const node of toRemove) {
          node.parent?.remove(node)
        }
      }

      const box = new THREE.Box3().setFromObject(rootObj)
      const size = new THREE.Vector3()
      box.getSize(size)

      const maxDim = Math.max(size.x, size.y, size.z) || 1
      const targetSize = spec?.targetSize ?? 2.35
      rootObj.scale.setScalar(targetSize / maxDim)

      const scaledBox = new THREE.Box3().setFromObject(rootObj)
      const scaledCenter = new THREE.Vector3()
      scaledBox.getCenter(scaledCenter)
      rootObj.position.x -= scaledCenter.x
      rootObj.position.z -= scaledCenter.z
      // Gentle studio float height above soft contact shadow
      rootObj.position.y -= scaledBox.min.y - 0.16

      if (spec?.rotation) {
        modelRoot.rotation.set(...spec.rotation)
      }

      const reverseCidMap = new Map<string, number>()
      if (spec?.cidToNodeName) {
        for (const [cidStr, nodeName] of Object.entries(spec.cidToNodeName)) {
          reverseCidMap.set(nodeName.toLowerCase(), Number(cidStr))
        }
      }

      const tracked: TrackedMaterial[] = preTracked ? [...preTracked] : []
      const upgradedCache = new Map<THREE.Material, THREE.MeshPhysicalMaterial>()

      rootObj.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        child.castShadow = true
        child.receiveShadow = true
        ensureBoxUVs(child.geometry)

        const nodeNameLower = (child.name || '').toLowerCase()
        const isRgbNode = Boolean(spec?.rgbNodeNames.some((n) => n.toLowerCase() === nodeNameLower))
        const mappedCid = reverseCidMap.get(nodeNameLower)
        const needsUniqueMat = isRgbNode || mappedCid !== undefined

        const convertMat = (raw: THREE.Material): THREE.Material => {
          if (raw instanceof THREE.MeshPhysicalMaterial) {
            return needsUniqueMat ? raw.clone() : raw
          }
          if (!(raw instanceof THREE.MeshStandardMaterial)) return raw
          if (!needsUniqueMat && upgradedCache.has(raw)) {
            return upgradedCache.get(raw)!
          }
          const phys = upgradeToPhysical(raw)
          if (!needsUniqueMat) upgradedCache.set(raw, phys)
          const matNameLower = (phys.name || '').toLowerCase()
          tracked.push({
            material: phys,
            nameLower: matNameLower,
            originalMap: phys.map ?? null,
            originalVertexColors: phys.vertexColors,
          })
          return phys
        }

        if (Array.isArray(child.material)) {
          child.material = child.material.map(convertMat)
        } else if (child.material) {
          child.material = convertMat(child.material)
        }

        const mats = Array.isArray(child.material) ? child.material : [child.material]
        for (const mat of mats) {
          if (!(mat instanceof THREE.MeshPhysicalMaterial)) continue
          const matNameLower = (mat.name || '').toLowerCase()
          const isRgbMat = Boolean(
            spec?.rgbMaterialNames.some((n) => {
              const target = n.toLowerCase()
              return matNameLower === target || matNameLower.startsWith(target)
            }),
          )
          if (isRgbNode || isRgbMat) {
            rgbMaterials.push(mat)
          }
          if (mappedCid !== undefined) {
            cidMeshes.push({
              cid: mappedCid,
              mesh: child,
              baseEmissive: mat.emissive.clone(),
              baseEmissiveIntensity: mat.emissiveIntensity,
            })
          }
        }
      })

      trackedMaterialsRef.current = tracked
      applyColorwayToMaterials(tracked, spec, stateRef.current.colorway, grain)
      modelRoot.add(rootObj)
      modelRoot.updateMatrixWorld(true)

      const worldBox = new THREE.Box3().setFromObject(modelRoot)
      modelWorldBoxRef.current = worldBox

      const currW = container.clientWidth || width
      const currH = container.clientHeight || height
      const pose = computeFramedPresetPose(stateRef.current.preset, worldBox, currW, currH)
      controls.minDistance = Math.max(0.85, pose.maxDim * 0.32)
      controls.maxDistance = Math.max(12, pose.distance * 2.2)

      if (!hasUserMovedCameraRef.current) {
        cameraTargetPosRef.current = null
        orbitTargetRef.current = null
        zoomTargetDistRef.current = null
        camera.position.copy(pose.position)
        controls.target.copy(pose.target)
        controls.update()
      }
    }

    if (modelSpec) {
      const targetUrl = modelSpec.url
      const loader = new GLTFLoader()
      loader.setMeshoptDecoder(MeshoptDecoder)
      loader.load(
        targetUrl,
        (gltf) => {
          if (disposed) return
          registerHardwareObject(gltf.scene, modelSpec)
          setErrorForUrl(null)
          setLoadedUrl(targetUrl)
        },
        undefined,
        (err) => {
          if (disposed) return
          console.error('GLB load failed:', err)
          setErrorForUrl({
            url: targetUrl,
            message: 'Could not load 3D GLB; showing procedural model.',
          })
          const fallback = buildProceduralMouseGroup(grain)
          rgbMaterials.push(...fallback.rgbMaterials)
          cidMeshes.push(...fallback.cidMeshes)
          registerHardwareObject(fallback.group, null, fallback.trackedMaterials)
          setLoadedUrl(targetUrl)
        },
      )
    } else {
      const fallback = buildProceduralMouseGroup(grain)
      rgbMaterials.push(...fallback.rgbMaterials)
      cidMeshes.push(...fallback.cidMeshes)
      registerHardwareObject(fallback.group, null, fallback.trackedMaterials)
    }

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let localHoveredCid: number | null = null
    let pointerDownPos = { x: 0, y: 0 }

    const hitTestCid = (ev: PointerEvent): number | null => {
      if (cidMeshes.length === 0) return null
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(
        cidMeshes.map((c) => c.mesh),
        false,
      )
      if (hits.length === 0) return null
      const found = cidMeshes.find((c) => c.mesh === hits[0].object)
      return found ? found.cid : null
    }

    const onPointerMove = (ev: PointerEvent) => {
      const cid = hitTestCid(ev)
      if (cid !== localHoveredCid) {
        localHoveredCid = cid
        setHoveredCid(cid)
        renderer.domElement.style.cursor = cid !== null ? 'pointer' : 'grab'
      }
    }

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY }
      hasUserMovedCameraRef.current = true
      cameraTargetPosRef.current = null
      orbitTargetRef.current = null
      stateRef.current.onUserInteract?.()
    }

    const onPointerUp = (ev: PointerEvent) => {
      const dx = Math.abs(ev.clientX - pointerDownPos.x)
      const dy = Math.abs(ev.clientY - pointerDownPos.y)
      if (dx < 5 && dy < 5) {
        const cid = hitTestCid(ev)
        if (cid !== null) {
          stateRef.current.onSelectCid?.(cid)
        }
      }
    }

    // Manual wheel zoom takes over from any pending dock zoom animation
    const onWheel = () => {
      hasUserMovedCameraRef.current = true
      zoomTargetDistRef.current = null
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true })

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width
        const h = entry.contentRect.height
        if (w > 0 && h > 0) {
          applyViewportCameraProjection(camera, w, h)
          renderer.setSize(w, h)

          if (!hasUserMovedCameraRef.current) {
            const pose = computeFramedPresetPose(
              stateRef.current.preset,
              modelWorldBoxRef.current ?? DEFAULT_FALLBACK_BOX,
              w,
              h,
            )
            controls.maxDistance = Math.max(12, pose.distance * 2.2)
            camera.position.copy(pose.position)
            controls.target.copy(pose.target)
            controls.update()
          }
        }
      }
    })
    resizeObserver.observe(container)

    const timer = new THREE.Timer()
    timer.connect(document)
    const tempColor = new THREE.Color()
    const highlightPrimary = new THREE.Color('#2563eb')
    let frameId = 0

    const animate = (timestamp?: number) => {
      frameId = requestAnimationFrame(animate)
      timer.update(timestamp)
      const elapsed = timer.getElapsed()
      const st = stateRef.current

      if (cameraTargetPosRef.current && orbitTargetRef.current) {
        camera.position.lerp(cameraTargetPosRef.current, 0.085)
        controls.target.lerp(orbitTargetRef.current, 0.085)
        if (camera.position.distanceTo(cameraTargetPosRef.current) < 0.02) {
          cameraTargetPosRef.current = null
          orbitTargetRef.current = null
        }
      }

      const zoomTarget = zoomTargetDistRef.current
      if (zoomTarget !== null) {
        const lerpTarget = orbitTargetRef.current ?? controls.target
        const anchor = cameraTargetPosRef.current ?? camera.position
        const offset = anchor.clone().sub(lerpTarget)
        const dist = offset.length() || 1
        const nextDist = THREE.MathUtils.lerp(dist, zoomTarget, 0.16)
        offset.setLength(nextDist)
        anchor.copy(lerpTarget).add(offset)
        if (Math.abs(nextDist - zoomTarget) < 0.004) {
          zoomTargetDistRef.current = null
        }
      }

      controls.autoRotate = st.autoRotate
      controls.autoRotateSpeed = 0.9
      controls.update()

      if (st.hasRgb && st.effect !== 'disabled') {
        if (st.effect === 'cycling' || st.effect === 'wave') {
          tempColor.setHSL((elapsed * 0.14) % 1, 0.85, 0.56)
        } else {
          tempColor.set(st.colorHex)
        }
        const pulse =
          st.effect === 'breathing' ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * 2.6)) : 1.0

        underGlow.color.copy(tempColor)
        underGlow.intensity = 0.65 * pulse

        for (const mat of rgbMaterials) {
          mat.emissive.copy(tempColor)
          mat.emissiveIntensity = 1.65 * pulse
        }
      } else {
        underGlow.intensity = 0
        for (const mat of rgbMaterials) {
          mat.emissive.set('#000000')
          mat.emissiveIntensity = 0
        }
      }

      for (const item of cidMeshes) {
        if (!(item.mesh.material instanceof THREE.MeshPhysicalMaterial)) continue
        const mat = item.mesh.material
        const isSelected = st.highlightedCid === item.cid
        const isHovered = localHoveredCid === item.cid
        if (isSelected || isHovered) {
          mat.emissive.copy(highlightPrimary)
          mat.emissiveIntensity = isSelected ? 1.15 : 0.7
        } else {
          mat.emissive.copy(item.baseEmissive)
          mat.emissiveIntensity = item.baseEmissiveIntensity
        }
      }

      renderer.render(scene, camera)
    }

    animate()

    return () => {
      disposed = true
      studioRigRef.current = null
      cancelAnimationFrame(frameId)
      timer.dispose()
      resizeObserver.disconnect()
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('wheel', onWheel)
      cameraRef.current = null
      controlsRef.current = null
      controls.dispose()
      grain.bumpMap.dispose()
      grain.roughnessMap.dispose()
      rig.envTex?.dispose()
      renderer.dispose()
    }
  }, [device.id, modelSpec])

  return (
    <div className="relative w-full select-none">
      <div
        ref={containerRef}
        className={`${canvasHeightClass} w-full cursor-grab active:cursor-grabbing`}
      />

      {loading && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <Loader2 className="size-6 animate-spin text-primary" />
          <span className="mt-2 font-mono text-xs text-muted-foreground">Loading 3D Model…</span>
        </div>
      )}

      {hoveredCid !== null && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 xl:bottom-20">
          <Badge className="bg-primary font-mono text-[10px] text-primary-foreground shadow-sm">
            Click to map 0x{hoveredCid.toString(16).padStart(4, '0')}
          </Badge>
        </div>
      )}

      {loadError && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-border bg-card/90 px-3 py-1 text-[10px] text-muted-foreground shadow-xs xl:bottom-20">
          {loadError}
        </div>
      )}
    </div>
  )
}
