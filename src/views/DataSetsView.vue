<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errMsg, type ListQuery } from '../api/client'
import { bump } from '../store'
import type { DataSetSpec, SourceSpec } from '../types'
import DataSetDialog from '../components/DataSetDialog.vue'
import HistoryDrawer from '../components/HistoryDrawer.vue'

const router = useRouter()
const loading = ref(false)
const rows = ref<DataSetSpec[]>([])
const sources = ref<SourceSpec[]>([])
const dialog = ref(false)
const editing = ref<DataSetSpec | null>(null)

// 检索条件：名称子串 / 修改时间范围 / 版本号
const filters = reactive<{ q: string; source: string; range: [string, string] | null; version: number | undefined }>({
  q: '',
  source: '',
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
  if (filters.source) q.source = filters.source
  return q
}

async function load() {
  loading.value = true
  try {
    const [ds, src] = await Promise.all([api.datasets(query()), api.sources()])
    rows.value = ds.data.datasets || []
    sources.value = src.data.sources || []
  } catch (e: any) {
    ElMessage.error('读取数据集失败：' + errMsg(e))
  } finally {
    loading.value = false
  }
}

onMounted(load)

function resetFilters() {
  filters.q = ''
  filters.source = ''
  filters.range = null
  filters.version = undefined
  versionText.value = ''
  load()
}

function create() {
  editing.value = null
  dialog.value = true
}

function edit(row: DataSetSpec) {
  editing.value = JSON.parse(JSON.stringify(row))
  dialog.value = true
}

function duplicate(row: DataSetSpec) {
  const copy: DataSetSpec = JSON.parse(JSON.stringify(row))
  copy.name = `${row.name}_copy`
  delete copy.version
  delete copy.updated_at
  editing.value = copy
  dialog.value = true
}

function openHistory(row: DataSetSpec) {
  histName.value = row.name
  histOpen.value = true
}

function openDoc(row: DataSetSpec) {
  router.push({ path: '/api-docs', query: { ds: row.name } })
}

async function remove(row: DataSetSpec) {
  try {
    await ElMessageBox.confirm(`删除数据集「${row.name}」？删除记录会保留在历史里。`, '确认删除', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await api.delDataSet(row.name)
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
      <h2>数据集</h2>
      <div class="sub">SQL 模板或 HTTP 接口 + 列定义 + 参数约束；保存即热更新，每次修改自动留一个版本</div>
    </div>
    <div>
      <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
      <el-button type="primary" @click="create"><el-icon><Plus /></el-icon>&nbsp;新建数据集</el-button>
    </div>
  </div>

  <div class="card">
    <div class="filter-bar">
      <el-input v-model="filters.q" placeholder="按名称搜索" clearable style="width: 180px" @keyup.enter="load" />
      <el-select v-model="filters.source" placeholder="按数据源筛选" clearable style="width: 170px" @change="load">
        <el-option v-for="s in sources" :key="s.name" :label="s.name" :value="s.name" />
      </el-select>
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
      <el-table-column label="名称" width="190">
        <template #default="{ row }">
          <el-link type="primary" class="mono" @click="openHistory(row)">{{ row.name }}</el-link>
        </template>
      </el-table-column>
      <el-table-column prop="source" label="数据源" width="120" />
      <el-table-column label="类型" width="80">
        <template #default="{ row }">
          <el-tag size="small" effect="plain">{{ row.kind }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="版本" width="80">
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
      <el-table-column label="列" width="160">
        <template #default="{ row }">
          <span class="muted">{{ (row.columns || []).map((c: any) => c.name).join(', ') || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="参数">
        <template #default="{ row }">
          <span class="mono">{{ (row.discovered_params || []).join(', ') || '（无）' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="230" align="right">
        <template #default="{ row }">
          <el-button text type="primary" size="small" @click="edit(row)">编辑</el-button>
          <el-button text size="small" @click="openHistory(row)">历史</el-button>
          <el-button text size="small" @click="openDoc(row)">文档</el-button>
          <el-button text size="small" @click="duplicate(row)">复制</el-button>
          <el-button text type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!loading && !rows.length" class="empty-tip">没有匹配的数据集。</div>
  </div>

  <DataSetDialog v-model="dialog" :dataset="editing" :sources="sources" @saved="saved" />
  <HistoryDrawer v-model="histOpen" kind="datasets" :name="histName" @restored="load" />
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
