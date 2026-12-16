import axios from 'axios'
import type {
  ConfigResp,
  DataSetSpec,
  OpenAPIDoc,
  QueryResp,
  SourceSpec,
  Spec,
  TestDataSetResp,
  TestSourceResp,
  VersionDetail,
  VersionsResp,
} from '../types'

const LS_BASE = 'datastore.baseURL'
const LS_TOKEN = 'datastore.token'

export interface ConnState {
  baseURL: string
  token: string
}

export function loadConn(): ConnState {
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
  // 非 localhost 访问（例如通过域名）默认走同源反代 /ds，避免依赖外网可达的 8099 端口。
  const auto = isLocal ? 'http://localhost:8099' : `${location.origin}/ds`
  const saved = localStorage.getItem(LS_BASE) || ''
  // 本机存的 localhost 地址换了域名访问后不可用，直接退回自动值
  let usable = saved && !(isLocal === false && /localhost|127\.0\.0\.1/.test(saved))
  // 换端口/换入口访问时（5199 → 8086/dsui）旧地址会连不上，同主机不同端口一律用当前同源 /ds
  if (usable) {
    try {
      const u = new URL(saved)
      if (u.hostname === location.hostname && u.port !== location.port) usable = false
    } catch {
      usable = false
    }
  }
  const baseURL = usable ? saved : auto
  return {
    baseURL,
    token: localStorage.getItem(LS_TOKEN) || '',
  }
}

export function saveConn(baseURL: string, token: string) {
  localStorage.setItem(LS_BASE, baseURL.replace(/\/+$/, ''))
  localStorage.setItem(LS_TOKEN, token)
}

// 每次请求都从 localStorage 读取，切换服务地址后无需重建实例。
const http = axios.create({ timeout: 30000 })

http.interceptors.request.use((cfg) => {
  const c = loadConn()
  cfg.baseURL = c.baseURL
  if (c.token) cfg.headers.Authorization = `Bearer ${c.token}`
  return cfg
})

// 统一响应体 {"code":0,"message":"ok","data":...}：成功时把 data 提出来，
// 调用方直接拿业务数据（res.data = 业务数据）。
http.interceptors.response.use((res) => {
  const body = res.data
  if (body && typeof body === 'object' && !Array.isArray(body) && 'code' in body && 'data' in body) {
    if (body.code !== 0) return Promise.reject(new Error(body.message || '请求失败'))
    res.data = body.data
  }
  return res
})

/** 把后端错误转成一句人话。 */
export function errMsg(e: any): string {
  const d = e?.response?.data
  if (d?.message) return d.message
  if (d?.error) return d.error
  if (e?.code === 'ECONNABORTED') return '请求超时（后端未响应）'
  if (e?.message === 'Network Error') return '网络不通：检查服务地址、CORS 与后端是否启动'
  return e?.message || '请求失败'
}

/** 剪贴板：http 非 localhost 时 navigator.clipboard 不存在，回退到 textarea。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fallthrough */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/** 历史版本相关的两类实体（对应后端 /sources 与 /datasets 前缀） */
export type HistoryKind = 'sources' | 'datasets'

/** 列表检索条件：名称子串 / 修改时间范围 / 版本号 */
export interface ListQuery {
  q?: string
  since?: string
  until?: string
  version?: number
  /** 仅数据集：按所属数据源过滤 */
  source?: string
}

/**
 * 把查询参数编码成 query string 用的键值：
 * - 数组 → 同名重复 key（后端约定重复 key = IN 列表）
 * - 对象 → JSON 字符串；null/undefined 跳过
 * - limit 是传输层保留参数，改名为 _limit（不与业务里叫 limit 的分页参数冲突）
 */
function queryParams(params: Record<string, any>, limit: number): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue
    if (Array.isArray(v)) {
      out[k] = v.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : String(x)))
    } else if (typeof v === 'object') {
      out[k] = JSON.stringify(v)
    } else {
      out[k] = String(v)
    }
  }
  if (limit && limit > 0) out._limit = String(limit)
  return out
}

/** axios 默认会把数组序列化成 a[]=1&a[]=2，后端要重复 key，这里自己拼。 */
function serializeQuery(p: Record<string, string | string[]>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(p || {})) {
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, x))
    else sp.append(k, v)
  }
  return sp.toString()
}

export const api = {
  health: () => http.get<{ ok: boolean; rev: number }>('/healthz'),
  /** 按当前生效配置自动生成的 OpenAPI 文档（后端按 rev 缓存；不套统一信封） */
  openapi: () => http.get<OpenAPIDoc>('/openapi.json'),
  config: () => http.get<ConfigResp>('/config'),
  configWithSecrets: () => http.get<ConfigResp>('/config?secrets=1'),
  putConfig: (spec: Spec, mode: 'merge' | 'replace') => http.put(`/config?mode=${mode}`, spec),

  sources: (params?: ListQuery) => http.get<{ sources: SourceSpec[] }>('/sources', { params }),
  putSource: (s: SourceSpec) => http.put('/sources', s),
  delSource: (name: string) => http.delete(`/sources/${encodeURIComponent(name)}`),

  /** 用尚未保存的配置测一次连通性（不写进后端配置） */
  testSource: (s: SourceSpec) => http.post<TestSourceResp>('/sources/test', s),
  /** 测一个已经保存在后端的数据源 */
  testSourceByName: (name: string) => http.post<TestSourceResp>(`/sources/${encodeURIComponent(name)}/test`),

  datasets: (params?: ListQuery) => http.get<{ datasets: DataSetSpec[] }>('/datasets', { params }),
  putDataSet: (d: DataSetSpec) => http.put('/datasets', d),
  delDataSet: (name: string) => http.delete(`/datasets/${encodeURIComponent(name)}`),

  /** 用尚未保存的数据集定义试跑一次（不写进后端配置） */
  testDataSet: (dataset: DataSetSpec, params: Record<string, any>, limit: number) =>
    http.post<TestDataSetResp>('/datasets/test', { dataset, params, limit }),

  /** 查询走 GET：参数放 query string，数组按同名重复 key 传，返回上限用保留参数 _limit */
  query: (name: string, params: Record<string, any>, limit: number) =>
    http.get<QueryResp>(`/datasets/${encodeURIComponent(name)}/query`, {
      params: queryParams(params, limit),
      paramsSerializer: { serialize: serializeQuery },
    }),

  /** 历史版本列表（新的在前，含删除记录） */
  versions: (kind: HistoryKind, name: string) =>
    http.get<VersionsResp>(`/${kind}/${encodeURIComponent(name)}/versions`),
  /** 某个版本的完整配置 */
  version: (kind: HistoryKind, name: string, version: number) =>
    http.get<VersionDetail>(`/${kind}/${encodeURIComponent(name)}/versions/${version}`),
  /** 回滚：把该版本标记为当前生效（不新增记录） */
  restore: (kind: HistoryKind, name: string, version: number) =>
    http.post(`/${kind}/${encodeURIComponent(name)}/versions/${version}/restore`),
  /** 删除一条历史版本（当前生效的版本不可删） */
  delVersion: (kind: HistoryKind, name: string, version: number) =>
    http.delete(`/${kind}/${encodeURIComponent(name)}/versions/${version}`),
}

export default http
