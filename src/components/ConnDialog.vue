<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { applyConnection, conn } from '../store'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'saved'): void }>()

const formRef = ref<FormInstance>()
const form = ref({ baseURL: conn.baseURL, token: conn.token })
const rules: FormRules = {
  baseURL: [
    { required: true, message: '请填写 datastore 服务地址', trigger: 'blur' },
    {
      pattern: /^(https?:\/\/[^\s]+|\/[^\s]*)$/,
      message: '填完整地址（http:// 或 https://）或同源路径（/ds）',
      trigger: 'blur',
    },
  ],
}

watch(
  () => props.modelValue,
  (v) => {
    if (v) form.value = { baseURL: conn.baseURL, token: conn.token }
  },
)

function close() {
  emit('update:modelValue', false)
}

async function save() {
  if (!formRef.value) return
  const ok = await formRef.value.validate().catch(() => false)
  if (!ok) return
  let base = form.value.baseURL.trim()
  if (base.startsWith('/')) base = location.origin + base // 相对路径补全成同源绝对地址
  applyConnection(base, form.value.token.trim())
  ElMessage.success('已切换服务地址')
  emit('saved')
  close()
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="连接 datastore 服务"
    width="560px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="hint">
      UI 只是个前端，所有配置都写进下面这个 datastore 服务。
      本机开发填 <code>http://localhost:8099</code>；通过域名 / 反代访问时填 <code>/ds</code>
      （Vite 已把 <code>/ds</code> 反代到本机 8099，同源、不需要 CORS）。
      服务上开了 <code>-token</code> 就在这里填同一个 token。
    </div>
    <el-form ref="formRef" :model="form" :rules="rules" label-width="96px" @submit.prevent>
      <el-form-item label="服务地址" prop="baseURL">
        <el-input v-model="form.baseURL" placeholder="http://localhost:8099" />
      </el-form-item>
      <el-form-item label="Token">
        <el-input v-model="form.token" type="password" show-password placeholder="未开启鉴权则留空" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button type="primary" @click="save">保存并测试</el-button>
    </template>
  </el-dialog>
</template>
