<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { api, errMsg } from '../api/client'
import {
  SQL_DEFAULT_PORT,
  SQL_DSN_PLACEHOLDER,
  SQL_TYPES,
  SQL_TYPE_LABELS,
  type SourceSpec,
  type TestSourceResp,
} from '../types'

const props = defineProps<{ modelValue: boolean; source: SourceSpec | null }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'saved'): void }>()

const formRef = ref<FormInstance>()
const saving = ref(false)
const masked = ref(false)
const testing = ref(false)
const useDsn = ref(false)
const testResult = ref<TestSourceResp | null>(null)

const blank = () => ({
  name: '',
  description: '',
  type: 'mysql',
  // SQL 结构化参数（mysql / postgres / clickhouse 通用）
  host: '127.0.0.1',
  port: 3306,
  user: '',
  password: '',
  database: '',
  paramsText: 'charset=utf8mb4',
  ssl_mode: 'prefer',
  protocol: 'native',
  dsn: '',
  pool: 10,
  conn_max_life: '',
  check_conn: false,
  // http
  base_url: '',
  bearer: '',
  pass_through_query: false,
  qps: 0,
  max_retries: 2,
  retry_base: '',
  client_timeout: '',
  headers: [] as { k: string; v: string }[],
})

const form = reactive(blank())

const isEdit = computed(() => !!props.source)
/** 三种 SQL 数据源共用同一套表单，只是默认端口 / 参数提示不同。 */
const isSQL = computed(() => (SQL_TYPES as readonly string[]).includes(form.type))

const paramsPlaceholder = computed(() => {
  if (form.type === 'mysql') return 'charset=utf8mb4\ntimeout=5s'
  if (form.type === 'postgres') return 'connect_timeout=5\napplication_name=datastore'
  return 'dial_timeout=5s\ncompress=lz4'
})

/** ClickHouse 换协议时端口跟着切（native 9000 / http 8123）。 */
function onProtocolChange(p: string) {
  if (isEdit.value) return
  form.port = p === 'http' ? 8123 : 9000
}

/** 切换类型时带上该类型的默认端口与参数提示（编辑已存在的配置不动）。 */
function onTypeChange(t: string) {
  if (isEdit.value) return
  form.port = SQL_DEFAULT_PORT[t] || 3306
  form.paramsText = t === 'mysql' ? 'charset=utf8mb4' : ''
  form.ssl_mode = 'prefer'
  form.protocol = 'native'
}
const rules: FormRules = {
  name: [
    { required: true, message: '请填写名称', trigger: 'blur' },
    { pattern: /^[A-Za-z0-9_.-]{1,64}$/, message: '只允许字母、数字、下划线、点、短横线', trigger: 'blur' },
  ],
  host: [{ required: true, message: '请填写主机', trigger: 'blur' }],
  database: [{ required: true, message: '请填写数据库名', trigger: 'blur' }],
}

/** 兼容老配置：从 DSN 里反解出 host/port/user/password/database。 */
function parseDsn(dsn: string) {
  const out = { host: '', port: 3306, user: '', password: '', database: '', paramsText: '' }
  const m = dsn.match(/^(?:([^:@/]*)(?::([^@/]*))?@)?(?:tcp\(([^)]*)\))?\/([^?]*)(?:\?(.*))?$/)
  if (!m) return out
  out.user = m[1] || ''
  out.password = m[2] || ''
  const addr = m[3] || ''
  const i = addr.lastIndexOf(':')
  if (i > 0) {
    out.host = addr.slice(0, i).replace(/^\[|\]$/g, '')
    out.port = Number(addr.slice(i + 1)) || 3306
  } else if (addr) {
    out.host = addr
  }
  out.database = decodeURIComponent(m[4] || '')
  out.paramsText = (m[5] || '')
    .split('&')
    .filter((p) => p && !/^(parseTime|loc)=/.test(p))
    .join('\n')
  return out
}

function paramsToText(p?: Record<string, string>) {
  return Object.entries(p || {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
}

function textToParams(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const s = line.trim()
    if (!s || s.startsWith('#')) continue
    const i = s.indexOf('=')
    if (i > 0) out[s.slice(0, i).trim()] = s.slice(i + 1).trim()
  }
  return Object.keys(out).length ? out : undefined
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    Object.assign(form, blank())
    masked.value = false
    testResult.value = null
    useDsn.value = false
    const s = props.source
    if (!s) return
    form.name = s.name
    form.description = s.description || ''
    form.type = s.type || 'mysql'
    form.pool = s.pool || 10
    form.conn_max_life = s.conn_max_life || ''
    form.check_conn = !!s.check_conn
    form.base_url = s.base_url || ''
    form.bearer = s.bearer || ''
    if (form.bearer === '***') {
      form.bearer = ''
      masked.value = true
    }
    form.pass_through_query = !!s.pass_through_query
    form.qps = s.qps || 0
    form.max_retries = s.max_retries ?? 2
    form.retry_base = s.retry_base || ''
    form.client_timeout = s.client_timeout || ''
    form.headers = Object.entries(s.headers || {}).map(([k, v]) => ({ k, v: v === '***' ? '' : v }))

    if ((SQL_TYPES as readonly string[]).includes(form.type)) {
      form.ssl_mode = s.ssl_mode || 'prefer'
      form.protocol = s.protocol || 'native'
      if (s.host) {
        // 新配置：直接用结构化字段
        form.host = s.host
        form.port = s.port || SQL_DEFAULT_PORT[form.type] || 3306
        form.user = s.user || ''
        form.database = s.database || ''
        form.paramsText = paramsToText(s.params)
        form.password = s.password || ''
        if (form.password === '***') {
          form.password = ''
          masked.value = true
        }
      } else if (form.type === 'mysql' && s.dsn && !s.dsn.includes('***')) {
        // 老配置只有 MySQL DSN：解析成表单
        Object.assign(form, parseDsn(s.dsn))
      } else if (s.dsn) {
        masked.value = true
        useDsn.value = true
        form.dsn = ''
      }
    }
  },
)

function addHeader() {
  form.headers.push({ k: '', v: '' })
}

/** 组装 payload。needName=false 时用于「测试连接」（名字可以空）。 */
function buildPayload(needName = true): SourceSpec | null {
  const name = form.name.trim() || (needName ? '' : 'test')
  if (needName && !name) {
    ElMessage.warning('请填写名称')
    return null
  }
  if (isSQL.value) {
    const typ = form.type
    const label = SQL_TYPE_LABELS[typ] || typ
    const common = {
      pool: Number(form.pool) || 0,
      conn_max_life: form.conn_max_life.trim() || undefined,
      check_conn: form.check_conn,
    }
    if (useDsn.value) {
      if (!form.dsn.trim()) {
        ElMessage.warning(`请填写 ${label} DSN`)
        return null
      }
      return { name, type: typ, dsn: form.dsn.trim(), ...common }
    }
    if (!form.host.trim() || !form.database.trim()) {
      ElMessage.warning('请填写主机与数据库名')
      return null
    }
    return {
      name,
      type: typ,
      host: form.host.trim(),
      port: Number(form.port) || SQL_DEFAULT_PORT[typ] || 3306,
      user: form.user.trim(),
      password: form.password,
      database: form.database.trim(),
      params: textToParams(form.paramsText),
      ssl_mode: typ === 'postgres' ? form.ssl_mode : undefined,
      protocol: typ === 'clickhouse' ? form.protocol : undefined,
      ...common,
    }
  }
  if (!/^https?:\/\/.+/.test(form.base_url.trim())) {
    ElMessage.warning('Base URL 需以 http:// 或 https:// 开头')
    return null
  }
  const headers: Record<string, string> = {}
  for (const h of form.headers) {
    if (h.k.trim()) headers[h.k.trim()] = h.v
  }
  return {
    name,
    type: 'http',
    base_url: form.base_url.trim(),
    bearer: form.bearer.trim() || undefined,
    headers: Object.keys(headers).length ? headers : undefined,
    pass_through_query: form.pass_through_query,
    qps: Number(form.qps) || 0,
    max_retries: Number(form.max_retries),
    retry_base: form.retry_base.trim() || undefined,
    client_timeout: form.client_timeout.trim() || undefined,
  }
}

async function runTest() {
  const payload = buildPayload(false)
  if (!payload) return
  testing.value = true
  testResult.value = null
  try {
    const { data } = await api.testSource(payload)
    testResult.value = data
    if (data.ok) ElMessage.success('连接成功')
  } catch (e: any) {
    testResult.value = { ok: false, error: errMsg(e) }
  } finally {
    testing.value = false
  }
}

async function save() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  const payload = buildPayload()
  if (!payload) return
  payload.description = form.description.trim() || undefined
  saving.value = true
  try {
    await api.putSource(payload)
    ElMessage.success(isEdit.value ? '已更新（热生效·已持久化）' : '已创建（热生效·已持久化）')
    emit('saved')
    emit('update:modelValue', false)
  } catch (e: any) {
    ElMessage.error('保存失败：' + errMsg(e))
  } finally {
    saving.value = false
  }
}

const testSummary = computed(() => {
  const r = testResult.value
  if (!r) return ''
  if (!r.ok) return r.error || '连接失败'
  const bits = [r.addr || r.name || '']
  if (r.server_version) bits.push((SQL_TYPE_LABELS[r.type || ''] || r.type || '') + ' ' + r.server_version)
  if (r.http_status) bits.push('HTTP ' + r.http_status)
  if (r.detail) bits.push(r.detail)
  if (r.elapsed_ms !== undefined) bits.push(r.elapsed_ms + ' ms')
  return bits.filter(Boolean).join(' · ')
})
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? `编辑数据源 · ${form.name}` : '新建数据源'"
    width="720px"
    top="6vh"
    class="ds-dialog"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-alert
      v-if="masked"
      title="该数据源来自导出配置，密码 / token 已被替换成 ***。请重新填写完整凭据后再保存。"
      type="warning"
      show-icon
      :closable="false"
      style="margin-bottom: 14px"
    />

    <el-form ref="formRef" :model="form" :rules="rules" label-width="120px" @submit.prevent>
      <el-form-item label="名称" prop="name">
        <el-input v-model="form.name" :disabled="isEdit" placeholder="如 crm / shop-api" style="max-width: 260px" />
        <span class="muted" style="margin-left: 10px; font-size: 12px">数据集通过这个名字引用</span>
      </el-form-item>

      <el-form-item label="描述">
        <el-input v-model="form.description" placeholder="这个数据源是干什么用的（选填）" maxlength="200" show-word-limit />
      </el-form-item>

      <el-form-item label="类型">
        <el-radio-group v-model="form.type" :disabled="isEdit" @change="onTypeChange">
          <el-radio-button value="mysql">MySQL</el-radio-button>
          <el-radio-button value="postgres">PostgreSQL</el-radio-button>
          <el-radio-button value="clickhouse">ClickHouse</el-radio-button>
          <el-radio-button value="http">HTTP / JSON</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <template v-if="isSQL">
        <el-form-item v-if="!useDsn" label="主机 / 端口" prop="host">
          <el-input v-model="form.host" placeholder="127.0.0.1" style="width: 300px" />
          <el-input-number v-model="form.port" :min="1" :max="65535" :controls="false" style="width: 120px; margin-left: 10px" />
        </el-form-item>
        <el-form-item v-if="!useDsn" label="用户名 / 密码">
          <el-input v-model="form.user" placeholder="mes" style="width: 180px" />
          <el-input
            v-model="form.password"
            type="password"
            show-password
            placeholder="密码"
            style="width: 180px; margin-left: 10px"
          />
        </el-form-item>
        <el-form-item v-if="!useDsn" label="数据库" prop="database">
          <el-input v-model="form.database" placeholder="mes_platform" style="max-width: 300px" />
          <span class="muted" style="margin-left: 10px; font-size: 12px">连接串由后端拼装，特殊字符无需转义</span>
        </el-form-item>
        <el-form-item v-if="!useDsn && form.type === 'postgres'" label="SSL 模式">
          <el-select v-model="form.ssl_mode" style="width: 200px">
            <el-option label="prefer（默认，先试 TLS）" value="prefer" />
            <el-option label="disable（内网明文）" value="disable" />
            <el-option label="require（强制 TLS）" value="require" />
            <el-option label="verify-ca" value="verify-ca" />
            <el-option label="verify-full" value="verify-full" />
          </el-select>
          <span class="muted" style="margin-left: 10px; font-size: 12px">云端 PG 一般要 require</span>
        </el-form-item>
        <el-form-item v-if="!useDsn && form.type === 'clickhouse'" label="传输协议">
          <el-select v-model="form.protocol" style="width: 200px" @change="onProtocolChange">
            <el-option label="native（默认，9000，快）" value="native" />
            <el-option label="http（8123，便于过网关）" value="http" />
          </el-select>
          <span class="muted" style="margin-left: 10px; font-size: 12px">端口会跟着切（9000 / 8123）</span>
        </el-form-item>
        <el-form-item v-if="!useDsn" label="附加参数">
          <el-input
            v-model="form.paramsText"
            type="textarea"
            :rows="2"
            class="sql-input"
            :placeholder="paramsPlaceholder"
          />
          <div class="hint" style="margin-top: 4px">
            {{ form.type === 'mysql'
              ? '每行 key=value；常见：charset / timeout / readTimeout / tls'
              : form.type === 'postgres'
                ? '每行 key=value；常见：connect_timeout / application_name / search_path'
                : '每行 key=value；常见：dial_timeout / read_timeout / compress / secure' }}
          </div>
        </el-form-item>
        <el-form-item label="完整 DSN">
          <el-switch v-model="useDsn" active-text="直接用 DSN（高级）" />
        </el-form-item>
        <el-form-item v-if="useDsn" label="DSN">
          <el-input
            v-model="form.dsn"
            type="textarea"
            :rows="2"
            class="sql-input"
            :placeholder="SQL_DSN_PLACEHOLDER[form.type] || ''"
          />
        </el-form-item>
        <el-form-item label="连接池上限">
          <el-input-number v-model="form.pool" :min="0" :max="500" />
          <span class="muted" style="margin-left: 10px; font-size: 12px">0 = 驱动默认；空闲连接取一半</span>
        </el-form-item>
        <el-form-item label="连接最长存活">
          <el-input v-model="form.conn_max_life" placeholder="如 30m（留空不限制）" style="max-width: 200px" />
        </el-form-item>
        <el-form-item label="注册时 Ping">
          <el-switch v-model="form.check_conn" />
          <span class="muted" style="margin-left: 10px; font-size: 12px">默认惰性连接，启动更快</span>
        </el-form-item>
      </template>

      <template v-else>
        <el-form-item label="Base URL">
          <el-input v-model="form.base_url" placeholder="https://api.example.com" />
        </el-form-item>
        <el-form-item label="Bearer Token">
          <el-input v-model="form.bearer" type="password" show-password placeholder="留空表示不带 Authorization" />
        </el-form-item>
        <el-form-item label="固定请求头">
          <div style="width: 100%">
            <div v-for="(h, i) in form.headers" :key="i" class="kv-row">
              <el-input v-model="h.k" placeholder="X-Api-Key" style="width: 220px" />
              <el-input v-model="h.v" placeholder="值" style="width: 260px" />
              <el-button text type="danger" @click="form.headers.splice(i, 1)">删除</el-button>
            </div>
            <el-button text type="primary" @click="addHeader"><el-icon><Plus /></el-icon>&nbsp;添加请求头</el-button>
          </div>
        </el-form-item>
        <el-form-item label="QPS 限流">
          <el-input-number v-model="form.qps" :min="0" :max="10000" :step="1" />
          <span class="muted" style="margin-left: 10px; font-size: 12px">0 = 不限流；令牌桶</span>
        </el-form-item>
        <el-form-item label="失败重试">
          <el-input-number v-model="form.max_retries" :min="0" :max="10" />
          <el-input v-model="form.retry_base" placeholder="退避基数，如 300ms" style="width: 180px; margin-left: 10px" />
        </el-form-item>
        <el-form-item label="请求超时">
          <el-input v-model="form.client_timeout" placeholder="如 30s（留空用默认 30s）" style="max-width: 220px" />
        </el-form-item>
        <el-form-item label="参数透传">
          <el-switch v-model="form.pass_through_query" />
          <span class="muted" style="margin-left: 10px; font-size: 12px">
            未在模板中声明的参数也原样拼到 query string
          </span>
        </el-form-item>
      </template>
    </el-form>

    <template #footer>
      <div class="ds-footer">
        <div class="ds-footer-msg">
          <el-alert
            v-if="testResult"
            :type="testResult.ok ? 'success' : 'error'"
            :title="testResult.ok ? '连接成功' : '连接失败'"
            :description="testSummary"
            show-icon
            :closable="false"
          />
        </div>
        <div class="ds-footer-btns">
          <el-button :loading="testing" @click="runTest">
            <el-icon><Connection /></el-icon>&nbsp;测试连接
          </el-button>
          <el-button @click="emit('update:modelValue', false)">取消</el-button>
          <el-button type="primary" :loading="saving" @click="save">保存</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>
