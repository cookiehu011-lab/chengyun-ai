import { useEffect, useMemo, useRef, useState, Component, type ReactNode } from "react"
import { Map } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import {
  type HeatMetric,
  STREETS,
  generateHeatPoints,
  streetCollection,
  gridCollection,
  gridById,
  DAY_HEAT,
  PLAY_HEAT,
  PREDICT_INDEX,
  TOMORROW_LABEL,
  generateForecastPoints,
} from "../data/dongchengMapData"
import {
  createGaussianPeaksLayer,
  type PeakPoint,
} from "./gaussianPeaksLayer"

// 经典热力配色（柔亮版）：保留 Mapbox 官方经典 ramp 的蓝→青→绿→黄→红递进结构，
// 饱和度介于经典原版与降饱和版之间，兼顾辨识度与产品浅色基调；起点使用产品主蓝。
// 历史与预测共用同一色带；预测态仅通过点位分布（热点街道加密）与「AI 明日预测」徽标区分
const CLASSIC_RAMP = [
  "interpolate",
  ["linear"],
  ["heatmap-density"],
  0,
  "rgba(50, 109, 255, 0)",
  0.1,
  "rgba(50, 109, 255, 0.40)",
  0.3,
  "rgba(30, 190, 235, 0.50)",
  0.5,
  "rgba(72, 205, 140, 0.58)",
  0.7,
  "rgba(255, 190, 60, 0.68)",
  1,
  "rgba(240, 80, 70, 0.82)",
] as unknown as Parameters<Map["setPaintProperty"]>[2]

// 底图瓦片：Esri Canvas 极简浅灰 / 极简深灰底图 + 标注参考层（免 API Key、零水印、WGS-84 原生精准对齐）
const ESRI_LIGHT_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
]
const ESRI_LIGHT_REF_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
]
const ESRI_DARK_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
]
const ESRI_DARK_REF_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
]
const ESRI_ATTRIBUTION =
  "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ"

// 江宁城区矢量路网与水系兜底底图（秦淮河、百家湖、双龙大道、天元路、金箔路、胜太路、麒麟智汇路等）
// 与在线瓦片叠加融合，即使外部瓦片加载慢或离线，江宁依然呈现清晰城区路网与水系
const JIANGNING_WATER_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { kind: "lake", name: "百家湖" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [118.807, 31.936], [118.817, 31.938], [118.819, 31.930],
          [118.812, 31.926], [118.805, 31.930], [118.807, 31.936],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { kind: "lake", name: "九龙湖" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [118.809, 31.907], [118.822, 31.908], [118.824, 31.898],
          [118.812, 31.896], [118.806, 31.901], [118.809, 31.907],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { kind: "river", name: "秦淮新河" },
      geometry: {
        type: "LineString",
        coordinates: [
          [118.765, 31.968], [118.795, 31.961], [118.828, 31.958],
          [118.856, 31.955], [118.885, 31.946], [118.920, 31.935],
        ],
      },
    },
    {
      type: "Feature",
      properties: { kind: "river", name: "秦淮河" },
      geometry: {
        type: "LineString",
        coordinates: [
          [118.838, 31.995], [118.836, 31.970], [118.839, 31.948],
          [118.847, 31.925], [118.862, 31.900],
        ],
      },
    },
  ],
}

const JIANGNING_ROADS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // 纵向主干道：双龙大道、宁宣高速、东山北路/天印大道、绕城/麒麟纵线
    { type: "Feature", properties: { cls: "major", name: "双龙大道" }, geometry: { type: "LineString", coordinates: [[118.818, 32.005], [118.820, 31.965], [118.822, 31.933], [118.825, 31.892]] } },
    { type: "Feature", properties: { cls: "major", name: "机场高速" }, geometry: { type: "LineString", coordinates: [[118.796, 32.005], [118.798, 31.960], [118.800, 31.920], [118.802, 31.885]] } },
    { type: "Feature", properties: { cls: "major", name: "天印大道" }, geometry: { type: "LineString", coordinates: [[118.846, 32.002], [118.847, 31.960], [118.850, 31.930], [118.854, 31.890]] } },
    { type: "Feature", properties: { cls: "major", name: "宁杭高速" }, geometry: { type: "LineString", coordinates: [[118.875, 32.012], [118.870, 31.975], [118.872, 31.938], [118.882, 31.895]] } },
    // 横向主干道：宏运大道、胜太路、天元中路/东路、诚信大道、金箔路、麒麟智汇路
    { type: "Feature", properties: { cls: "major", name: "宏运大道" }, geometry: { type: "LineString", coordinates: [[118.770, 31.969], [118.820, 31.967], [118.865, 31.964], [118.918, 31.962]] } },
    { type: "Feature", properties: { cls: "major", name: "胜太路" }, geometry: { type: "LineString", coordinates: [[118.775, 31.946], [118.826, 31.944], [118.865, 31.945], [118.910, 31.948]] } },
    { type: "Feature", properties: { cls: "major", name: "天元中路" }, geometry: { type: "LineString", coordinates: [[118.772, 31.928], [118.822, 31.931], [118.868, 31.934], [118.916, 31.932]] } },
    { type: "Feature", properties: { cls: "major", name: "诚信大道" }, geometry: { type: "LineString", coordinates: [[118.775, 31.908], [118.824, 31.910], [118.874, 31.912], [118.915, 31.914]] } },
    { type: "Feature", properties: { cls: "major", name: "麒麟智汇路" }, geometry: { type: "LineString", coordinates: [[118.842, 31.986], [118.874, 31.984], [118.915, 31.982]] } },
    // 次干道与城区支路网
    { type: "Feature", properties: { cls: "minor", name: "金箔路" }, geometry: { type: "LineString", coordinates: [[118.820, 31.955], [118.844, 31.953], [118.874, 31.951]] } },
    { type: "Feature", properties: { cls: "minor", name: "上元大街" }, geometry: { type: "LineString", coordinates: [[118.820, 31.949], [118.848, 31.948], [118.880, 31.947]] } },
    { type: "Feature", properties: { cls: "minor", name: "竹山路" }, geometry: { type: "LineString", coordinates: [[118.834, 31.980], [118.835, 31.948], [118.837, 31.912]] } },
    { type: "Feature", properties: { cls: "minor", name: "利源中路" }, geometry: { type: "LineString", coordinates: [[118.810, 31.965], [118.811, 31.935], [118.812, 31.905]] } },
    { type: "Feature", properties: { cls: "minor", name: "文靖路" }, geometry: { type: "LineString", coordinates: [[118.822, 31.960], [118.855, 31.958], [118.890, 31.957]] } },
    { type: "Feature", properties: { cls: "minor", name: "启迪大街" }, geometry: { type: "LineString", coordinates: [[118.858, 32.002], [118.886, 31.984], [118.908, 31.968]] } },
    { type: "Feature", properties: { cls: "minor", name: "龙眠大道" }, geometry: { type: "LineString", coordinates: [[118.862, 31.962], [118.866, 31.932], [118.872, 31.902]] } },
    { type: "Feature", properties: { cls: "minor", name: "潭园西路" }, geometry: { type: "LineString", coordinates: [[118.800, 31.939], [118.845, 31.938], [118.885, 31.937]] } },
    { type: "Feature", properties: { cls: "minor", name: "吉印大道" }, geometry: { type: "LineString", coordinates: [[118.780, 31.895], [118.835, 31.898], [118.895, 31.900]] } },
  ],
}

type SkinKind = "light" | "tech"
type HeatMode = "classic" | "gaussian"

// 从点位集合提取网格峰数据（权重随指标取 weightSevere/weightRepeat，与经典热力同源）
const extractPoints = (
  fc: ReturnType<typeof generateHeatPoints>,
  m: HeatMetric,
): PeakPoint[] =>
  fc.features.map((f) => ({
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    w: Math.min(
      1,
      Number(
        (m === "repeat"
          ? f.properties?.weightRepeat
          : f.properties?.weightSevere) ??
          f.properties?.weight ??
          0.4,
      ),
    ),
  }))

// —— 街道/网格命中（纯本地几何计算）——
// MapLibre v6 与自定义 3D 图层共存时 queryRenderedFeatures 恒返回空，
// 图层委托事件（map.on("click", layerId)）因此永不触发；
// 改用射线法 point-in-polygon 直接对本地 STREETS/GRIDS 数据做命中检测。
const pointInRing = (lng: number, lat: number, ring: [number, number][]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    if (
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    ) {
      inside = !inside
    }
  }
  return inside
}

const streetAt = (lng: number, lat: number) =>
  STREETS.find((s) => pointInRing(lng, lat, s.ring)) ?? null

type SpatialTier = "grid" | "subarea" | "flat"

interface TenantMapPreset {
  center: [number, number]
  zoom: number
  minZoom: number
  anchors: Array<{
    id: string
    name: string
    subArea?: string
    lng: number
    lat: number
    weight: number
    spread: number
    count: number
  }>
}

const TENANT_MAP_PRESETS: Record<string, TenantMapPreset> = {
  jhs: {
    center: [117.8095, 30.4795],
    zoom: 13.5,
    minZoom: 11.5,
    anchors: [
      { id: "cam-j1", name: "祇园寺入口-01 相机", lng: 117.8042, lat: 30.4815, weight: 0.96, spread: 0.0032, count: 28 },
      { id: "cam-j2", name: "化城广场东侧-02 相机", lng: 117.8086, lat: 30.4839, weight: 0.86, spread: 0.0028, count: 22 },
      { id: "cam-j3", name: "百岁宫索道下站-03 相机", lng: 117.8131, lat: 30.4792, weight: 0.76, spread: 0.0030, count: 18 },
      { id: "cam-j5", name: "肉身宝殿北石阶-05 相机", lng: 117.8018, lat: 30.4774, weight: 0.68, spread: 0.0026, count: 14 },
      { id: "cam-j4", name: "天台栈道转折点-04 相机", lng: 117.8210, lat: 30.4688, weight: 0.58, spread: 0.0034, count: 12 },
    ],
  },
  jn: {
    center: [118.842, 31.948],
    zoom: 12.2,
    minZoom: 10.5,
    anchors: [
      { id: "cam-n1", name: "双龙大道-北-08 相机", subArea: "秣陵街道", lng: 118.8214, lat: 31.9326, weight: 0.96, spread: 0.0085, count: 30 },
      { id: "cam-n2", name: "金箔路-南-03 相机", subArea: "东山街道", lng: 118.8435, lat: 31.9531, weight: 0.88, spread: 0.0078, count: 26 },
      { id: "cam-n3", name: "胜太路商业街-05 相机", subArea: "秣陵街道", lng: 118.8260, lat: 31.9442, weight: 0.78, spread: 0.0072, count: 20 },
      { id: "cam-n4", name: "东山北路点位-01 相机", subArea: "东山街道", lng: 118.8488, lat: 31.9480, weight: 0.68, spread: 0.0068, count: 16 },
      { id: "cam-n5", name: "麒麟科创园口-06 相机", subArea: "麒麟街道", lng: 118.8860, lat: 31.9840, weight: 0.58, spread: 0.0085, count: 14 },
    ],
  },
}

function buildTenantHeatPoints(
  tenantId: string,
  isPredict: boolean,
  activeDistrict: string | null,
  hourScale = 1,
): ReturnType<typeof generateHeatPoints> {
  const preset = TENANT_MAP_PRESETS[tenantId]
  if (!preset) {
    const base = isPredict ? generateForecastPoints() : generateHeatPoints()
    if (hourScale === 1) return base
    return {
      ...base,
      features: base.features.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          weightSevere: Math.min(1, Number(f.properties?.weightSevere ?? 0.45) * hourScale),
          weightRepeat: Math.min(1, Number(f.properties?.weightRepeat ?? 0.45) * hourScale),
        },
      })),
    }
  }

  const features: ReturnType<typeof generateHeatPoints>["features"] = []
  const filteredAnchors = activeDistrict
    ? preset.anchors.filter((a) => !a.subArea || a.subArea === activeDistrict)
    : preset.anchors
  const useAnchors = filteredAnchors.length > 0 ? filteredAnchors : preset.anchors

  useAnchors.forEach((anchor, ai) => {
    const n = isPredict ? Math.round(anchor.count * 1.12) : anchor.count
    for (let k = 0; k < n; k++) {
      const angle = ((ai * 13 + k * 47) % 360) * (Math.PI / 180)
      const distRatio = ((k * 29 + ai * 7) % 100) / 100
      const r = anchor.spread * (isPredict ? 0.82 : 1) * Math.sqrt(distRatio)
      const lng = anchor.lng + Math.cos(angle) * r * 1.18
      const lat = anchor.lat + Math.sin(angle) * r * 0.88
      const decay = 1 - distRatio * 0.48
      const w = Math.min(1, anchor.weight * decay * hourScale)
      features.push({
        type: "Feature",
        properties: {
          id: `${anchor.id}-${k}`,
          street: anchor.subArea ?? anchor.name,
          weight: w,
          weightSevere: w,
          weightRepeat: Math.min(1, w * 0.92),
        },
        geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
      })
    }
  })

  return { type: "FeatureCollection", features }
}

interface DongchengHeatmapMapProps {
  activeDistrict: string | null // street name
  hoveredDistrict: string | null
  activeGridId: string | null
  metric: HeatMetric
  dayIndex: number
  lifecycle: string | null
  tenantId?: string
  tier?: SpatialTier
  subAreas?: string[]
  unitTerm?: string
  forecastHour?: number | null
  onDistrictClick: (name: string | null) => void
  onDistrictHover: (name: string | null) => void
  onGridClick: (id: string | null) => void
  onHeatModeChange?: (mode: HeatMode) => void
}

export default function DongchengHeatmapMap({
  activeDistrict,
  hoveredDistrict,
  activeGridId,
  metric,
  dayIndex,
  lifecycle,
  tenantId = "dc",
  tier = "grid",
  subAreas = [],
  unitTerm = "街道",
  forecastHour = null,
  onDistrictClick,
  onDistrictHover,
  onGridClick,
  onHeatModeChange,
}: DongchengHeatmapMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const initRef = useRef(false)
  const layersAddedRef = useRef(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // WebGL2 不可用/上下文创建失败 → 渲染静态降级视图（绝不让异常逃出渲染树导致白屏）
  const [noWebGL, setNoWebGL] = useState<boolean>(() => !webgl2Available())
  // 皮肤跟随 data-skin 属性（宿主运行时可能直接改写，用 MutationObserver 监听）
  const [skin, setSkin] = useState<SkinKind>(() =>
    document.documentElement.getAttribute("data-skin") === "tech"
      ? "tech"
      : "light",
  )
  // 热力样式：经典热力云 / 高斯峰状热力（共用同一份点位数据，仅渲染方式不同）
  const [heatMode, setHeatMode] = useState<HeatMode>("gaussian")
  // 3D 视角（俯仰 + 可拖拽旋转）：默认开启 3D 倾斜视角呈现峰体
  const [pitched, setPitched] = useState(true)
  const [layersReady, setLayersReady] = useState(false)
  // 高斯 3D 网格图层句柄（真实三角网格曲面，见 gaussianPeaksLayer.ts）
  const meshRef = useRef<ReturnType<typeof createGaussianPeaksLayer> | null>(
    null,
  )
  // 供 map 事件回调内读取最新热力模式
  const heatModeRef = useRef<HeatMode>(heatMode)
  heatModeRef.current = heatMode
  // 供 map 事件回调内读取最新皮肤（避免闭包捕获初始值）
  const skinRef = useRef<SkinKind>(skin)
  skinRef.current = skin
  // 供 map 事件回调内读取最新选中态与回调（init effect 仅注册一次事件，闭包需经 ref 取新值）
  const activeDistrictRef = useRef(activeDistrict)
  activeDistrictRef.current = activeDistrict
  const activeGridIdRef = useRef(activeGridId)
  activeGridIdRef.current = activeGridId
  const tierRef = useRef<SpatialTier>(tier)
  tierRef.current = tier
  const tenantIdRef = useRef(tenantId)
  tenantIdRef.current = tenantId
  const prevTenantIdRef = useRef(tenantId)
  const cbRef = useRef({ onDistrictClick, onDistrictHover, onGridClick })
  cbRef.current = { onDistrictClick, onDistrictHover, onGridClick }

  // 小时级预测热力权重调制因子（00:00-23:00）
  const hourFactor = useMemo(() => {
    if (dayIndex < PREDICT_INDEX || forecastHour === null) return 1
    if (tenantId === "jhs") {
      // 景区：10-16 时客流高峰，夜间低位
      if (forecastHour >= 10 && forecastHour <= 15) return 1.15
      if (forecastHour >= 8 && forecastHour <= 17) return 0.88
      return 0.45
    }
    // 城市：07-10 早高峰、17-19 晚高峰
    if (forecastHour === 7 || forecastHour === 8) return 1.18
    if ((forecastHour >= 9 && forecastHour <= 11) || (forecastHour >= 17 && forecastHour <= 19)) return 0.96
    if (forecastHour >= 12 && forecastHour <= 16) return 0.78
    if (forecastHour >= 20 && forecastHour <= 22) return 0.62
    return 0.42
  }, [dayIndex, forecastHour, tenantId])

  useEffect(() => {
    const el = document.documentElement
    const obs = new MutationObserver(() => {
      setSkin(el.getAttribute("data-skin") === "tech" ? "tech" : "light")
    })
    obs.observe(el, { attributes: true, attributeFilter: ["data-skin"] })
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    // 无 WebGL2 环境：跳过 maplibre 初始化，直接渲染静态降级视图
    if (noWebGL) return
    if (!mapContainer.current || initRef.current) return
    initRef.current = true

    // WebGL 上下文创建可能同步抛错（无 GPU/驱动禁用/浏览器策略），
    // 必须就地捕获降级，否则异常会冲垮 React 渲染树导致整页白屏
    let map: Map | null = null
    const initPreset = TENANT_MAP_PRESETS[tenantIdRef.current]
    try {
      map = new Map({
        container: mapContainer.current,
        style: {
          version: 8,
          sources: {},
          layers: [],
        },
        center: initPreset ? initPreset.center : [116.415, 39.915],
        zoom: initPreset ? initPreset.zoom : 12.4,
        minZoom: initPreset ? initPreset.minZoom : 10.5,
        maxZoom: 16,
        pitch: 0,
        bearing: 0,
        attributionControl: false,
      })
    } catch {
      initRef.current = false
      setNoWebGL(true)
      return
    }

    mapRef.current = map
    // 调试句柄：暴露给控制台/E2E 验证使用（只读）
    ;(window as unknown as { __map?: Map }).__map = map

    map.on("error", (e) => {
      const msg = String(e.error?.message || "")
      if (msg.includes("abort") || msg.includes("Abort")) return
      // WebGL 上下文丢失/创建失败等致命错误：销毁实例整体降级，而非只弹红条
      if (/webgl|context\s*lost|gpu/i.test(msg)) {
        try {
          map.remove()
        } catch {
          // ignore
        }
        mapRef.current = null
        setNoWebGL(true)
        return
      }
      setError(msg || "地图渲染错误")
    })
    // 开放地图旋转/俯仰：右键拖拽或 Ctrl+拖拽旋转，Shift+↑↓ 俯仰
    map.dragRotate.enable()
    if (map.touchZoomRotate) {
      ;(map.touchZoomRotate as unknown as { enableRotation: () => void }).enableRotation()
    }
    ;(window as any).__heatmapMap = map

    const addLayers = () => {
      if (layersAddedRef.current) return
      if (!map.isStyleLoaded()) {
        // eslint-disable-next-line no-console
        console.log("style not loaded yet, retrying...")
        return
      }
      layersAddedRef.current = true
      try {
        // 0. 皮肤初值：init 时按当前皮肤构建底图与矢量层配色
        //    （effect 首跑时 style 可能仍处于加载态，init 内直接应用最可靠）
        const techInit = skinRef.current === "tech"

        // 1. Base raster tiles (added first so vector layers draw on top)
        map.addSource("carto", {
          type: "raster",
          tiles: techInit ? ESRI_DARK_TILES : ESRI_LIGHT_TILES,
          tileSize: 256,
          maxzoom: 16,
          attribution: ESRI_ATTRIBUTION,
        })
        map.addLayer({
          id: "carto-layer",
          type: "raster",
          source: "carto",
          minzoom: 0,
          maxzoom: 22,
          paint: {
            // 清爽皮肤：Esri 极简浅灰底图微压亮度（0.93）呈轻盈浅灰，与白色卡片自然分层；科技皮肤：极简深灰增强路网层次
            "raster-brightness-min": techInit ? 0.02 : 0,
            "raster-brightness-max": techInit ? 0.96 : 0.93,
            "raster-saturation": techInit ? 0.05 : 0.08,
            "raster-contrast": techInit ? 0.14 : 0.13,
            "raster-opacity": 1,
          },
        })
        map.addSource("carto-ref", {
          type: "raster",
          tiles: techInit ? ESRI_DARK_REF_TILES : ESRI_LIGHT_REF_TILES,
          tileSize: 256,
          maxzoom: 16,
        })
        map.addLayer({
          id: "carto-ref-layer",
          type: "raster",
          source: "carto-ref",
          minzoom: 0,
          maxzoom: 22,
          paint: {
            "raster-opacity": techInit ? 0.78 : 0.85,
          },
        })

        // 1b. 江宁城区矢量路网与水系兜底层（仅 tenantId === "jn" 可见，保证路网始终清晰可见）
        map.addSource("jn-water", {
          type: "geojson",
          data: JIANGNING_WATER_GEOJSON,
        })
        map.addSource("jn-roads", {
          type: "geojson",
          data: JIANGNING_ROADS_GEOJSON,
        })
        const jnVis = tenantIdRef.current === "jn" ? "visible" : "none"
        map.addLayer({
          id: "jn-water-fill",
          type: "fill",
          source: "jn-water",
          filter: ["==", ["get", "kind"], "lake"],
          layout: { visibility: jnVis },
          paint: {
            "fill-color": techInit ? "#0E2952" : "#CFE6F9",
            "fill-opacity": 0.55,
          },
        })
        map.addLayer({
          id: "jn-water-line",
          type: "line",
          source: "jn-water",
          filter: ["==", ["get", "kind"], "river"],
          layout: { visibility: jnVis, "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": techInit ? "#133566" : "#C5E2FA",
            "line-width": 4.5,
            "line-opacity": 0.65,
          },
        })
        map.addLayer({
          id: "jn-roads-casing",
          type: "line",
          source: "jn-roads",
          layout: { visibility: jnVis, "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": techInit ? "#163056" : "#CBD5E1",
            "line-width": ["case", ["==", ["get", "cls"], "major"], 4.5, 2.6],
            "line-opacity": 0.52,
          },
        })
        map.addLayer({
          id: "jn-roads-inner",
          type: "line",
          source: "jn-roads",
          layout: { visibility: jnVis, "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": techInit ? "#23497D" : "#FFFFFF",
            "line-width": ["case", ["==", ["get", "cls"], "major"], 2.8, 1.5],
            "line-opacity": 0.68,
          },
        })

        // 2. Street boundary polygons
        map.addSource("streets", {
          type: "geojson",
          data: streetCollection(),
        })

        map.addLayer({
          id: "street-fills",
          type: "fill",
          source: "streets",
          paint: {
            "fill-color": techInit ? "#102A54" : "#2563EB",
            "fill-opacity": techInit ? 0.24 : 0.07,
          },
        })

        map.addLayer({
          id: "street-lines",
          type: "line",
          source: "streets",
          paint: {
            "line-color": techInit ? "#2B4F82" : "#7EA6E8",
            "line-width": 1.25,
          },
        })

        // Invisible hover/drill layer for streets
        map.addLayer({
          id: "street-hover",
          type: "fill",
          source: "streets",
          paint: {
            "fill-color": "#326DFF",
            "fill-opacity": 0,
          },
        })

        // 3. Grid polygons
        map.addSource("grids", {
          type: "geojson",
          data: gridCollection(null),
        })

        map.addLayer({
          id: "grid-fills",
          type: "fill",
          source: "grids",
          paint: {
            "fill-color": "#DDEDF8",
            "fill-opacity": 0,
          },
        })

        map.addLayer({
          id: "grid-lines",
          type: "line",
          source: "grids",
          paint: {
            "line-color": "#326DFF",
            "line-width": 1,
            "line-opacity": 0,
          },
        })

        map.addLayer({
          id: "grid-hover",
          type: "fill",
          source: "grids",
          paint: {
            "fill-color": "#326DFF",
            "fill-opacity": 0,
          },
        })

        // 4. Heatmap cloud layer
        const initPts = buildTenantHeatPoints(
          tenantIdRef.current,
          dayIndex >= PREDICT_INDEX,
          activeDistrictRef.current,
          hourFactor,
        )
        map.addSource("events", {
          type: "geojson",
          data: initPts,
        })

        map.addLayer({
          id: "heatmap",
          type: "heatmap",
          source: "events",
          paint: {
            "heatmap-weight": [
              "coalesce",
              ["get", metric === "severe" ? "weightSevere" : "weightRepeat"],
              0.35,
            ],
            "heatmap-intensity": 1.2,
            "heatmap-color": CLASSIC_RAMP,
            "heatmap-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              34,
              12,
              62,
              14,
              96,
              16,
              136,
            ],
            "heatmap-opacity": 0.85,
          },
        })

        // 非网格租户（如九华山景区、江宁无网格模式）隐藏东城街道与网格矢量边界，纯享电子底图+热力峰
        if (tierRef.current !== "grid") {
          for (const lid of ["street-fills", "street-lines", "street-hover", "grid-fills", "grid-lines", "grid-hover"]) {
            if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "none")
          }
        }

        // 5. Gaussian 3D peaks：真实三角网格钟形曲面（自定义 WebGL 图层），
        //    与 events 源同一份点位（密度严格一致），平滑无台阶
        const mesh = createGaussianPeaksLayer()
        map.addLayer(mesh.layer)
        mesh.setSkin(skinRef.current)
        mesh.setVisible(heatModeRef.current === "gaussian")
        mesh.setData(extractPoints(initPts, metric))
        meshRef.current = mesh

        // 街道/网格点击与悬停：仅在 grid 档位下启用东城多边形命中
        const canvas = map.getCanvas()
        let hoverName: string | null = null
        let hoverCursor = ""
        let moveRaf = 0
        let pending: { lng: number; lat: number } | null = null

        const applyHover = () => {
          moveRaf = 0
          if (!pending) return
          if (tierRef.current !== "grid") return
          const { lng, lat } = pending
          const street = streetAt(lng, lat)
          const over = street !== null
          const name = street?.name ?? null
          if (name !== hoverName) {
            hoverName = name
            setHovered(name)
            cbRef.current.onDistrictHover(name)
          }
          const cursor = over ? "pointer" : ""
          if (cursor !== hoverCursor) {
            hoverCursor = cursor
            canvas.style.cursor = cursor
          }
        }

        map.on("mousemove", (e) => {
          pending = { lng: e.lngLat.lng, lat: e.lngLat.lat }
          if (!moveRaf) moveRaf = requestAnimationFrame(applyHover)
        })

        map.on("mouseout", () => {
          if (moveRaf) {
            cancelAnimationFrame(moveRaf)
            moveRaf = 0
          }
          pending = null
          if (hoverName !== null) {
            hoverName = null
            setHovered(null)
            cbRef.current.onDistrictHover(null)
          }
          if (hoverCursor !== "") {
            hoverCursor = ""
            canvas.style.cursor = ""
          }
        })

        map.on("click", (e) => {
          if (tierRef.current !== "grid") return
          const { lng, lat } = e.lngLat
          const street = streetAt(lng, lat)
          if (street) {
            cbRef.current.onDistrictClick(
              activeDistrictRef.current === street.name ? null : street.name,
            )
            cbRef.current.onGridClick(null)
          }
        })

        setLayersReady(true)
        // 调试出口：供线上诊断热力图层状态（图层可见性 / 数据源要素数）
        ;(window as unknown as { __heatMap?: maplibregl.Map }).__heatMap = map
      } catch (err) {
        layersAddedRef.current = false
        setError(String(err))
      }
    }

    map.on("load", addLayers)

    // Fallback: ensure layers are added even if load event timing is unusual
    const fallbackTimers = [300, 800, 1500, 2500].map((ms) =>
      setTimeout(() => {
        if (!layersAddedRef.current) addLayers()
      }, ms),
    )

    // Ensure the map renders correctly if the container size changed after init
    const resize = () => {
      map.resize()
      map.triggerRepaint()
    }
    const ro = new ResizeObserver(resize)
    if (mapContainer.current) ro.observe(mapContainer.current)
    window.addEventListener("resize", resize)

    return () => {
      fallbackTimers.forEach(clearTimeout)
      ro.disconnect()
      window.removeEventListener("resize", resize)
      map.remove()
      mapRef.current = null
      initRef.current = false
      layersAddedRef.current = false
    }
  }, [])

  // Sync hover / active highlight on street polygons
  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return

    const targetName = hoveredDistrict ?? hovered ?? null
    const targetId = STREETS.find(
      (s) => s.name === (activeDistrict || targetName),
    )?.id

    try {
      // 地图填充色随皮肤取值（mapbox 表达式不能用 CSS 变量）
      const tech = skin === "tech"
      map.setPaintProperty("street-fills", "fill-color", [
        "case",
        ["==", ["get", "id"], activeDistrict ? (targetId ?? "") : ""],
        tech ? "#1E40AF" : "#2563EB",
        tech ? "#102A54" : "#326DFF",
      ])
      map.setPaintProperty("street-fills", "fill-opacity", [
        "case",
        ["==", ["get", "id"], activeDistrict ? (targetId ?? "") : ""],
        tech ? 0.34 : 0.16,
        tech ? 0.24 : 0.07,
      ])

      map.setPaintProperty("street-hover", "fill-opacity", [
        "case",
        ["==", ["get", "id"], activeDistrict ? (targetId ?? "") : ""],
        activeDistrict ? 0.22 : 0,
        ["==", ["get", "name"], targetName ?? ""],
        0.12,
        0,
      ])

      map.setPaintProperty("street-lines", "line-color", [
        "case",
        ["==", ["get", "id"], targetId ?? ""],
        "#326DFF",
        tech ? "#2B4F82" : "#7EA6E8",
      ])

      map.setPaintProperty("street-lines", "line-width", [
        "case",
        ["==", ["get", "id"], targetId ?? ""],
        2,
        1,
      ])
    } catch {
      // layers may not be ready yet
    }
  }, [activeDistrict, hoveredDistrict, hovered, skin, layersReady])

  // 皮肤同步：底图瓦片亮/暗切换 + 街道描边默认色 + 容器背景 + 高斯配色刷新
  useEffect(() => {
    const map = mapRef.current
    const tech = skin === "tech"
    if (mapContainer.current) {
      mapContainer.current.style.background = tech ? "#0A1830" : "#F3FAFF"
    }
    if (!map || !layersReady) return

    // style 可能仍在消化 init 时添加的图层（isStyleLoaded 为 false），
    // 此时挂 idle 回调重试，避免首跑早退后永不生效
    const applySkin = () => {
      try {
        // maplibre v6 的 setTiles 对 raster 源不触发重绘，直接重建底图源最可靠
        if (map.getLayer("carto-ref-layer")) map.removeLayer("carto-ref-layer")
        if (map.getSource("carto-ref")) map.removeSource("carto-ref")
        if (map.getLayer("carto-layer")) map.removeLayer("carto-layer")
        if (map.getSource("carto")) map.removeSource("carto")
        const beforeLayer = map.getLayer("jn-water-fill") ? "jn-water-fill" : "street-fills"
        map.addSource("carto", {
          type: "raster",
          tiles: tech ? ESRI_DARK_TILES : ESRI_LIGHT_TILES,
          tileSize: 256,
          maxzoom: 16,
          attribution: ESRI_ATTRIBUTION,
        })
        map.addLayer(
          {
            id: "carto-layer",
            type: "raster",
            source: "carto",
            paint: {
              "raster-brightness-min": tech ? 0.02 : 0,
              "raster-brightness-max": tech ? 0.96 : 0.93,
              "raster-saturation": tech ? 0.05 : 0.08,
              "raster-contrast": tech ? 0.14 : 0.13,
              "raster-opacity": 1,
            },
          },
          beforeLayer,
        )
        map.addSource("carto-ref", {
          type: "raster",
          tiles: tech ? ESRI_DARK_REF_TILES : ESRI_LIGHT_REF_TILES,
          tileSize: 256,
          maxzoom: 16,
        })
        map.addLayer(
          {
            id: "carto-ref-layer",
            type: "raster",
            source: "carto-ref",
            paint: {
              "raster-opacity": tech ? 0.78 : 0.85,
            },
          },
          beforeLayer,
        )

        // 江宁兜底矢量路网与水系同步皮肤配色
        if (map.getLayer("jn-water-fill")) {
          map.setPaintProperty("jn-water-fill", "fill-color", tech ? "#0E2952" : "#CFE6F9")
        }
        if (map.getLayer("jn-water-line")) {
          map.setPaintProperty("jn-water-line", "line-color", tech ? "#133566" : "#C5E2FA")
        }
        if (map.getLayer("jn-roads-casing")) {
          map.setPaintProperty("jn-roads-casing", "line-color", tech ? "#163056" : "#CBD5E1")
        }
        if (map.getLayer("jn-roads-inner")) {
          map.setPaintProperty("jn-roads-inner", "line-color", tech ? "#23497D" : "#FFFFFF")
        }

        // 高斯网格峰配色随皮肤刷新
        meshRef.current?.setSkin(skin)
      } catch {
        // ignore
      }
    }

    if (map.isStyleLoaded()) {
      applySkin()
    } else {
      map.once("idle", applySkin)
    }
    return () => {
      map.off("idle", applySkin)
    }
  }, [skin, layersReady])

  // 热力样式切换：经典热力云 ↔ 高斯峰状热力（平滑 3D 网格山体）
  useEffect(() => {
    const map = mapRef.current
    // 俯仰与网格峰显隐不依赖样式就绪，保证任何时刻切换都生效
    setPitched(heatMode === "gaussian")
    meshRef.current?.setVisible(heatMode === "gaussian")
    if (!map) return

    // visibility 必须最终生效：ArcGIS 底图瓦片在国内网络可能长时间挂起，
    // isStyleLoaded()/idle 长期不就绪——旧逻辑直接 return 会把「切回经典热力」
    // 的可见性设置丢掉 → 热力云消失。改为无条件执行 + 失败短重试，
    // setLayoutProperty 在 style 对象创建后（图层已 addLayer）即可生效。
    const applyVisibility = (attempt = 0): void => {
      try {
        map.setLayoutProperty(
          "heatmap",
          "visibility",
          heatMode === "classic" ? "visible" : "none",
        )
      } catch {
        if (attempt < 10) window.setTimeout(() => applyVisibility(attempt + 1), 500)
      }
    }
    applyVisibility()
  }, [heatMode, layersReady])

  // 3D 视角：俯仰角过渡；倾斜时辖区面/描边淡化融入底图（大面积纯色面在斜视角下突兀），
  // 恢复俯视还原
  useEffect(() => {
    const map = mapRef.current
    if (!map || !layersReady) return
    map.easeTo({ pitch: pitched ? 55 : 0, duration: 700 })
    try {
      map.setPaintProperty("street-fills", "fill-opacity", pitched ? 0.2 : 0.82)
      map.setPaintProperty("street-lines", "line-opacity", pitched ? 0.25 : 1)
    } catch {
      // 图层尚未就绪时忽略，下一次切换会重新应用
    }
  }, [pitched, layersReady])

  // Sync grid visibility + highlight
  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return

    const activeStreetId = activeDistrict
      ? (STREETS.find((s) => s.name === activeDistrict)?.id ?? null)
      : null

    try {
      const gridsSource = map.getSource(
        "grids",
      ) as maplibregl.GeoJSONSource | undefined
      gridsSource?.setData(gridCollection(activeStreetId))

      // 网格仅在明确聚焦（事件轮播/外部联动设置 activeGridId）时显示；
      // 仅选中街道时保持隐藏，地图默认只展示街道层级
      const visible = activeGridId ? 1 : 0
      map.setPaintProperty("grid-fills", "fill-opacity", visible * 0.35)
      map.setPaintProperty("grid-lines", "line-opacity", visible * 0.7)
      map.setPaintProperty("grid-hover", "fill-opacity", [
        "case",
        ["==", ["get", "id"], activeGridId ?? ""],
        0.2,
        0,
      ])
    } catch {
      // ignore
    }
  }, [activeDistrict, activeGridId])

  // 租户/空间模式切换联动：切换中心经纬度、多边形图层显隐与热力数据源
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const showPolys = tier === "grid"
    const showJnBase = tenantId === "jn"
    try {
      for (const lid of ["street-fills", "street-lines", "street-hover", "grid-fills", "grid-lines", "grid-hover"]) {
        if (map.getLayer(lid)) {
          map.setLayoutProperty(lid, "visibility", showPolys ? "visible" : "none")
        }
      }
      for (const lid of ["jn-water-fill", "jn-water-line", "jn-roads-casing", "jn-roads-inner"]) {
        if (map.getLayer(lid)) {
          map.setLayoutProperty(lid, "visibility", showJnBase ? "visible" : "none")
        }
      }
    } catch {
      // ignore if layers not ready yet
    }
    const preset = TENANT_MAP_PRESETS[tenantId]
    const targetCenter: [number, number] = preset ? preset.center : [116.415, 39.915]
    const targetZoom = preset ? preset.zoom : 12.4
    map.jumpTo({
      center: targetCenter,
      zoom: targetZoom,
      pitch: pitched ? 55 : 0,
      bearing: 0,
    })
    map.triggerRepaint()
  }, [tenantId, tier, layersReady])

  // Sync metric weight + playback day + tenant + hourly forecast factor
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const isPredict = dayIndex >= PREDICT_INDEX
    const pts = buildTenantHeatPoints(tenantId, isPredict, activeDistrict, hourFactor)
    try {
      const dayFactor = ((isPredict ? PLAY_HEAT : DAY_HEAT)[dayIndex] ?? 1) * hourFactor
      map.setPaintProperty("heatmap", "heatmap-weight", [
        "coalesce",
        ["get", metric === "severe" ? "weightSevere" : "weightRepeat"],
        0.35,
      ])
      map.setPaintProperty(
        "heatmap",
        "heatmap-intensity",
        Math.max(0.45, 0.65 + dayFactor * 0.35),
      )
      map.setPaintProperty("heatmap", "heatmap-opacity", Math.min(0.92, 0.62 + dayFactor * 0.2))
      map.setPaintProperty("heatmap", "heatmap-color", CLASSIC_RAMP)

      const source = map.getSource("events") as maplibregl.GeoJSONSource | undefined
      source?.setData(pts)
      meshRef.current?.setData(extractPoints(pts, metric))
    } catch {
      // ignore
    }
  }, [metric, dayIndex, lifecycle, tenantId, activeDistrict, hourFactor, layersReady])

  // Zoom to active street / grid / camera anchor
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    // 租户刚刚切换时，上方 jumpTo 已瞬间落位目标区域，跳过冗余 flyTo 避免瓦片重载竞态
    if (prevTenantIdRef.current !== tenantId) {
      prevTenantIdRef.current = tenantId
      return
    }

    const preset = TENANT_MAP_PRESETS[tenantId]
    if (preset) {
      if (activeGridId) {
        const anchor = preset.anchors.find((a) => a.id === activeGridId)
        if (anchor) {
          map.flyTo({ center: [anchor.lng, anchor.lat], zoom: preset.zoom + 1.4, duration: 700, pitch: map.getPitch() })
          return
        }
      }
      if (activeDistrict) {
        const subAnchors = preset.anchors.filter((a) => a.subArea === activeDistrict)
        if (subAnchors.length > 0) {
          const avgLng = subAnchors.reduce((s, a) => s + a.lng, 0) / subAnchors.length
          const avgLat = subAnchors.reduce((s, a) => s + a.lat, 0) / subAnchors.length
          map.flyTo({ center: [avgLng, avgLat], zoom: preset.zoom + 0.85, duration: 750, pitch: map.getPitch() })
          return
        }
      }
      map.flyTo({ center: preset.center, zoom: preset.zoom, duration: 700, pitch: map.getPitch() })
      return
    }

    // 由多边形 ring 计算经纬度包围盒（东城网格模式）
    const boundsOf = (ring: [number, number][]) => {
      let w = 180
      let s = 90
      let e = -180
      let n = -90
      ring.forEach(([x, y]) => {
        w = Math.min(w, x)
        s = Math.min(s, y)
        e = Math.max(e, x)
        n = Math.max(n, y)
      })
      return [
        [w, s],
        [e, n],
      ] as [
        [number, number],
        [number, number],
      ]
    }

    if (activeGridId) {
      const g = gridById(activeGridId)
      if (g) {
        const [lng, lat] = g.center
        map.flyTo({ center: [lng, lat], zoom: 15.2, duration: 700 })
      }
    } else if (activeDistrict) {
      const s = STREETS.find((x) => x.name === activeDistrict)
      if (s) {
        map.fitBounds(boundsOf(s.ring), {
          padding: { top: 90, bottom: 110, left: 60, right: 60 },
          maxZoom: 14.8,
          duration: 850,
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        })
      }
    } else {
      map.flyTo({
        center: [116.415, 39.915],
        zoom: 12.4,
        duration: 700,
        pitch: map.getPitch(),
      })
    }
  }, [activeDistrict, activeGridId, tenantId])

  // 热力模式变化上报（供外部图例等联动）
  useEffect(() => {
    onHeatModeChange?.(heatMode)
  }, [heatMode, onHeatModeChange])

  // 无 WebGL2 / 初始化失败：静态街道平面热力示意 + 提示卡（保留街道点选联动）
  if (noWebGL) {
    return (
      <StaticHeatFallback
        metric={metric}
        dayIndex={dayIndex}
        activeDistrict={activeDistrict}
        onDistrictClick={onDistrictClick}
      />
    )
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div
        ref={mapContainer}
        style={{
          width: "100%",
          height: "100%",
          background: skin === "tech" ? "#0A1830" : "#F3FAFF",
        }}
      />
      {/* 热力图例 + 样式切换 + 3D 视角：与右上角「地图全屏」按钮同行并排 */}
      <div
        style={{
          position: "absolute",
          top: 10,
          right: 54,
          zIndex: 12,
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: 5,
          borderRadius: 999,
          background: "var(--glass-bg-strong)",
          border: "1px solid var(--glass-border)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          boxShadow: "0 4px 14px rgba(22,45,77,0.10)",
        }}
      >
        {/* 热力图例：随当前热力样式联动（低→高 = 事件密度低→高） */}
        <div
          title="热力图例：颜色由冷到暖表示事件密度由低到高"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "0 10px",
          }}
        >
          <span style={{ fontSize: 10, color: "var(--muted-foreground)" }}>
            低
          </span>
          <div
            style={{
              width: 52,
              height: 5,
              borderRadius: 3,
              background:
                heatMode === "gaussian"
                  ? "linear-gradient(to right, #5078FF, #3CD6E6, #5AE4A6, #FFD564, #F9994D)"
                  : "linear-gradient(to right, #326DFF, #24D6D2, #35B985, #FF7A42, #E45E58)",
            }}
          />
          <span style={{ fontSize: 10, color: "var(--muted-foreground)" }}>
            高
          </span>
        </div>
        <div
          style={{
            width: 1,
            margin: "3px 4px",
            background: "var(--glass-border)",
          }}
        />
        {(
          [
            ["classic", "经典热力"],
            ["gaussian", "高斯热力"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setHeatMode(value)}
            style={{
              border: "none",
              cursor: "pointer",
              padding: "5px 13px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: "0.04em",
              background: heatMode === value ? "var(--primary)" : "transparent",
              color: heatMode === value ? "#fff" : "var(--muted-foreground)",
              transition: "all 0.2s ease",
            }}
          >
            {label}
          </button>
        ))}
        <div
          style={{
            width: 1,
            margin: "3px 4px",
            background: "var(--glass-border)",
          }}
        />
        <button
          onClick={() => setPitched((p) => !p)}
          title={pitched ? "恢复俯视平面" : "切换 3D 倾斜视角"}
          style={{
            border: "none",
            cursor: "pointer",
            padding: "5px 13px",
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: "0.04em",
            background: pitched ? "var(--accent)" : "transparent",
            color: pitched ? "#fff" : "var(--muted-foreground)",
            transition: "all 0.2s ease",
          }}
        >
          3D 视角
        </button>
      </div>
      {/* 二级无网格行政街道快捷筛选胶囊（仅 subarea 档位展示；无片区景区 flat 完全隐藏） */}
      {tier === "subarea" && subAreas.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: 72,
            left: 12,
            zIndex: 12,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 8px",
            borderRadius: 999,
            background: "var(--glass-bg-strong)",
            border: "1px solid var(--glass-border)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            boxShadow: "0 4px 14px rgba(22,45,77,0.08)",
          }}
        >
          <span style={{ fontSize: 10.5, color: "var(--muted-foreground)", fontWeight: 600 }}>
            {unitTerm}：
          </span>
          <button
            type="button"
            onClick={() => onDistrictClick(null)}
            style={{
              border: "none",
              cursor: "pointer",
              padding: "2px 9px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              background: !activeDistrict ? "var(--primary)" : "transparent",
              color: !activeDistrict ? "#fff" : "var(--muted-foreground)",
            }}
          >
            全部
          </button>
          {subAreas.map((sa) => (
            <button
              key={sa}
              type="button"
              onClick={() => onDistrictClick(activeDistrict === sa ? null : sa)}
              style={{
                border: "none",
                cursor: "pointer",
                padding: "2px 9px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                background: activeDistrict === sa ? "var(--primary)" : "transparent",
                color: activeDistrict === sa ? "#fff" : "var(--muted-foreground)",
              }}
            >
              {sa}
            </button>
          ))}
        </div>
      )}
      {/* AI 扫描线：主题色横向细线，3s 一轮回自上而下扫过东城区 */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
          zIndex: 10,
        }}
      >
        <div className="map-scanline">
          <span className="map-scanline-core" />
        </div>
      </div>
      {error && (
        <div
          style={{
            position: "absolute",
            top: 8,
            left: 8,
            right: 8,
            background: "rgba(228,94,88,0.92)",
            color: "#fff",
            padding: "6px 10px",
            borderRadius: 4,
            fontSize: 11,
            zIndex: 30,
          }}
        >
          {error}
        </div>
      )}
    </div>
  )
}

/* ─────────────── WebGL2 容错降级 ─────────────── */

/** WebGL2 可用性检测（maplibre-gl v6 硬依赖 WebGL2 上下文） */
export function webgl2Available(): boolean {
  try {
    const canvas = document.createElement("canvas")
    return Boolean(canvas.getContext("webgl2"))
  } catch {
    return false
  }
}

// 静态热力示意配色（与经典热力色带同构的离散档位）
const HEAT_RAMP = ["#326DFF", "#24D6D2", "#35B985", "#FFBA3C", "#F05046"]

/** 静态街道平面热力示意：纯 SVG 等距投影，按热力点位权重聚合街道热度着色，保留街道点选联动 */
export function StaticHeatFallback({
  metric = "repeat",
  dayIndex = 0,
  activeDistrict = null,
  onDistrictClick,
  message,
}: {
  metric?: HeatMetric
  dayIndex?: number
  activeDistrict?: string | null
  onDistrictClick?: (name: string | null) => void
  /** 提示卡文案（ErrorBoundary 降级时描述异常场景；缺省为 WebGL2 不可用提示） */
  message?: string
}) {
  const W = 660
  const H = 520

  const streets = useMemo(() => {
    // 1. 等距投影：经度按中心纬度余弦收缩保持真实纵横比，整体缩放居中
    let minX = 180
    let maxX = -180
    let minY = 90
    let maxY = -90
    for (const s of STREETS)
      for (const [x, y] of s.ring) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    const cosLat = Math.cos(((minY + maxY) / 2) * (Math.PI / 180))
    let gx0 = Infinity
    let gx1 = -Infinity
    let gy0 = Infinity
    let gy1 = -Infinity
    for (const s of STREETS)
      for (const [x, y] of s.ring) {
        const gx = (x - minX) * cosLat
        const gy = y - minY
        if (gx < gx0) gx0 = gx
        if (gx > gx1) gx1 = gx
        if (gy < gy0) gy0 = gy
        if (gy > gy1) gy1 = gy
      }
    const scale = Math.min((W - 48) / (gx1 - gx0), (H - 48) / (gy1 - gy0))
    const offX = (W - (gx1 - gx0) * scale) / 2 - gx0 * scale
    const offY = (H - (gy1 - gy0) * scale) / 2 + gy1 * scale
    const project = (x: number, y: number): [number, number] => [
      offX + (x - minX) * cosLat * scale,
      offY - (y - minY) * scale, // 纬度向上翻转（北在上）
    ]

    // 2. 街道热度：热力点位（预测日切预测点位）按 ring 命中聚合后归一
    const feats = (
      dayIndex >= PREDICT_INDEX ? generateForecastPoints() : generateHeatPoints()
    ).features
    const sums = STREETS.map((s) => {
      let sum = 0
      for (const f of feats) {
        const [x, y] = f.geometry.coordinates
        if (pointInRing(x, y, s.ring))
          sum += Number(
            (metric === "severe"
              ? f.properties?.weightSevere
              : f.properties?.weightRepeat) ??
              f.properties?.weight ??
              0.4,
          )
      }
      return sum
    })
    const max = Math.max(...sums, 1e-6)
    const colorOf = (t: number) =>
      HEAT_RAMP[Math.min(HEAT_RAMP.length - 1, Math.floor(t * HEAT_RAMP.length))]

    return STREETS.map((s, i) => ({
      id: s.id,
      name: s.name,
      d:
        s.ring
          .map(([x, y], j) => {
            const [px, py] = project(x, y)
            return `${j === 0 ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`
          })
          .join(" ") + " Z",
      color: colorOf(sums[i] / max),
      active: s.name === activeDistrict,
    }))
  }, [metric, dayIndex, activeDistrict])

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "var(--grad-page, linear-gradient(165deg, #F3FAFF 0%, #EAF3FC 60%, #E2EDF9 100%))",
      }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        {streets.map((s) => (
          <path
            key={s.id}
            d={s.d}
            fill={s.color}
            fillOpacity={s.active ? 0.88 : 0.68}
            stroke={s.active ? "var(--primary)" : "var(--glass-border, rgba(255,255,255,0.65))"}
            strokeWidth={s.active ? 2.5 : 1.2}
            style={{
              cursor: onDistrictClick ? "pointer" : "default",
              transition: "fill-opacity 0.2s ease",
            }}
            onClick={() => onDistrictClick?.(s.active ? null : s.name)}
          >
            <title>{s.name}</title>
          </path>
        ))}
      </svg>
      {/* 降级提示胶囊：右上布局避开左上「识别中 · 扫描圈」卡片，双皮肤自适应 */}
      <div
        style={{
          position: "absolute",
          top: 12,
          right: 54,
          maxWidth: 290,
          display: "flex",
          gap: 6,
          alignItems: "center",
          padding: "6px 11px",
          borderRadius: 9,
          background: "var(--glass-bg-strong)",
          border: "1px solid rgba(255, 122, 66, 0.38)",
          boxShadow: "var(--shadow)",
          backdropFilter: "blur(10px)",
          WebkitBackdropFilter: "blur(10px)",
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--amber)", flexShrink: 0 }} />
        <span
          style={{
            fontSize: 10.5,
            lineHeight: 1.45,
            color: "var(--text-sub)",
            fontWeight: 600,
          }}
        >
          {message ?? "当前环境未开启 WebGL2，已启用矢量街道热力视图（支持点选街道联动）"}
        </span>
      </div>
      {/* 热力图例 */}
      <div
        style={{
          position: "absolute",
          bottom: 12,
          right: 12,
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "5px 10px",
          borderRadius: 999,
          background: "var(--glass-bg-strong)",
          border: "1px solid var(--border, #DDEDF8)",
          fontSize: 10,
          color: "var(--muted-foreground, #6E8197)",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        低
        <div
          style={{
            width: 52,
            height: 5,
            borderRadius: 3,
            background: `linear-gradient(to right, ${HEAT_RAMP.join(", ")})`,
          }}
        />
        高
      </div>
    </div>
  )
}

/** 地图 ErrorBoundary：捕获渲染期任何异常（含 maplibre 内部抛错），降级为静态示意，绝不冲垮 #root */
export class MapErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { err: Error | null }
> {
  state: { err: Error | null } = { err: null }

  static getDerivedStateFromError(err: Error): { err: Error } {
    return { err }
  }

  componentDidCatch(err: Error): void {
    // eslint-disable-next-line no-console
    console.error("[MapErrorBoundary] 地图渲染异常，已降级：", err)
  }

  render(): ReactNode {
    if (this.state.err) {
      return (
        this.props.fallback ?? (
          <StaticHeatFallback message="地图渲染出现异常，已自动降级为静态街道热力示意图。" />
        )
      )
    }
    return this.props.children
  }
}
