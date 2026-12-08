<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, copyText, errMsg } from '../api/client'
import { bump, conn } from '../store'
import type { ConfigResp } from '../types'

const cfg = ref<ConfigResp | null>(null)
const withSecrets = ref(false)
const loading = ref(false)
const importText = ref('')
const mode = ref<'merge' | 'replace'>('merge')
const applying = ref(false)

const preview = computed(() => (cfg.value ? JSON.stringify(cfg.value.spec, null, 2) : ''))

async function load() {
  loading.value = true
  try {
    cfg.value = (withSecrets.value ? await api.configWithSecrets() : await api.config()).data
    conn.rev = cfg.value.rev
    conn.online = true
  } catch (e: any) {
    ElMessage.error('读取配置失败：' + errMsg(e))
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(withSecrets, load)

async function copyPreview() {
  const ok = await copyText(preview.value)
  ok ? ElMessage.success('已复制到剪贴板') : ElMessage.warning('复制失败，请手动选择文本')
}

function download(secrets: boolean) {
  const data = cfg.value?.spec
  if (!data) return
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')
  a.href = URL.createObjectURL(blob)
  a.download = `datastore-spec-${secrets ? 'secrets' : 'masked'}-${stamp}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

function useCurrent() {
  importText.value = preview.value
}

function onFile(file: any) {
  const raw: File = file.raw
  const reader = new FileReader()
  reader.onload = () => {
    importText.value = String(reader.result || '')
    ElMessage.success(`已读入 ${raw.name}`)
  }
  reader.readAsText(raw)
}

async function apply() {
  if (!importText.value.trim()) {
    ElMessage.warning('请先粘贴或选择一份配置 JSON')
    return
  }
  let spec: any
  try {
    spec = JSON.parse(importText.value)
  } catch (e: any) {
    ElMessage.error('JSON 解析失败：' + e.message)
    return
  }
  applying.value = true
  try {
    const r = await api.putConfig(spec, mode.value)
    ElMessage.success(`已应用（${mode.value}），rev=${r.data.rev}`)
    bump()
    await load()
  } catch (e: any) {
    ElMessage.error('应用失败：' + errMsg(e))
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <div class="page-head">
    <div>
      <h2>配置导入导出</h2>
      <div class="sub">把当前配置存成 JSON，或整份灌入新配置（replace 会删除未列出的项）</div>
    </div>
    <el-button :loading="loading" @click="load"><el-icon><Refresh /></el-icon>&nbsp;刷新</el-button>
  </div>

  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start">
    <div class="card" style="margin: 0">
      <div class="page-head" style="margin-bottom: 12px">
        <h2 style="font-size: 15px">当前配置 <span class="muted" style="font-size: 12px">rev {{ cfg?.rev }}</span></h2>
        <div style="display: flex; align-items: center; gap: 10px">
          <el-switch v-model="withSecrets" active-text="含密钥" />
          <el-button text @click="copyPreview">复制</el-button>
        </div>
      </div>
      <el-alert
        v-if="withSecrets"
        title="含明文密钥，请勿截图或分享"
        type="warning"
        show-icon
        :closable="false"
        style="margin-bottom: 10px"
      />
      <el-input :model-value="preview" type="textarea" :rows="22" class="sql-input" readonly />
      <div style="margin-top: 10px; display: flex; gap: 10px">
        <el-button @click="download(withSecrets)">
          <el-icon><Download /></el-icon>&nbsp;下载 {{ withSecrets ? '（含密钥）' : '（脱敏）' }}
        </el-button>
        <el-button @click="useCurrent">填入右侧</el-button>
      </div>
    </div>

    <div class="card" style="margin: 0">
      <div class="page-head" style="margin-bottom: 12px">
        <h2 style="font-size: 15px">导入配置</h2>
        <el-upload :auto-upload="false" :show-file-list="false" accept=".json,application/json" :on-change="onFile">
          <el-button text type="primary"><el-icon><Upload /></el-icon>&nbsp;选择文件</el-button>
        </el-upload>
      </div>
      <el-radio-group v-model="mode" style="margin-bottom: 10px">
        <el-radio-button value="merge">merge（只增改）</el-radio-button>
        <el-radio-button value="replace">replace（整份替换）</el-radio-button>
      </el-radio-group>
      <el-input
        v-model="importText"
        type="textarea"
        :rows="18"
        class="sql-input"
        placeholder="粘贴 datastore.Spec 的 JSON，例如 { &quot;sources&quot;: [...], &quot;datasets&quot;: [...] }"
      />
      <div style="margin-top: 10px">
        <el-button type="primary" :loading="applying" @click="apply">
          <el-icon><Check /></el-icon>&nbsp;应用配置
        </el-button>
        <el-button @click="importText = ''">清空</el-button>
      </div>
      <div class="hint" style="margin-top: 12px">
        整份校验失败时后端会整体回滚，旧配置继续生效（返回的 rev 不变）。
        replace 模式下未在 JSON 中出现的数据源 / 数据集会被删除。
      </div>
    </div>
  </div>
</template>
