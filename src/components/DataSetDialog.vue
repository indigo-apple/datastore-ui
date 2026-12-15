<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { api, errMsg } from '../api/client'
import { KINDS, KIND_LABELS } from '../types'
import type { DataSetSpec, NestSpec, SourceSpec, TestDataSetResp } from '../types'

const props = defineProps<{
  modelValue: boolean
  dataset: DataSetSpec | null
  sources: SourceSpec[]
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'saved'): void }>()

const formRef = ref<FormInstance>()
const saving = ref(false)
// 试跑（不保存即可验证）
const running = ref(false)
const runLimit = ref(5)
const runResult = ref<TestDataSetResp | null>(null)
/** 试跑结果的行：嵌套字段（对象/数组）转成 JSON 文本再展示 */
const runRows = computed(() =>
  (runResult.value?.rows || []).map((r) => {
    const o: Record<string, any> = {}
    for (const [k, v] of Object.entries(r)) {
      o[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v
    }
    return o
  }),
)
const extraParamsText = ref('')
const testParams = reactive<Record<string, string>>({})
const tab = ref('basic')
const isEdit = computed(() => !!props.dataset)

// 提示文案放在脚本里，避免模板中的 {{ }} 被当成插值。
const HINT_SQL =
  '可选条件写 {{if .status}} ... AND status = :status {{end}}；:name 会被自动发现成参数；' +
  '排序用 {{order .sort}} + 下方白名单；数字 0 需要 {{if hasKey . "limit"}}。'
const HINT_HTTP =
  '路径里的 {id} 会取同名参数；Query 模板中缺值的键值对整对省略。' +
  '列的 JSON 路径在「列定义」里填（如 user.id）。'
// 嵌套输出示例（放在脚本里，避免模板里的花括号被当成插值）
const NEST_EXAMPLE = JSON.stringify(
  {
    key: ['order_id'],
    fields: [
      { name: 'id', ref: 'order_id' },
      { name: 'customer', object: [{ name: 'id', ref: 'customer_id' }, { name: 'name', ref: 'customer_name' }] },
      { name: 'items', array: { key: ['item_id'], fields: [{ name: 'sku', ref: 'sku' }, { name: 'qty', ref: 'qty' }] } },
    ],
  },
  null,
  2,
)
const HINT_NEST =
  'SQL 保持平铺（join 出来就是笛卡尔积），这里声明「怎么折叠」：' +
  'key 是父行主键（留空=不分组，逐行整形）；ref 引用结果列；' +
  'object=一对一（取组内第一行，全 NULL 输出 null）；' +
  'array=一对多（组内所有行成数组，key 用来给子行去重，能治多个一对多 join 的重复）。'

const SQL_PAGING_IF = '{{if hasKey . "limit"}} LIMIT :limit OFFSET :offset {{end}}'
const SQL_PAGING_AUTO = 'SELECT * FROM (你的 SQL) AS _ds_page LIMIT :limit OFFSET :offset'

const HINT_SQLPAGING =
  '分页参数（默认 limit/offset，可改名）由引擎注入：auto 模式自动包 LIMIT/OFFSET，SQL 里别写 LIMIT；' +
  'sql 模式下 SQL 里写的占位符名必须和下面「参数名」一致。' +
  '总数统计走单独一条 count 查询（不是 SQL_CALC_FOUND_ROWS，PG/ClickHouse 不支持那套），' +
  'count 会自动裁掉 limit/offset，所以数的是全量而不是当页。'

const HINT_PAGER =
  '游标分页：从响应 cursor_field 取下一页游标，空值结束；偏移/页码分页：返回条数不足一页即结束。' +
  'limit_param 同时决定每页条数。'


const blank = () => ({
  name: '',
  description: '',
  source: '',
  kind: 'sql',
  sql: '',
  strict_params: false,
  method: 'GET',
  path: '',
  records_path: '',
  query_tpl: '',
  pager: {
    mode: 'none',
    cursor_field: '',
    cursor_param: '',
    offset_param: '',
    page_param: '',
    limit_param: '',
    max_pages: 100,
  },
  // SQL 分页与总数统计
  paging: {
    mode: 'none',
    unit: 'row',
    limit_param: 'limit',
    offset_param: 'offset',
    page_param: '',
    default_limit: 20,
    max_limit: 500,
    count: 'none',
    count_sql: '',
  },
  columns: [{ name: '', kind: 'any', path: '' }] as { name: string; kind: string; path: string }[],
  params: [
    { name: '', kind: 'string', required: false, def: '', enum: '', min: null as number | null, max: null as number | null },
  ],
  sort: [{ k: '', v: '' }] as { k: string; v: string }[],
  max_rows: 10000,
  timeout: '10s',
  overrun: 'truncate',
  nestText: '',
  metaPathsText: '',
  rawResponse: false,
})

const form = reactive(blank())

const rules: FormRules = {
  name: [
    { required: true, message: '请填写数据集名称', trigger: 'blur' },
    { pattern: /^[A-Za-z0-9_.-]{1,64}$/, message: '只允许字母、数字、下划线、点、短横线', trigger: 'blur' },
  ],
  source: [{ required: true, message: '请选择数据源', trigger: 'change' }],
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    Object.assign(form, blank())
    tab.value = 'basic'
    runResult.value = null
    extraParamsText.value = ''
    for (const k of Object.keys(testParams)) delete testParams[k]
    const d = props.dataset
    if (d) {
      form.name = d.name
      form.description = d.description || ''
      form.source = d.source
      form.kind = (d.kind || (d.sql ? 'sql' : 'http')).toLowerCase()
      form.sql = d.sql || ''
      form.strict_params = !!d.strict_params
      form.method = d.method || 'GET'
      form.path = d.path || ''
      form.records_path = d.records_path || ''
      form.query_tpl = d.query_tpl || ''
      if (d.pager) {
        Object.assign(form.pager, {
          mode: d.pager.mode || 'none',
          cursor_field: d.pager.cursor_field || '',
          cursor_param: d.pager.cursor_param || '',
          offset_param: d.pager.offset_param || '',
          page_param: d.pager.page_param || '',
          limit_param: d.pager.limit_param || '',
          max_pages: d.pager.max_pages || 100,
        })
      }
      form.columns = (d.columns || []).map((c) => ({ name: c.name, kind: c.kind || 'any', path: c.path || '' }))
      form.params = (d.params || []).map((p) => ({
        name: p.name,
        kind: p.kind || 'any',
        required: !!p.required,
        def: p.default === undefined || p.default === null ? '' : String(p.default),
        enum: (p.enum || []).join(','),
        min: p.min ?? null,
        max: p.max ?? null,
      }))
      form.sort = Object.entries(d.sort_whitelist || {}).map(([k, v]) => ({ k, v }))
      form.max_rows = d.max_rows || 10000
      form.timeout = d.timeout || '10s'
      form.overrun = d.overrun || 'truncate'
      form.nestText = d.nest ? JSON.stringify(d.nest, null, 2) : ''
      form.rawResponse = !!d.raw_response
      const rf = d.response_fields || d.meta_paths
      form.metaPathsText = rf && Object.keys(rf).length ? JSON.stringify(rf, null, 2) : ''
      form.paging = {
        mode: d.paging?.mode || 'none',
        unit: d.paging?.unit || 'row',
        limit_param: d.paging?.limit_param || 'limit',
        offset_param: d.paging?.offset_param || 'offset',
        page_param: d.paging?.page_param || '',
        default_limit: d.paging?.default_limit || 20,
        max_limit: d.paging?.max_limit || 500,
        count: d.paging?.count || 'none',
        count_sql: d.paging?.count_sql || '',
      }
    } else if (props.sources.length) {
      form.source = props.sources[0].name
    }
    for (const p of form.params) {
      if (p.name.trim()) testParams[p.name.trim()] = p.def || ''
    }
    if (!form.columns.length) form.columns = [{ name: '', kind: 'any', path: '' }]
    if (!form.params.length) form.params = [{ name: '', kind: 'string', required: false, def: '', enum: '', min: null, max: null }]
    if (!form.sort.length) form.sort = [{ k: '', v: '' }]
  },
)

function addColumn() {
  form.columns.push({ name: '', kind: 'any', path: '' })
}
function addParam() {
  form.params.push({ name: '', kind: 'string', required: false, def: '', enum: '', min: null, max: null })
}
function addSort() {
  form.sort.push({ k: '', v: '' })
}

/** 默认值按类型转换：int64/float64 → number，bool → true/false，其余原样。 */
function convDefault(kind: string, raw: string): any {
  const s = raw.trim()
  if (s === '') return undefined
  if (kind === 'int64' || kind === 'float64') {
    const n = Number(s)
    if (!Number.isNaN(n)) return n
  }
  if (kind === 'bool') {
    if (s === 'true') return true
    if (s === 'false') return false
  }
  if (kind === 'json') {
    try {
      return JSON.parse(s)
    } catch {
      return s
    }
  }
  return s
}

function buildPayload(allowNoName = false): DataSetSpec | null {
  const name = form.name.trim() || (allowNoName ? 'preview' : '')
  if (!name) return null
  if (!form.source) {
    ElMessage.warning('请选择数据源')
    return null
  }
  const columns = form.columns.filter((c) => c.name.trim()).map((c) => ({
    name: c.name.trim(),
    kind: c.kind || 'any',
    path: c.path.trim() || undefined,
  }))
  if (!columns.length && !(form.kind === 'http' && form.rawResponse)) {
    ElMessage.warning('至少声明一列（列定义标签页）')
    tab.value = 'columns'
    return null
  }
  if (form.kind === 'sql' && !form.sql.trim()) {
    ElMessage.warning('SQL 不能为空')
    return null
  }
  if (form.kind === 'http' && !form.path.trim()) {
    ElMessage.warning('HTTP 路径不能为空')
    return null
  }

  const params = form.params
    .filter((p) => p.name.trim())
    .map((p) => ({
      name: p.name.trim(),
      kind: p.kind || 'any',
      required: !!p.required,
      default: convDefault(p.kind, p.def),
      enum: p.enum
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      min: p.min ?? undefined,
      max: p.max ?? undefined,
    }))

  const payload: DataSetSpec = {
    name,
    description: form.description.trim() || undefined,
    source: form.source,
    kind: form.kind,
    columns,
    params: params.length ? params : undefined,
    max_rows: Number(form.max_rows) || undefined,
    timeout: form.timeout.trim() || undefined,
    overrun: form.overrun,
  }
  const parsed = parseNest()
  if (!parsed.ok) return null
  if (parsed.nest) payload.nest = parsed.nest

  if (form.kind === 'sql') {
    payload.sql = form.sql
    payload.strict_params = form.strict_params
    const whitelist: Record<string, string> = {}
    for (const s of form.sort) {
      if (s.k.trim() && s.v.trim()) whitelist[s.k.trim()] = s.v.trim()
    }
    payload.sort_whitelist = Object.keys(whitelist).length ? whitelist : undefined
    if (form.paging.mode !== 'none' || form.paging.count !== 'none') {
      payload.paging = {
        mode: form.paging.mode,
        unit: form.paging.unit,
        limit_param: form.paging.limit_param.trim() || undefined,
        offset_param: form.paging.offset_param.trim() || undefined,
        page_param: form.paging.page_param.trim() || undefined,
        default_limit: Number(form.paging.default_limit) || undefined,
        max_limit: Number(form.paging.max_limit) || undefined,
        count: form.paging.count,
        count_sql: form.paging.count === 'sql' ? form.paging.count_sql.trim() || undefined : undefined,
      }
    }
  } else {
    payload.method = form.method
    payload.path = form.path.trim()
    payload.records_path = form.records_path.trim() || undefined
    payload.raw_response = form.rawResponse || undefined
    payload.query_tpl = form.query_tpl.trim() || undefined
    if (form.metaPathsText.trim()) {
      try {
        const mp = JSON.parse(form.metaPathsText)
        if (!mp || typeof mp !== 'object' || Array.isArray(mp)) {
          ElMessage.error('响应字段必须是 {"字段": "JSON 路径"} 形式的对象')
          return null
        }
        payload.response_fields = mp
      } catch {
        ElMessage.error('响应字段不是合法 JSON')
        return null
      }
    }
    if (form.pager.mode !== 'none') {
      payload.pager = {
        mode: form.pager.mode,
        cursor_field: form.pager.mode === 'cursor' ? form.pager.cursor_field.trim() : undefined,
        cursor_param: form.pager.mode === 'cursor' ? form.pager.cursor_param.trim() : undefined,
        offset_param: form.pager.mode === 'offset' ? form.pager.offset_param.trim() : undefined,
        page_param: form.pager.mode === 'page' ? form.pager.page_param.trim() : undefined,
        limit_param: form.pager.mode !== 'cursor' || form.pager.limit_param ? form.pager.limit_param.trim() : undefined,
        max_pages: Number(form.pager.max_pages) || undefined,
      }
    }
  }
  return payload
}

/** 解析嵌套声明。空文本 = 不折叠。 */
function parseNest(): { nest?: NestSpec | null; ok: boolean } {
  const t = form.nestText.trim()
  if (!t) return { nest: null, ok: true }
  try {
    const j = JSON.parse(t)
    if (!j || typeof j !== 'object' || !Array.isArray(j.fields)) {
      ElMessage.error('嵌套声明顶层必须是 {"key": [...], "fields": [...]}')
      return { ok: false }
    }
    return { nest: j as NestSpec, ok: true }
  } catch {
    ElMessage.error('嵌套声明不是合法 JSON')
    return { ok: false }
  }
}

/** 试跑：用当前表单内容（尚未保存）打一次真实查询。 */
async function runTest() {
  const payload = buildPayload(true)
  if (!payload) return
  const params: Record<string, any> = {}
  for (const p of form.params) {
    const key = p.name.trim()
    if (!key) continue
    const raw = (testParams[key] ?? '').toString().trim()
    if (raw === '') continue
    params[key] = convDefault(p.kind, raw)
  }
  if (extraParamsText.value.trim()) {
    try {
      Object.assign(params, JSON.parse(extraParamsText.value))
    } catch {
      ElMessage.error('额外参数不是合法 JSON')
      return
    }
  }
  running.value = true
  runResult.value = null
  try {
    const { data } = await api.testDataSet(payload, params, runLimit.value)
    runResult.value = data
    if (data.ok) ElMessage.success(
      `试跑成功：${data.count} 行` +
        (data.total !== undefined && data.total !== null ? ` / 共 ${data.total} 条` : ''),
    )
    else ElMessage.error('试跑失败：' + (data.error || ''))
  } catch (e: any) {
    runResult.value = { ok: false, error: errMsg(e) }
  } finally {
    running.value = false
  }
}

async function save() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  const payload = buildPayload()
  if (!payload) return
  saving.value = true
  try {
    await api.putDataSet(payload)
    ElMessage.success(isEdit.value ? '已更新（热生效）' : '已创建（热生效）')
    emit('saved')
    emit('update:modelValue', false)
  } catch (e: any) {
    ElMessage.error('保存失败：' + errMsg(e))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? `编辑数据集 · ${form.name}` : '新建数据集'"
    width="900px"
    top="5vh"
    class="ds-dialog"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-tabs v-model="tab" class="dialog-tabs">
      <el-tab-pane label="基本" name="basic">
        <el-form ref="formRef" :model="form" :rules="rules" label-width="120px" @submit.prevent>
          <el-form-item label="名称" prop="name">
            <el-input v-model="form.name" :disabled="isEdit" placeholder="如 crm.orders" style="max-width: 280px" />
          </el-form-item>
          <el-form-item label="描述">
            <el-input v-model="form.description" placeholder="这个数据集查什么、给谁用（选填）" maxlength="200" show-word-limit />
          </el-form-item>
          <el-form-item label="数据源" prop="source">
            <el-select v-model="form.source" :disabled="isEdit" placeholder="选择数据源" style="width: 280px">
              <el-option v-for="s in sources" :key="s.name" :label="`${s.name}（${s.type}）`" :value="s.name" />
            </el-select>
            <span v-if="!sources.length" class="muted" style="margin-left: 10px; font-size: 12px">
              还没有数据源，请先去「数据源」页面添加
            </span>
          </el-form-item>
          <el-form-item label="取数方式">
            <el-radio-group v-model="form.kind" :disabled="isEdit">
              <el-radio-button value="sql">SQL</el-radio-button>
              <el-radio-button value="http">HTTP / JSON</el-radio-button>
            </el-radio-group>
          </el-form-item>

          <template v-if="form.kind === 'sql'">
            <el-form-item label="SQL 模板">
              <el-input v-model="form.sql" type="textarea" :rows="12" class="sql-input" />
            </el-form-item>
            <div class="hint" style="margin-left: 120px" v-text="HINT_SQL"></div>
            <el-form-item label="排序白名单">
              <div style="width: 100%">
                <div v-for="(s, i) in form.sort" :key="i" class="kv-row">
                  <el-input v-model="s.k" placeholder="参数值，如 newest" style="width: 220px" />
                  <el-input v-model="s.v" placeholder="SQL 片段，如 created_at DESC" style="width: 320px" />
                  <el-button text type="danger" @click="form.sort.splice(i, 1)">删除</el-button>
                </div>
                <el-button text type="primary" @click="addSort"><el-icon><Plus /></el-icon>&nbsp;添加排序键</el-button>
              </div>
            </el-form-item>
            <el-form-item label="严格参数">
              <el-switch v-model="form.strict_params" />
              <span class="muted" style="margin-left: 10px; font-size: 12px">
                开启后传入未声明的参数会报错（默认忽略）
              </span>
            </el-form-item>
          </template>

          <template v-else>
            <el-form-item label="方法与路径">
              <el-select v-model="form.method" style="width: 110px">
                <el-option v-for="m in ['GET', 'POST']" :key="m" :label="m" :value="m" />
              </el-select>
              <el-input v-model="form.path" placeholder="/v2/products" style="margin-left: 10px" />
            </el-form-item>
            <el-form-item label="透传响应">
              <el-switch v-model="form.rawResponse" />
              <span class="muted" style="margin-left: 10px; font-size: 12px">
                开启后不解析记录：直接把上游 JSON 响应体作为查询结果的 <code>data</code> 返回（不需要列定义 / 记录路径）
              </span>
            </el-form-item>
            <el-form-item v-if="!form.rawResponse" label="记录路径">
              <el-input v-model="form.records_path" placeholder="如 data.items（留空表示响应根即数组）" />
            </el-form-item>
            <el-form-item label="Query 模板">
              <el-input v-model="form.query_tpl" placeholder="如 status={status}&cursor={cursor}" class="sql-input" />
            </el-form-item>
            <el-form-item v-if="!form.rawResponse" label="响应字段">
              <el-input
                v-model="form.metaPathsText"
                type="textarea"
                :rows="4"
                class="sql-input"
                placeholder='如 {"total":"data.meta.count","page":"data.meta.page","page_size":"data.meta.pageSize","total_pages":"data.meta.totalPage"}'
              />
              <div class="hint" style="margin-top: 4px">
                记录数组之外（响应根）的字段：{"输出字段名": "从响应根起算的 JSON 路径"}。
                <code>total / page / page_size / total_pages</code> 会转成整数、<code>has_more</code> 转布尔，其余（对象/数组/标量）原样并入查询响应的 <code>data</code>
              </div>
            </el-form-item>
            <div class="hint" style="margin-left: 120px" v-text="HINT_HTTP"></div>
          </template>

          <el-form-item label="最大行数">
            <el-input-number v-model="form.max_rows" :min="1" :max="1000000" :step="100" />
            <el-select v-model="form.overrun" style="width: 140px; margin-left: 10px">
              <el-option label="超出截断" value="truncate" />
              <el-option label="超出报错" value="error" />
            </el-select>
          </el-form-item>
          <el-form-item label="查询超时">
            <el-input v-model="form.timeout" placeholder="如 10s" style="max-width: 160px" />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="列定义" name="columns">
        <div class="hint">
          列声明是必须的：结果会按这里的类型转换。<code>decimal</code> 保留字符串精度，<code>time</code> 解析成时间。
          HTTP 数据源可以把 JSON 里的嵌套字段映射成扁平列。
        </div>
        <el-table :data="form.columns" size="small">
          <el-table-column label="列名">
            <template #default="{ row }"><el-input v-model="row.name" placeholder="id" /></template>
          </el-table-column>
          <el-table-column label="类型" width="210">
            <template #default="{ row }">
              <el-select v-model="row.kind">
                <el-option v-for="k in KINDS" :key="k" :label="KIND_LABELS[k]" :value="k" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="JSON 路径（仅 HTTP）" width="260">
            <template #default="{ row }"><el-input v-model="row.path" placeholder="默认同列名" /></template>
          </el-table-column>
          <el-table-column width="70" align="right">
            <template #default="{ $index }">
              <el-button text type="danger" @click="form.columns.splice($index, 1)">删</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button text type="primary" style="margin-top: 8px" @click="addColumn">
          <el-icon><Plus /></el-icon>&nbsp;添加列
        </el-button>
      </el-tab-pane>

      <el-tab-pane label="参数" name="params">
        <div class="hint">
          参数不声明也能用（SQL 里的 <code>:name</code> 会自动发现）。这里声明是为了校验、默认值和文档。
          默认值会按类型转换；枚举用英文逗号分隔。
        </div>
        <el-table :data="form.params" size="small">
          <el-table-column label="参数名" width="150">
            <template #default="{ row }"><el-input v-model="row.name" placeholder="status" /></template>
          </el-table-column>
          <el-table-column label="类型" width="150">
            <template #default="{ row }">
              <el-select v-model="row.kind">
                <el-option v-for="k in KINDS" :key="k" :label="k" :value="k" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="必填" width="70" align="center">
            <template #default="{ row }"><el-switch v-model="row.required" /></template>
          </el-table-column>
          <el-table-column label="默认值" width="120">
            <template #default="{ row }"><el-input v-model="row.def" placeholder="—" /></template>
          </el-table-column>
          <el-table-column label="枚举（逗号分隔）">
            <template #default="{ row }"><el-input v-model="row.enum" placeholder="paid,pending" /></template>
          </el-table-column>
          <el-table-column label="最小/最大" width="180">
            <template #default="{ row }">
              <div style="display: flex; gap: 6px">
                <el-input-number v-model="row.min" :controls="false" placeholder="min" style="width: 80px" />
                <el-input-number v-model="row.max" :controls="false" placeholder="max" style="width: 80px" />
              </div>
            </template>
          </el-table-column>
          <el-table-column width="70" align="right">
            <template #default="{ $index }">
              <el-button text type="danger" @click="form.params.splice($index, 1)">删</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button text type="primary" style="margin-top: 8px" @click="addParam">
          <el-icon><Plus /></el-icon>&nbsp;添加参数
        </el-button>
      </el-tab-pane>

      <el-tab-pane label="嵌套输出" name="nest">
        <div class="hint" v-text="HINT_NEST"></div>
        <el-form label-width="110px">
          <el-form-item label="nest 声明">
            <el-input
              v-model="form.nestText"
              type="textarea"
              :rows="16"
              class="sql-input"
              placeholder='留空 = 返回扁平行；填 {"key":["order_id"],"fields":[...]} = 折叠成嵌套结构'
            />
          </el-form-item>
          <el-form-item label="">
            <el-button text type="primary" @click="form.nestText = NEST_EXAMPLE">
              <el-icon><DocumentAdd /></el-icon>&nbsp;插入示例
            </el-button>
            <el-button text @click="form.nestText = ''">清空（返回扁平）</el-button>
            <span class="muted" style="margin-left: 10px; font-size: 12px">
              填完用「试跑」页验证：能直接看到折叠后的 JSON
            </span>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="form.kind === 'sql'" label="分页" name="paging">
        <div class="hint" v-text="HINT_SQLPAGING"></div>
        <el-form label-width="140px">
          <el-form-item label="分页方式">
            <el-radio-group v-model="form.paging.mode">
              <el-radio-button value="none">不分页</el-radio-button>
              <el-radio-button value="auto">自动包装</el-radio-button>
              <el-radio-button value="sql">自己写 LIMIT</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="form.nestText.trim()" label="分页单位">
            <el-radio-group v-model="form.paging.unit">
              <el-radio-button value="group">按父对象（group）</el-radio-button>
              <el-radio-button value="row">按结果行（row）</el-radio-button>
            </el-radio-group>
            <span class="muted" style="margin-left: 10px; font-size: 12px">
              声明了 nest 折叠时<b>必须</b>用 group，否则一页可能只有半个父对象
            </span>
          </el-form-item>
          <el-form-item v-if="form.paging.mode === 'auto'" label="提示">
            <span class="muted" style="font-size: 12px">
              引擎会包成 <code v-text="SQL_PAGING_AUTO"></code>，所以 SQL 里不要再写 LIMIT
            </span>
          </el-form-item>
          <el-form-item v-if="form.paging.mode === 'sql'" label="提示">
            <span class="muted" style="font-size: 12px">
              SQL 里自己写 <code v-text="SQL_PAGING_IF"></code>；参数不传时会自动填默认值
            </span>
          </el-form-item>
          <el-form-item label="参数名（limit / offset）">
            <el-input v-model="form.paging.limit_param" style="width: 140px" placeholder="limit" />
            <el-input v-model="form.paging.offset_param" style="width: 140px; margin-left: 10px" placeholder="offset" />
            <span class="muted" style="margin-left: 10px; font-size: 12px">前端翻页时传的同名参数</span>
          </el-form-item>
          <el-form-item label="页码参数（可选）">
            <el-input v-model="form.paging.page_param" style="width: 140px" placeholder="page" />
            <span class="muted" style="margin-left: 10px; font-size: 12px">
              填了就可以用「第几页」入参代替 offset（从 1 开始，自动按页大小换算）；同时传了 offset 时以 offset 为准
            </span>
          </el-form-item>
          <el-form-item label="默认 / 最大页大小">
            <el-input-number v-model="form.paging.default_limit" :min="1" :max="100000" :controls="false" style="width: 120px" />
            <el-input-number v-model="form.paging.max_limit" :min="1" :max="100000" :controls="false" style="width: 120px; margin-left: 10px" />
            <span class="muted" style="margin-left: 10px; font-size: 12px">
              不传 limit 用默认值；传超过最大值会被 clamp（防止一次拉全表）
            </span>
          </el-form-item>
          <el-form-item label="总数统计">
            <el-select v-model="form.paging.count" style="width: 240px">
              <el-option label="不统计（total 为 null）" value="none" />
              <el-option label="自动 count(*)（包装你的 SQL）" value="auto" />
              <el-option label="自定义 count SQL" value="sql" />
            </el-select>
            <span class="muted" style="margin-left: 10px; font-size: 12px">单独一条查询，不影响数据查询</span>
          </el-form-item>
          <el-form-item v-if="form.paging.count === 'sql'" label="count SQL">
            <el-input
              v-model="form.paging.count_sql"
              type="textarea"
              :rows="4"
              class="sql-input"
              placeholder="SELECT count(DISTINCT user_id) FROM orders WHERE 1=1 {{if .status}} AND status = :status {{end}}"
            />
            <div class="hint" style="margin-top: 4px">
              复杂聚合/去重时用；参数与主查询共用，但不会拿到 limit / offset
            </div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="试跑" name="run">
        <div class="hint">
          试跑用<b>当前表单内容</b>（未保存）打一次真实查询，最多返回几十行，不会写进后端配置。
          改完 SQL / 列定义先在这里验证，确认没问题再保存。
        </div>
        <el-form label-width="130px">
          <el-form-item label="参数取值">
            <div v-if="!form.params.filter((p) => p.name.trim()).length" class="muted">
              该数据集没有声明参数，可直接试跑（未声明的参数用下面的 JSON 补）
            </div>
            <div v-else style="width: 100%">
              <div v-for="p in form.params.filter((x) => x.name.trim())" :key="p.name" class="kv-row">
                <span style="width: 190px">
                  {{ p.name }}
                  <span class="muted" style="font-size: 12px">（{{ p.kind }}）</span>
                </span>
                <el-input
                  v-model="testParams[p.name.trim()]"
                  :placeholder="p.def ? `默认 ${p.def}` : '留空=不传'"
                  style="width: 280px"
                />
              </div>
            </div>
          </el-form-item>
          <el-form-item label="额外参数 JSON">
            <el-input
              v-model="extraParamsText"
              type="textarea"
              :rows="2"
              class="sql-input"
              placeholder='{"status":"paid","from":"2026-01-01"}'
            />
          </el-form-item>
          <el-form-item label="返回行数">
            <el-radio-group v-model="runLimit">
              <el-radio-button :value="5">5 行</el-radio-button>
              <el-radio-button :value="10">10 行</el-radio-button>
              <el-radio-button :value="20">20 行</el-radio-button>
            </el-radio-group>
            <el-button type="primary" :loading="running" style="margin-left: 16px" @click="runTest">
              <el-icon><VideoPlay /></el-icon>&nbsp;运行测试
            </el-button>
          </el-form-item>
        </el-form>

        <el-alert
          v-if="runResult"
          :type="runResult.ok ? 'success' : 'error'"
          :title="
            runResult.ok
              ? `试跑成功：${runResult.count} 行` +
                (runResult.total !== undefined && runResult.total !== null ? ` / 共 ${runResult.total} 条` : '')
              : '试跑失败'
          "
          :description="runResult.error || ''"
          show-icon
          :closable="false"
        />
        <template v-if="runResult && runResult.rows && runResult.rows.length">
          <el-table :data="runRows" size="small" max-height="320" style="margin-top: 10px" border>
            <el-table-column
              v-for="c in runResult.columns"
              :key="c"
              :prop="c"
              :label="c"
              min-width="120"
              show-overflow-tooltip
            />
          </el-table>
          <div v-if="runResult.truncated" class="hint">已截断：只显示前 {{ runLimit }} 行</div>
        </template>
      </el-tab-pane>

      <el-tab-pane v-if="form.kind === 'http'" label="分页" name="pager">
        <div class="hint" v-text="HINT_PAGER"></div>
        <el-form label-width="130px">
          <el-form-item label="分页方式">
            <el-radio-group v-model="form.pager.mode">
              <el-radio-button value="none">不分页</el-radio-button>
              <el-radio-button value="cursor">游标</el-radio-button>
              <el-radio-button value="offset">偏移</el-radio-button>
              <el-radio-button value="page">页码</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <template v-if="form.pager.mode === 'cursor'">
            <el-form-item label="响应游标字段">
              <el-input v-model="form.pager.cursor_field" placeholder="如 data.next" style="max-width: 260px" />
            </el-form-item>
            <el-form-item label="请求游标参数">
              <el-input v-model="form.pager.cursor_param" placeholder="如 cursor" style="max-width: 260px" />
            </el-form-item>
          </template>
          <el-form-item v-if="form.pager.mode === 'offset'" label="偏移参数">
            <el-input v-model="form.pager.offset_param" placeholder="如 offset" style="max-width: 260px" />
          </el-form-item>
          <el-form-item v-if="form.pager.mode === 'page'" label="页码参数">
            <el-input v-model="form.pager.page_param" placeholder="如 page" style="max-width: 260px" />
          </el-form-item>
          <el-form-item v-if="form.pager.mode !== 'none'" label="每页条数参数">
            <el-input v-model="form.pager.limit_param" placeholder="如 limit" style="max-width: 260px" />
          </el-form-item>
          <el-form-item v-if="form.pager.mode !== 'none'" label="最多翻页数">
            <el-input-number v-model="form.pager.max_pages" :min="1" :max="1000" />
          </el-form-item>
        </el-form>
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button @click="tab = 'run'">
        <el-icon><VideoPlay /></el-icon>&nbsp;试跑
      </el-button>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>
