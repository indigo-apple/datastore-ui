// 与 datastore/core/config.go 的 JSON 模型一一对应。

export interface SourceSpec {
  name: string
  type: string

  // mysql 结构化连接参数（推荐）
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  params?: Record<string, string>

  // mysql 完整 DSN（高级 / 兼容写法，优先于上面的结构化字段）
  dsn?: string
  pool?: number
  conn_max_life?: string
  check_conn?: boolean

  // http
  base_url?: string
  bearer?: string
  headers?: Record<string, string>
  pass_through_query?: boolean
  qps?: number
  max_retries?: number | null
  retry_base?: string
  client_timeout?: string

  secrets_masked?: boolean
}

export interface ColumnSpec {
  name: string
  kind?: string
  path?: string
}

export interface ParamSpec {
  name: string
  kind?: string
  required?: boolean
  default?: any
  enum?: string[]
  min?: number | null
  max?: number | null
}

export interface PagerSpec {
  mode: string
  cursor_field?: string
  cursor_param?: string
  offset_param?: string
  page_param?: string
  limit_param?: string
  max_pages?: number
}

/** 嵌套输出：把 JOIN 的扁平结果折叠成结构（一对一 object / 一对多 array）。 */
export interface NestField {
  name: string
  ref?: string
  object?: NestField[]
  array?: { key?: string[]; fields: NestField[] }
}

export interface NestSpec {
  key?: string[]
  fields: NestField[]
}

export interface DataSetSpec {
  name: string
  source: string
  kind?: string

  sql?: string
  sort_whitelist?: Record<string, string>
  strict_params?: boolean

  method?: string
  path?: string
  query_tpl?: string
  records_path?: string
  pager?: PagerSpec | null

  columns: ColumnSpec[]
  params?: ParamSpec[]
  max_rows?: number
  timeout?: string
  overrun?: string

  /** 嵌套输出声明（留空 = 返回扁平行） */
  nest?: NestSpec | null

  /** 服务端附加：自动发现的参数名 */
  discovered_params?: string[]
}

export interface Spec {
  sources?: SourceSpec[]
  datasets?: DataSetSpec[]
}

export interface SourceInfo {
  name: string
  type: string
  addr: string
}

export interface Snapshot {
  rev: number
  sources: SourceInfo[] | null
  datasets: any[] | null
}

export interface ConfigResp {
  rev: number
  spec: Spec
  snapshot: Snapshot
}

export interface QueryResp {
  name: string
  rev: number
  columns: string[]
  rows: Record<string, any>[]
  count: number
  truncated: boolean
  elapsed_ms: number
}

/** POST /sources/test 的返回 */
export interface TestSourceResp {
  ok: boolean
  name?: string
  type?: string
  addr?: string
  elapsed_ms?: number
  error?: string
  detail?: string
  server_version?: string
  http_status?: number
}

/** POST /datasets/test 的返回 */
export interface TestDataSetResp {
  ok: boolean
  name?: string
  columns?: string[]
  rows?: Record<string, any>[]
  count?: number
  truncated?: boolean
  elapsed_ms?: number
  error?: string
}

export const KINDS = ['any', 'string', 'int64', 'float64', 'bool', 'time', 'decimal', 'json']
export const KIND_LABELS: Record<string, string> = {
  any: 'any（原样）',
  string: 'string',
  int64: 'int64',
  float64: 'float64',
  bool: 'bool',
  time: 'time',
  decimal: 'decimal（精确保留）',
  json: 'json',
}
