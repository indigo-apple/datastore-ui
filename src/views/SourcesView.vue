<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errMsg, type ListQuery } from '../api/client'
import { bump } from '../store'
import type { SourceSpec } from '../types'
import SourceDialog from '../components/SourceDialog.vue'
import HistoryDrawer from '../components/HistoryDrawer.vue'

const loading = ref(false)
const rows = ref<SourceSpec[]>([])
const dialog = ref(false)
const editing = ref<SourceSpec | null>(null)

// 检索条件：名称子串 / 修改时间范围 / 版本号
const filters = reactive<{ q: string; range: [string, string] | null; version: number | undefined }>({
  q: '',
  range: null,
  version: undefined,
})

// 版本号用文本框：el-input-number 在空值时会显示 1，容易误以为默认只查 v1
const versionText = ref('')

// 历史抽屉
const histOpen = ref(false)
const histName = ref('')

function query(): ListQuery {
  const q: ListQuery = {}
  if (filters.q.trim()) q.q = filters.q.trim()
  if (filters.range && filters.range.length === 2) {
    q.since = filters.range[0]
    q.until = filters.range[1]
  }
  const ver = Number(versionText.value)
  if (ver > 0) q.version = ver
  return q
}

async function load() {
  loading.value = true
  try {
    rows.value = (await api.sources(query())).data.sources || []
  } catch (e: any) {
    ElMessage.error('读取数据源失败：' + errMsg(e))
  } finally {
    loading.value = false
  }
}

onMounted(load)

function resetFilters() {
  filters.q = ''
  filters.range = null
  filters.version = undefined
  versionText.value = ''
  load()
}

function create() {
  editing.value = null
  dialog.value = true
}

function edit(row: SourceSpec) {
  editing.value = JSON.parse(JSON.stringify(row))
  dialog.value = true
}

function openHistory(row: SourceSpec) {
  histName.value = row.name
  histOpen.value = true
}

async function remove(row: SourceSpec) {
  try {
    await ElMessageBox.confirm(
      `删除数据源「${row.name}」？仍被数据集引用时后端会拒绝。删除记录会保留在历史里。`,
      '确认删除',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.delSource(row.name)
    ElMessage.success('已删除')
    bump()
    load()
  } catch (e: any) {
    ElMessage.error('删除失败：' + errMsg(e))
  }
}

function saved() {
  bump()
  load()
}

function summary(row: SourceSpec) {
  return ['mysql', 'postgres', 'clickhouse'].includes(row.type) ? row.dsn || '-' : row.base_url || '-'
}

/** 类型标签配色：三种 SQL 源区分开，HTTP 用 success。 */
function tagType(t: string): 'warning' | 'info' | 'danger' | 'success' {
  if (t === 'mysql') return 'warning'
  if (t === 'postgres') return 'info'
  if (t === 'clickhouse') return 'danger'
  return 'success'
}

function fmt(t?: string): string {
  if (!t) return '-'
  const d = new Date(t)
  if (isNaN(d.getTime())) return t
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
</script>

<template>
  <div class="page-head">
    <div>
      <h2>数据源</h2>
      <div class="sub">MySQL / PostgreSQL / ClickHouse 连接参数与 HTTP 服务地址；保存即热更新，每次修改自动留一个版本</div>
    </div>
    <div>
      <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
      <el-button type="primary" @click="create"><el-icon><Plus /></el-icon>&nbsp;新建数据源</el-button>
    </div>
  </div>

  <div class="card">
    <div class="filter-bar">
      <el-input v-model="filters.q" placeholder="按名称搜索" clearable style="width: 200px" @keyup.enter="load" />
      <el-date-picker
        v-model="filters.range"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="修改起"
        end-placeholder="修改止"
        style="width: 260px"
      />
      <el-input v-model="versionText" placeholder="版本号" clearable style="width: 110px" @keyup.enter="load" />
      <el-button type="primary" plain @click="load">查询</el-button>
      <el-button text @click="resetFilters">重置</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" size="default">
      <el-table-column prop="name" label="名称" width="190">
        <template #default="{ row }">
          <el-link type="primary" class="mono" @click="openHistory(row)">{{ row.name }}</el-link>
        </template>
      </el-table-column>
      <el-table-column label="类型" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="tagType(row.type)">{{ row.type }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="版本" width="90">
        <template #default="{ row }">
          <span class="mono">{{ row.version ? 'v' + row.version : '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="修改时间" width="170">
        <template #default="{ row }"><span class="muted">{{ fmt(row.updated_at) }}</span></template>
      </el-table-column>
      <el-table-column label="描述" min-width="150" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="row.description ? '' : 'muted'">{{ row.description || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="连接信息（脱敏）">
        <template #default="{ row }">
          <span class="mono">{{ summary(row) }}</span>
          <el-tag v-if="row.secrets_masked" size="small" type="info" effect="plain" style="margin-left: 8px">
            密钥已脱敏，编辑时请重填
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="210" align="right">
        <template #default="{ row }">
          <el-button text type="primary" size="small" @click="edit(row)">编辑</el-button>
          <el-button text size="small" @click="openHistory(row)">历史</el-button>
          <el-button text type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!loading && !rows.length" class="empty-tip">没有匹配的数据源。</div>
  </div>

  <SourceDialog v-model="dialog" :source="editing" @saved="saved" />
  <HistoryDrawer v-model="histOpen" kind="sources" :name="histName" @restored="load" />
</template>

<style scoped>
.filter-bar {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
</style>
