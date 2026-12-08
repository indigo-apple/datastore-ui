<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errMsg } from '../api/client'
import { bump } from '../store'
import type { SourceSpec } from '../types'
import SourceDialog from '../components/SourceDialog.vue'

const loading = ref(false)
const rows = ref<SourceSpec[]>([])
const dialog = ref(false)
const editing = ref<SourceSpec | null>(null)

async function load() {
  loading.value = true
  try {
    rows.value = (await api.sources()).data.sources || []
  } catch (e: any) {
    ElMessage.error('读取数据源失败：' + errMsg(e))
  } finally {
    loading.value = false
  }
}

onMounted(load)

function create() {
  editing.value = null
  dialog.value = true
}

function edit(row: SourceSpec) {
  editing.value = JSON.parse(JSON.stringify(row))
  dialog.value = true
}

async function remove(row: SourceSpec) {
  try {
    await ElMessageBox.confirm(
      `删除数据源「${row.name}」？仍被数据集引用时后端会拒绝。`,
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
</script>

<template>
  <div class="page-head">
    <div>
      <h2>数据源</h2>
      <div class="sub">MySQL / PostgreSQL / ClickHouse 连接参数与 HTTP 服务地址；保存即热更新，无需重启服务</div>
    </div>
    <div>
      <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
      <el-button type="primary" @click="create"><el-icon><Plus /></el-icon>&nbsp;新建数据源</el-button>
    </div>
  </div>

  <div class="card">
    <el-table v-loading="loading" :data="rows" size="default">
      <el-table-column prop="name" label="名称" width="180">
        <template #default="{ row }">
          <span class="mono">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="类型" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="tagType(row.type)">{{ row.type }}</el-tag>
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
      <el-table-column label="操作" width="160" align="right">
        <template #default="{ row }">
          <el-button text type="primary" size="small" @click="edit(row)">编辑</el-button>
          <el-button text type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!loading && !rows.length" class="empty-tip">还没有数据源，点右上角「新建数据源」。</div>
  </div>

  <SourceDialog v-model="dialog" :source="editing" @saved="saved" />
</template>
