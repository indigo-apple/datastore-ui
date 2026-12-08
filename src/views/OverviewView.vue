<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api, errMsg } from '../api/client'
import { conn, bump } from '../store'
import type { ConfigResp, SourceSpec } from '../types'

const router = useRouter()
const loading = ref(false)
const error = ref('')
const cfg = ref<ConfigResp | null>(null)

const sources = computed<SourceSpec[]>(() => cfg.value?.spec?.sources || [])
const datasets = computed<any[]>(() => (cfg.value?.snapshot?.datasets as any[]) || [])

const addrOf = (name: string) => {
  const s = (cfg.value?.snapshot?.sources || []).find((x) => x.name === name)
  return s?.addr || '-'
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    cfg.value = (await api.config()).data
    conn.rev = cfg.value.rev
    conn.online = true
  } catch (e: any) {
    error.value = errMsg(e)
    conn.online = false
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function go(path: string) {
  bump()
  router.push(path)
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
      <h2>概览</h2>
      <div class="sub">当前 datastore 服务里生效的配置（只读视图，修改请到数据源 / 数据集页面）</div>
    </div>
    <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
  </div>

  <el-alert
    v-if="error"
    :title="'读取配置失败：' + error"
    type="error"
    show-icon
    :closable="false"
    style="margin-bottom: 16px"
  />
  <el-skeleton v-if="loading && !cfg" :rows="4" animated />

  <template v-else-if="cfg">
    <div class="stat">
      <div class="card">
        <div class="label">配置版本 rev</div>
        <div class="value">{{ cfg.rev }}</div>
      </div>
      <div class="card">
        <div class="label">数据源</div>
        <div class="value">{{ sources.length }}</div>
      </div>
      <div class="card">
        <div class="label">数据集</div>
        <div class="value">{{ datasets.length }}</div>
      </div>
      <div class="card">
        <div class="label">服务地址</div>
        <div class="value mono">{{ conn.baseURL }}</div>
      </div>
    </div>

    <div class="card">
      <div class="page-head" style="margin-bottom: 12px">
        <h2 style="font-size: 15px">数据源</h2>
        <el-button text type="primary" @click="go('/sources')">管理数据源</el-button>
      </div>
      <el-table v-if="sources.length" :data="sources" size="small">
        <el-table-column prop="name" label="名称" width="180" />
        <el-table-column prop="type" label="类型" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="tagType(row.type)">{{ row.type }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="连接地址（脱敏）">
          <template #default="{ row }">
            <span class="mono">{{ addrOf(row.name) }}</span>
            <el-tag v-if="row.secrets_masked" size="small" type="info" effect="plain" style="margin-left: 8px">
              密钥已脱敏
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <div v-else class="empty-tip">
        还没有数据源。
        <el-button text type="primary" @click="go('/sources')">去添加</el-button>
      </div>
    </div>

    <div class="card">
      <div class="page-head" style="margin-bottom: 12px">
        <h2 style="font-size: 15px">数据集</h2>
        <el-button text type="primary" @click="go('/datasets')">管理数据集</el-button>
      </div>
      <el-table v-if="datasets.length" :data="datasets" size="small">
        <el-table-column prop="name" label="名称" width="180" />
        <el-table-column prop="source" label="数据源" width="140" />
        <el-table-column prop="kind" label="类型" width="90">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ row.kind }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="列" width="220">
          <template #default="{ row }">
            <span class="muted">{{ (row.columns || []).join(', ') || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="参数">
          <template #default="{ row }">
            <span class="mono">{{ (row.params || []).join(', ') || '（无）' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="110" align="right">
          <template #default="{ row }">
            <el-button text type="primary" size="small" @click="router.push({ path: '/playground', query: { ds: row.name } })">
              查询
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <div v-else class="empty-tip">
        还没有数据集。
        <el-button text type="primary" @click="go('/datasets')">去添加</el-button>
      </div>
    </div>
  </template>
</template>
