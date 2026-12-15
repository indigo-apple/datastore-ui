<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api, errMsg } from '../api/client'
import type { DataSetSpec, QueryResp } from '../types'

const route = useRoute()
const datasets = ref<DataSetSpec[]>([])
const selected = ref<string>('')
const paramsText = ref('{\n}')
const limit = ref(200)
const running = ref(false)
const error = ref('')
const res = ref<QueryResp | null>(null)
const resultRef = ref<HTMLElement | null>(null)

const current = computed(() => datasets.value.find((d) => d.name === selected.value))

// 查询响应不再返回 columns，表格列从结果行里推导
const resultColumns = computed(() => {
  const keys = new Set<string>()
  for (const r of res.value?.rows || []) for (const k of Object.keys(r || {})) keys.add(k)
  return [...keys]
})

async function load() {
  try {
    datasets.value = (await api.datasets()).data.datasets || []
    const fromQuery = String(route.query.ds || '')
    if (fromQuery && datasets.value.some((d) => d.name === fromQuery)) {
      selected.value = fromQuery
    } else if (datasets.value.length) {
      selected.value = datasets.value[0].name
    }
    onSelect()
  } catch (e: any) {
    ElMessage.error('读取数据集失败：' + errMsg(e))
  }
}

onMounted(load)

function onSelect() {
  res.value = null
  error.value = ''
  const d = current.value
  const o: Record<string, any> = {}
  for (const p of d?.params || []) {
    if (p.default !== undefined && p.default !== null) o[p.name] = p.default
  }
  paramsText.value = JSON.stringify(o, null, 2)
}

async function run() {
  if (!selected.value) return
  error.value = ''
  res.value = null
  let params: Record<string, any> = {}
  try {
    params = paramsText.value.trim() ? JSON.parse(paramsText.value) : {}
    if (typeof params !== 'object' || Array.isArray(params)) throw new Error('参数必须是一个 JSON 对象')
  } catch (e: any) {
    error.value = '参数 JSON 解析失败：' + e.message
    return
  }
  running.value = true
  try {
    res.value = (await api.query(selected.value, params, Number(limit.value) || 200)).data
    await nextTick()
    resultRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch (e: any) {
    error.value = errMsg(e)
  } finally {
    running.value = false
  }
}

function fmt(v: any): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function onKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    run()
  }
}
</script>

<template>
  <div class="page-head">
    <div>
      <h2>查询测试</h2>
      <div class="sub">用真实参数跑一次数据集；Ctrl / ⌘ + Enter 执行</div>
    </div>
  </div>

  <div class="card">
    <el-form label-width="90px" @submit.prevent>
      <el-form-item label="数据集">
        <el-select v-model="selected" placeholder="选择数据集" style="width: 320px" @change="onSelect">
          <el-option v-for="d in datasets" :key="d.name" :label="d.name" :value="d.name" />
        </el-select>
        <el-tag v-if="current" size="small" effect="plain" style="margin-left: 10px">
          {{ current.kind }} · {{ current.source }}
        </el-tag>
        <span v-if="!datasets.length" class="muted" style="margin-left: 10px; font-size: 12px">
          还没有数据集
        </span>
      </el-form-item>
      <el-form-item v-if="current" label="可用参数">
        <span class="mono muted" style="font-size: 12px; word-break: break-all">
          {{ (current.discovered_params || []).join(', ') || '（无）' }}
        </span>
      </el-form-item>
      <el-form-item label="参数 JSON">
        <el-input
          v-model="paramsText"
          type="textarea"
          :rows="8"
          class="sql-input"
          placeholder='{"status": "paid", "limit": 100}'
          @keydown="onKeydown"
        />
      </el-form-item>
      <el-form-item label="返回上限">
        <el-input-number v-model="limit" :min="1" :max="5000" :step="50" />
        <el-button type="primary" :loading="running" style="margin-left: 16px" @click="run">
          <el-icon><Promotion /></el-icon>&nbsp;执行
        </el-button>
        <el-button @click="paramsText = '{}'">清空参数</el-button>
      </el-form-item>
    </el-form>
  </div>

  <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" style="margin-top: 16px" />

  <div v-if="res" ref="resultRef" class="card" style="margin-top: 16px">
    <div class="page-head" style="margin-bottom: 12px">
      <h2 style="font-size: 15px">结果</h2>
      <div>
        <el-tag v-if="res.rows" size="small" type="success" effect="plain">{{ res.rows.length }} 行</el-tag>
        <el-tag v-if="!res.rows" size="small" type="info" effect="plain">透传响应</el-tag>
        <el-tag v-if="res.total !== null && res.total !== undefined" size="small" effect="plain" style="margin-left: 8px">
          共 {{ res.total }} 条
        </el-tag>
        <el-tag v-if="res.page" size="small" effect="plain" style="margin-left: 8px">
          第 {{ res.page }} 页 · 每页 {{ res.page_size }}
        </el-tag>
        <el-tag v-if="res.has_more" size="small" type="primary" effect="plain" style="margin-left: 8px">还有下一页</el-tag>
        <el-tag v-if="res.truncated" size="small" type="warning" effect="plain" style="margin-left: 8px">
          已截断
        </el-tag>
      </div>
    </div>
    <pre v-if="!res.rows" class="sql-input mono" style="font-size: 12px; max-height: 480px; overflow: auto; margin: 0">{{ JSON.stringify(res, null, 2) }}</pre>
    <el-table v-else :data="res.rows" size="small" border max-height="480">
      <el-table-column
        v-for="c in resultColumns"
        :key="c"
        :label="c"
        min-width="150"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span class="mono" style="font-size: 12px">{{ fmt(row[c]) }}</span>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="res.rows && !res.rows.length" class="empty-tip">查询成功，但没有数据（0 行）。</div>
  </div>
</template>
