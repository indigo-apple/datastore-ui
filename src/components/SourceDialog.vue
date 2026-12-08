<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { api, errMsg } from '../api/client'
import type { SourceSpec } from '../types'

const props = defineProps<{ modelValue: boolean; source: SourceSpec | null }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'saved'): void }>()

const formRef = ref<FormInstance>()
const saving = ref(false)
const masked = ref(false)

const blank = () => ({
  name: '',
  type: 'mysql',
  dsn: '',
  pool: 10,
  conn_max_life: '',
  check_conn: false,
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
const rules: FormRules = {
  name: [
    { required: true, message: '请填写名称', trigger: 'blur' },
    { pattern: /^[A-Za-z0-9_.-]{1,64}$/, message: '只允许字母、数字、下划线、点、短横线', trigger: 'blur' },
  ],
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    Object.assign(form, blank())
    masked.value = false
    const s = props.source
    if (!s) return
    form.name = s.name
    form.type = s.type || 'mysql'
    form.dsn = s.dsn || ''
    if (form.dsn.includes('***')) {
      form.dsn = ''
      masked.value = true
    }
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
  },
)

function addHeader() {
  form.headers.push({ k: '', v: '' })
}

function buildPayload(): SourceSpec | null {
  const name = form.name.trim()
  if (!name) {
    ElMessage.warning('请填写名称')
    return null
  }
  if (form.type === 'mysql') {
    if (!form.dsn.trim()) {
      ElMessage.warning('请填写 MySQL DSN（含密码）')
      return null
    }
    return {
      name,
      type: 'mysql',
      dsn: form.dsn.trim(),
      pool: Number(form.pool) || 0,
      conn_max_life: form.conn_max_life.trim() || undefined,
      check_conn: form.check_conn,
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

async function save() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  const payload = buildPayload()
  if (!payload) return
  saving.value = true
  try {
    await api.putSource(payload)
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
    :title="isEdit ? `编辑数据源 · ${form.name}` : '新建数据源'"
    width="680px"
    top="6vh"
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

      <el-form-item label="类型">
        <el-radio-group v-model="form.type" :disabled="isEdit">
          <el-radio-button value="mysql">MySQL</el-radio-button>
          <el-radio-button value="http">HTTP / JSON</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <template v-if="form.type === 'mysql'">
        <el-form-item label="DSN">
          <el-input
            v-model="form.dsn"
            type="textarea"
            :rows="2"
            class="sql-input"
            placeholder="user:pass@tcp(10.0.0.5:3306)/erp?charset=utf8mb4"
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
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>
