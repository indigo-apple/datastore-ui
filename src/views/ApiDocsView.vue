<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api, copyText, errMsg, loadConn } from '../api/client'
import type { OpenAPIDoc, OpenAPIOperation, OpenAPIParam } from '../types'

const route = useRoute()
const doc = ref<OpenAPIDoc | null>(null)
const loading = ref(false)
const error = ref('')
const keyword = ref('')
const kindFilter = ref<'all' | 'sql' | 'http'>('all')
const openNames = ref<string[]>([])
const activeTab = ref<'docs' | 'raw'>('docs')
const cacheHint = ref('')

interface FieldRow {
  name: string
  type: string
  desc: string
}

interface DatasetDoc {
  name: string
  path: string
  summary: string
  description: string
  kind: string
  source: string
  params: OpenAPIParam[]
  /** rows[] 里的字段（查询响应 data.rows 的 item 属性） */
  rowFields: FieldRow[]
  /** data 里除 rows 外的字段（truncated / page / total ... 或透传说明） */
  dataFields: FieldRow[]
  /** 没有结构化字段时的说明（http 透传、nest 折叠等） */
  dataNote: string
}

function schemaType(schema: Record<string, any> | undefined, fallback = 'any'): string {
  const s = schema || {}
  let t = s.type || fallback
  if (s.format) t += ` (${s.format})`
  if (s.nullable) t += ' | null'
  return t
}

function typeText(p: OpenAPIParam): string {
  const s = p.schema || {}
  let t = s.type || 'any'
  if (s.format) t += ` (${s.format})`
  if (Array.isArray(s.enum)) t = `enum(${s.enum.join('|')})`
  return t
}

function extraText(p: OpenAPIParam): string {
  const s = p.schema || {}
  const parts: string[] = []
  if (s.default !== undefined && s.default !== null) parts.push(`默认 ${JSON.stringify(s.default)}`)
  if (s.minimum !== undefined) parts.push(`≥ ${s.minimum}`)
  if (s.maximum !== undefined) parts.push(`≤ ${s.maximum}`)
  if (Array.isArray(s.enum) && s.enum.length) parts.push(`可选：${s.enum.join(' / ')}`)
  if (p.required) parts.push('必填')
  return parts.join(' · ') || '—'
}

const allItems = computed<DatasetDoc[]>(() => {
  const d = doc.value
  if (!d) return []
  const map = new Map<string, DatasetDoc>()
  for (const [path, methods] of Object.entries(d.paths || {})) {
    const op: OpenAPIOperation | undefined = methods?.get
    if (!op) continue
    const name = op['x-dataset-name'] || path.replace(/^\/datasets\//, '').replace(/\/query$/, '')
    const schema = op.responses?.['200']?.content?.['application/json']?.schema
    const data = schema?.properties?.data || {}
    const dataProps: Record<string, any> = data.properties || {}
    const rowsSchema = dataProps.rows?.items || {}
    const rowProps: Record<string, any> = rowsSchema.properties || {}
    const rowFields: FieldRow[] = Object.entries(rowProps).map(([k, v]: [string, any]) => ({
      name: k,
      type: schemaType(v),
      desc: v?.description || '',
    }))
    const dataFields: FieldRow[] = Object.entries(dataProps)
      .filter(([k]) => k !== 'rows')
      .map(([k, v]: [string, any]) => ({
        name: k,
        type: schemaType(v),
        desc: v?.description || '',
      }))
    let dataNote = ''
    if (!Object.keys(dataProps).length) dataNote = data.description || '上游响应透传'
    else if (rowsSchema.description) dataNote = rowsSchema.description
    map.set(name, {
      name,
      path,
      summary: op.summary || name,
      description: op.description || '',
      kind: op['x-dataset-kind'] || '',
      source: op['x-dataset-source'] || '',
      params: op.parameters || [],
      rowFields,
      dataFields,
      dataNote,
    })
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
})

const items = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return allItems.value.filter((it) => {
    if (kindFilter.value !== 'all' && it.kind !== kindFilter.value) return false
    if (!kw) return true
    return (
      it.name.toLowerCase().includes(kw) ||
      it.summary.toLowerCase().includes(kw) ||
      it.source.toLowerCase().includes(kw)
    )
  })
})

async function load(silent = false) {
  loading.value = true
  error.value = ''
  try {
    const res = await api.openapi()
    doc.value = res.data
    cacheHint.value = String(res.headers?.['x-doc-cache'] || '')
    if (!openNames.value.length) {
      const fromQuery = String(route.query.ds || '')
      if (fromQuery && allItems.value.some((it) => it.name === fromQuery)) {
        keyword.value = fromQuery
        openNames.value = [fromQuery]
      } else if (allItems.value.length && allItems.value.length <= 6) {
        openNames.value = allItems.value.map((it) => it.name)
      }
    }
    if (!silent) ElMessage.success(`文档已加载（${allItems.value.length} 个数据集）`)
  } catch (e: any) {
    error.value = errMsg(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => load(true))

const baseURL = computed(() => loadConn().baseURL.replace(/\/+$/, ''))

function endpointUrl(it: DatasetDoc): string {
  return `${baseURL.value}${it.path}`
}

function curlOf(it: DatasetDoc): string {
  const token = loadConn().token
  const auth = token ? token : '<TOKEN>'
  return `curl "${endpointUrl(it)}" -H "Authorization: Bearer ${auth}"`
}

async function copy(text: string, what: string) {
  if (await copyText(text)) ElMessage.success(`已复制${what}`)
  else ElMessage.warning('复制失败，请手动复制')
}

function openSwagger() {
  const c = loadConn()
  // 新标签打不开自定义请求头，token 放 query 里由 /docs 页面注入到 Swagger UI
  const base = c.baseURL.replace(/\/+$/, '')
  const url = `${base}/docs${c.token ? `?token=${encodeURIComponent(c.token)}` : ''}`
  window.open(url, '_blank')
}

function downloadJSON() {
  if (!doc.value) return
  const blob = new Blob([JSON.stringify(doc.value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `openapi-${doc.value.info?.version || 'doc'}.json`
  a.click()
  URL.revokeObjectURL(url)
}

const rawJson = computed(() => (doc.value ? JSON.stringify(doc.value, null, 2) : ''))
</script>

<template>
  <div class="page-head">
    <div>
      <h2>API 文档</h2>
      <div class="sub">
        由当前生效配置自动生成
        <template v-if="doc"> · OpenAPI {{ doc.openapi }} · {{ doc.info.version }} · {{ allItems.length }} 个数据集</template>
        <template v-if="cacheHint"> · 服务端缓存 {{ cacheHint }}</template>
      </div>
    </div>
    <div>
      <el-button :loading="loading" @click="load(false)">
        <el-icon><Refresh /></el-icon>&nbsp;刷新
      </el-button>
      <el-button @click="openSwagger">
        <el-icon><Link /></el-icon>&nbsp;Swagger UI
      </el-button>
      <el-button type="primary" plain @click="downloadJSON">
        <el-icon><Download /></el-icon>&nbsp;下载 JSON
      </el-button>
    </div>
  </div>

  <div class="hint">
    文档随数据集配置自动更新：数据集 / 参数一改，后端 rev 递增，文档缓存自动失效。
    HTTP 数据源属于透传，只给概要说明、不展开参数与字段；
    SQL 数据源会列出声明的参数、自动发现的占位符、分页参数、排序白名单，以及响应 `rows` 的列类型和分页字段。
    点击「Swagger UI」会在新标签打开后端 <code>/docs</code> 页面，当前 token 会自动带上（无需手动点 Authorize）。
  </div>

  <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" style="margin-bottom: 16px" />

  <el-tabs v-model="activeTab">
    <el-tab-pane label="数据集文档" name="docs">
      <div class="card" style="margin-bottom: 16px">
        <div class="toolbar">
          <el-input v-model="keyword" clearable placeholder="按名称 / 说明 / 数据源搜索" style="width: 280px">
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
          <el-radio-group v-model="kindFilter" size="small">
            <el-radio-button label="all">全部</el-radio-button>
            <el-radio-button label="sql">SQL</el-radio-button>
            <el-radio-button label="http">HTTP</el-radio-button>
          </el-radio-group>
          <span class="muted" style="font-size: 12px; margin-left: auto">
            命中 {{ items.length }} / {{ allItems.length }}
          </span>
        </div>
      </div>

      <div v-if="!items.length" class="empty-tip">
        {{ loading ? '加载中…' : '暂无匹配的数据集' }}
      </div>

      <el-collapse v-model="openNames" class="doc-collapse">
        <el-collapse-item v-for="it in items" :key="it.name" :name="it.name">
          <template #title>
            <div class="doc-title">
              <span class="mono doc-name">{{ it.name }}</span>
              <span v-if="it.summary && it.summary !== it.name" class="doc-summary">{{ it.summary }}</span>
              <el-tag v-if="it.kind" size="small" effect="plain" :type="it.kind === 'http' ? 'warning' : 'primary'">
                {{ it.kind }}
              </el-tag>
              <el-tag v-if="it.source" size="small" type="info" effect="plain">{{ it.source }}</el-tag>
              <span class="muted doc-count">{{ it.params.length }} 个参数</span>
            </div>
          </template>

          <div class="doc-body">
            <p v-if="it.description" class="doc-desc prewrap">{{ it.description }}</p>

            <div class="doc-line">
              <el-tag size="small" type="success" effect="plain" class="mono">GET</el-tag>
              <span class="mono doc-endpoint">{{ it.path }}</span>
              <el-button text size="small" type="primary" @click="copy(endpointUrl(it), '完整地址')">复制地址</el-button>
              <el-button text size="small" @click="copy(curlOf(it), ' curl 命令')">复制 curl</el-button>
              <el-button text size="small" @click="copy(it.name, '数据集名')">复制名称</el-button>
            </div>

            <h4 class="doc-h">查询参数</h4>
            <el-table v-if="it.params.length" :data="it.params" size="small" border>
              <el-table-column label="参数名" width="150">
                <template #default="{ row }"><span class="mono">{{ row.name }}</span></template>
              </el-table-column>
              <el-table-column label="类型" width="170">
                <template #default="{ row }">
                  <el-tag size="small" effect="plain" class="mono">{{ typeText(row) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="约束" width="210">
                <template #default="{ row }"><span class="muted">{{ extraText(row) }}</span></template>
              </el-table-column>
              <el-table-column label="说明" min-width="220">
                <template #default="{ row }">
                  <span class="prewrap">{{ row.description || '—' }}</span>
                </template>
              </el-table-column>
            </el-table>
            <div v-else class="empty-tip" style="padding: 10px 0">
              {{ it.kind === 'http' ? 'HTTP 数据源透传，参数由上游接口决定（不展开）' : '该数据集没有声明参数' }}
            </div>

            <h4 class="doc-h">响应（{{ 'GET' }} 200 · 统一信封 <span class="mono">{code, message, data}</span>）</h4>

            <template v-if="it.rowFields.length">
              <div class="muted" style="font-size: 12px; margin-bottom: 6px">
                行字段 <span class="mono">data.rows[]</span>：
              </div>
              <el-table :data="it.rowFields" size="small" border>
                <el-table-column label="字段" width="180">
                  <template #default="{ row }"><span class="mono">{{ row.name }}</span></template>
                </el-table-column>
                <el-table-column label="类型">
                  <template #default="{ row }">
                    <el-tag size="small" effect="plain" class="mono">{{ row.type }}</el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="说明" min-width="220">
                  <template #default="{ row }"><span class="prewrap">{{ row.desc || '—' }}</span></template>
                </el-table-column>
              </el-table>
            </template>
            <div v-else-if="it.dataNote" class="muted prewrap" style="font-size: 12px; margin-bottom: 12px">
              行结构：{{ it.dataNote }}
            </div>

            <template v-if="it.dataFields.length">
              <div class="muted" style="font-size: 12px; margin: 12px 0 6px">
                响应 <span class="mono">data</span> 字段：
              </div>
              <el-table :data="it.dataFields" size="small" border>
                <el-table-column label="字段" width="180">
                  <template #default="{ row }"><span class="mono">{{ row.name }}</span></template>
                </el-table-column>
                <el-table-column label="类型">
                  <template #default="{ row }">
                    <el-tag size="small" effect="plain" class="mono">{{ row.type }}</el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="说明" min-width="220">
                  <template #default="{ row }"><span class="prewrap">{{ row.desc || '—' }}</span></template>
                </el-table-column>
              </el-table>
            </template>
          </div>
        </el-collapse-item>
      </el-collapse>
    </el-tab-pane>

    <el-tab-pane label="原始 JSON" name="raw">
      <div class="card">
        <div class="toolbar" style="margin-bottom: 10px">
          <span class="muted" style="font-size: 12px">
            等价于 <span class="mono">{{ baseURL }}/openapi.json</span>（不套统一响应信封）
          </span>
          <div style="margin-left: auto">
            <el-button size="small" @click="copy(rawJson, ' JSON')">复制 JSON</el-button>
            <el-button size="small" @click="downloadJSON">下载</el-button>
          </div>
        </div>
        <pre class="json-view">{{ rawJson }}</pre>
      </div>
    </el-tab-pane>
  </el-tabs>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.doc-collapse {
  background: #fff;
  border: 1px solid var(--ds-border);
  border-radius: 10px;
  overflow: hidden;
}
.doc-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.doc-name {
  font-weight: 600;
  color: #1e3a5f;
}
.doc-summary {
  color: var(--ds-muted);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 420px;
}
.doc-count {
  font-size: 12px;
  margin-left: 4px;
}
.doc-body {
  padding: 4px 4px 10px;
}
.doc-desc {
  font-size: 13px;
  color: #3c4f68;
  margin: 0 0 10px;
}
.doc-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.doc-endpoint {
  font-size: 13px;
  color: #24344d;
}
.doc-h {
  margin: 14px 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: #24344d;
}
.json-view {
  background: #f8fafc;
  border: 1px solid var(--ds-border);
  border-radius: 8px;
  padding: 12px 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  max-height: 65vh;
  overflow: auto;
  margin: 0;
  white-space: pre;
}
</style>
