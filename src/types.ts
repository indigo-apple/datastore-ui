// 与 datastore/core/config.go 的 JSON 模型一一对应。

export interface SourceSpec {
  name: string
  type: string
  /** 用途说明（选填，仅展示用） */
  description?: string

  // SQL 数据源结构化连接参数（mysql / postgres / clickhouse 通用，推荐）
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  params?: Record<string, string>

  // postgres：sslmode，留空 = prefer
  ssl_mode?: string
  // clickhouse：native（默认 9000）| http（8123）
  protocol?: string

  // 完整 DSN（高级 / 兼容写法，优先于上面的结构化字段）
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

  /** 服务端附加：最新版本号与修改时间（列表接口返回） */
  version?: number
  updated_at?: string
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

/** SQL 分页与总数统计 */
export interface PagingSpec {
  mode?: string // none | auto | sql
  limit_param?: string
  offset_param?: string
  /** 页码入参名（可选，1 起）；填了即可用 page 代替 offset */
  page_param?: string
  default_limit?: number
  max_limit?: number
  count?: string // none | auto | sql
  count_sql?: string
  /** 分页单位：row（默认，按结果行）| group（按 nest 的父对象） */
  unit?: string
}

export interface DataSetSpec {
  name: string
  source: string
  /** 用途说明（选填，仅展示用） */
  description?: string
  kind?: string

  sql?: string
  sort_whitelist?: Record<string, string>
  strict_params?: boolean

  method?: string
  path?: string
  query_tpl?: string
  records_path?: string
  /** 从响应根（记录数组之外）提取任意字段，例 {"total": "data.meta.count"} */
  response_fields?: Record<string, string>
  /** 透传响应：直接把上游 JSON 作为 data 返回，不需要 columns / records_path */
  raw_response?: boolean
  /** @deprecated 旧名，等价 response_fields */
  meta_paths?: Record<string, string>
  pager?: PagerSpec | null

  columns: ColumnSpec[]
  params?: ParamSpec[]
  max_rows?: number
  timeout?: string
  overrun?: string

  /** 嵌套输出声明（留空 = 返回扁平行） */
  nest?: NestSpec | null

  /** SQL 分页与总数统计（留空 = 不分页、不统计） */
  paging?: PagingSpec | null

  /** 服务端附加：自动发现的参数名 */
  discovered_params?: string[]

  /** 服务端附加：最新版本号与修改时间（列表接口返回） */
  version?: number
  updated_at?: string
}

/** 一条历史版本的元信息。applied=true 表示它正是当前生效的版本。 */
export interface VersionMeta {
  name: string
  version: number
  created_at: string
  applied: boolean
}

export interface VersionsResp {
  name: string
  kind: string
  versions: VersionMeta[]
}

export interface VersionDetail extends VersionMeta {
  kind: string
  spec: any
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
  /** HTTP 透传响应（raw_response）时没有 rows，data 就是上游 JSON 本身 */
  rows?: Record<string, any>[]
  /** 当前页码（数据集声明了分页才有） */
  page?: number
  page_size?: number
  total?: number | null
  total_pages?: number
  has_more?: boolean
  truncated: boolean
}

/** OpenAPI 文档（GET /openapi.json，后端按配置自动生成） */
export interface OpenAPIParam {
  name: string
  in?: string
  required?: boolean
  description?: string
  schema?: Record<string, any>
}

export interface OpenAPIOperation {
  summary?: string
  description?: string
  parameters?: OpenAPIParam[]
  responses?: Record<string, any>
  /** 后端附加的扩展字段：数据集名 / 类型（sql|http）/ 数据源名 */
  'x-dataset-name'?: string
  'x-dataset-kind'?: string
  'x-dataset-source'?: string
}

export interface OpenAPIDoc {
  openapi: string
  info: { title: string; version: string; description?: string }
  paths: Record<string, { get?: OpenAPIOperation }>
  components?: Record<string, any>
}

/** POST /sources/test 的返回 */
export interface TestSourceResp {
  ok: boolean
  name?: string
  type?: string
  addr?: string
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
  page?: number
  page_size?: number
  total?: number | null
  total_pages?: number
  has_more?: boolean
  truncated?: boolean
  error?: string
}

/** SQL 类型：共用一套表单；默认端口 / 参数提示按类型不同 */
export const SQL_TYPES = ['mysql', 'postgres', 'clickhouse'] as const
export const SQL_TYPE_LABELS: Record<string, string> = {
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  clickhouse: 'ClickHouse',
}
export const SQL_DEFAULT_PORT: Record<string, number> = {
  mysql: 3306,
  postgres: 5432,
  clickhouse: 9000,
}
export const SQL_DSN_PLACEHOLDER: Record<string, string> = {
  mysql: 'user:pass@tcp(10.0.0.5:3306)/erp?charset=utf8mb4',
  postgres: 'postgres://user:pass@10.0.0.5:5432/erp?sslmode=disable',
  clickhouse: 'clickhouse://default:pass@10.0.0.5:9000/analytics',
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
