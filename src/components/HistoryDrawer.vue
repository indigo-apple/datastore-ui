<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errMsg, type HistoryKind } from '../api/client'
import type { VersionDetail, VersionMeta } from '../types'

const props = defineProps<{
  modelValue: boolean
  kind: HistoryKind
  name: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'restored'): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const loading = ref(false)
const rows = ref<VersionMeta[]>([])
const detail = ref<VersionDetail | null>(null)
const detailLoading = ref(false)

const title = computed(() =>
  `${props.kind === 'sources' ? '数据源' : '数据集'}「${props.name}」的历史版本`,
)

// 当前生效版本 = applied=true 的那一行（后端保证最多一条）
const currentVersion = computed(() => rows.value.find((r) => r.applied)?.version)

const detailText = computed(() =>
  detail.value ? JSON.stringify(detail.value.spec, null, 2) : '',
)

function fmt(t: string): string {
  if (!t) return '-'
  const d = new Date(t)
  if (isNaN(d.getTime())) return t
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

async function load() {
  if (!props.name) return
  loading.value = true
  try {
    const resp = await api.versions(props.kind, props.name)
    rows.value = resp.data.versions || []
    // 默认展示当前生效版本；没有生效版本时展示最新一版
    const pick = rows.value.find((r) => r.applied) || rows.value[0]
    if (pick) await show(pick)
    else detail.value = null
  } catch (e: any) {
    ElMessage.error('读取历史版本失败：' + errMsg(e))
    rows.value = []
    detail.value = null
  } finally {
    loading.value = false
  }
}

async function show(row: VersionMeta) {
  detailLoading.value = true
  try {
    detail.value = (await api.version(props.kind, props.name, row.version)).data
  } catch (e: any) {
    ElMessage.error('读取版本内容失败：' + errMsg(e))
  } finally {
    detailLoading.value = false
  }
}

/** 回滚：只把目标版本标记为当前生效，旧版本自动变历史，不新增记录。 */
async function restore(row: VersionMeta) {
  if (row.applied) return
  try {
    await ElMessageBox.confirm(
      `把「${props.name}」切回 v${row.version}？当前版本会保留在历史里（不新增记录）。`,
      '确认回滚',
      { type: 'warning', confirmButtonText: '回滚', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.restore(props.kind, props.name, row.version)
    ElMessage.success(`已切回 v${row.version}（当前生效）`)
    await load()
    emit('restored')
  } catch (e: any) {
    ElMessage.error('回滚失败：' + errMsg(e))
  }
}

async function removeVersion(row: VersionMeta) {
  if (row.applied) return
  try {
    await ElMessageBox.confirm(
      `删除「${props.name}」的历史版本 v${row.version}？删掉后无法再回滚到这一版。`,
      '确认删除版本',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.delVersion(props.kind, props.name, row.version)
    ElMessage.success(`已删除 v${row.version}`)
    await load()
    emit('restored')
  } catch (e: any) {
    ElMessage.error('删除失败：' + errMsg(e))
  }
}

watch(
  () => [props.modelValue, props.name] as const,
  ([open]) => {
    if (open) load()
  },
  { immediate: true },
)
</script>

<template>
  <el-drawer v-model="visible" :title="title" size="64%">
    <div class="hist-wrap">
      <div class="hist-left">
        <el-table v-loading="loading" :data="rows" size="small" height="100%" @row-click="show">
          <el-table-column label="版本" width="72">
            <template #default="{ row }">
              <span class="mono">v{{ row.version }}</span>
            </template>
          </el-table-column>
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ fmt(row.created_at) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="86">
            <template #default="{ row }">
              <el-tag v-if="row.applied" size="small" type="success">当前生效</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">历史</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="130" align="right">
            <template #default="{ row }">
              <el-button
                text
                type="primary"
                size="small"
                :disabled="row.applied"
                @click.stop="restore(row)"
              >
                回滚
              </el-button>
              <el-button
                text
                type="danger"
                size="small"
                :disabled="row.applied"
                @click.stop="removeVersion(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="!loading && !rows.length" class="empty-tip">还没有历史版本。</div>
      </div>
      <div class="hist-right">
        <div class="hist-right-head">
          <span class="muted">
            v{{ detail?.version ?? '-' }} 的配置
            <template v-if="detail?.applied">（当前生效）</template>
          </span>
        </div>
        <pre v-loading="detailLoading" class="hist-json mono">{{ detailText || '（选择左侧版本查看内容）' }}</pre>
      </div>
    </div>
  </el-drawer>
</template>

<style scoped>
.hist-wrap {
  display: flex;
  gap: 16px;
  height: calc(100vh - 140px);
}
.hist-left {
  flex: 0 0 48%;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.hist-right {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.hist-right-head {
  padding: 0 0 8px;
  font-size: 12px;
}
.hist-json {
  flex: 1;
  margin: 0;
  padding: 12px;
  overflow: auto;
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
