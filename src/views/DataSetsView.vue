<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errMsg } from '../api/client'
import { bump } from '../store'
import type { DataSetSpec, SourceSpec } from '../types'
import DataSetDialog from '../components/DataSetDialog.vue'

const loading = ref(false)
const rows = ref<DataSetSpec[]>([])
const sources = ref<SourceSpec[]>([])
const dialog = ref(false)
const editing = ref<DataSetSpec | null>(null)

async function load() {
  loading.value = true
  try {
    const [ds, src] = await Promise.all([api.datasets(), api.sources()])
    rows.value = ds.data.datasets || []
    sources.value = src.data.sources || []
  } catch (e: any) {
    ElMessage.error('读取数据集失败：' + errMsg(e))
  } finally {
    loading.value = false
  }
}

onMounted(load)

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
  editing.value = copy
  dialog.value = true
}

async function remove(row: DataSetSpec) {
  try {
    await ElMessageBox.confirm(`删除数据集「${row.name}」？`, '确认删除', {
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
</script>

<template>
  <div class="page-head">
    <div>
      <h2>数据集</h2>
      <div class="sub">SQL 模板或 HTTP 接口 + 列定义 + 参数约束；保存即热更新</div>
    </div>
    <div>
      <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
      <el-button type="primary" @click="create"><el-icon><Plus /></el-icon>&nbsp;新建数据集</el-button>
    </div>
  </div>

  <div class="card">
    <el-table v-loading="loading" :data="rows" size="default">
      <el-table-column prop="name" label="名称" width="190">
        <template #default="{ row }"><span class="mono">{{ row.name }}</span></template>
      </el-table-column>
      <el-table-column prop="source" label="数据源" width="130" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">
          <el-tag size="small" effect="plain">{{ row.kind }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="列" width="200">
        <template #default="{ row }">
          <span class="muted">{{ (row.columns || []).map((c: any) => c.name).join(', ') || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="参数">
        <template #default="{ row }">
          <span class="mono">{{ (row.discovered_params || []).join(', ') || '（无）' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="MaxRows" width="100" align="right">
        <template #default="{ row }">{{ row.max_rows || '-' }}</template>
      </el-table-column>
      <el-table-column label="操作" width="230" align="right">
        <template #default="{ row }">
          <el-button text type="primary" size="small" @click="edit(row)">编辑</el-button>
          <el-button text size="small" @click="duplicate(row)">复制</el-button>
          <el-button text type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!loading && !rows.length" class="empty-tip">还没有数据集，点右上角「新建数据集」。</div>
  </div>

  <DataSetDialog v-model="dialog" :dataset="editing" :sources="sources" @saved="saved" />
</template>
