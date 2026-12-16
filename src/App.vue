<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { conn, ping, refreshKey, bump } from './store'
import ConnDialog from './components/ConnDialog.vue'

const route = useRoute()
const active = computed(() => route.path)
const dialog = ref(false)

onMounted(() => {
  ping(true)
})

function onSaved() {
  ping(false)
}
</script>

<template>
  <el-container class="app">
    <el-aside width="196px" class="aside">
      <div class="brand">
        datastore<span>.ui</span>
        <small>数据源配置台</small>
      </div>
      <el-menu
        class="menu"
        :default-active="active"
        router
        background-color="#1e3a5f"
        text-color="#c9d6e5"
        active-text-color="#ffffff"
      >
        <el-menu-item index="/"><el-icon><Odometer /></el-icon><span>概览</span></el-menu-item>
        <el-menu-item index="/sources"><el-icon><Coin /></el-icon><span>数据源</span></el-menu-item>
        <el-menu-item index="/datasets"><el-icon><Files /></el-icon><span>数据集</span></el-menu-item>
        <el-menu-item index="/playground"><el-icon><Promotion /></el-icon><span>查询测试</span></el-menu-item>
        <el-menu-item index="/api-docs"><el-icon><Document /></el-icon><span>API 文档</span></el-menu-item>
        <el-menu-item index="/config"><el-icon><Setting /></el-icon><span>配置导入导出</span></el-menu-item>
      </el-menu>
      <div class="aside-foot">Go SDK · HTTP API</div>
    </el-aside>

    <el-container>
      <el-header class="topbar" height="56px">
        <div class="conn">
          <span class="dot" :class="conn.online ? 'on' : 'off'" />
          <span class="url">{{ conn.baseURL }}</span>
          <el-tag size="small" type="info" effect="plain">rev {{ conn.rev }}</el-tag>
          <el-tag v-if="conn.token" size="small" type="success" effect="plain">token</el-tag>
        </div>
        <div>
          <el-button text :loading="conn.checking" @click="ping(false)">
            <el-icon><Link /></el-icon>&nbsp;检测连接
          </el-button>
          <el-button text @click="bump()">
            <el-icon><Refresh /></el-icon>&nbsp;刷新
          </el-button>
          <el-button type="primary" plain @click="dialog = true">
            <el-icon><Setting /></el-icon>&nbsp;连接设置
          </el-button>
        </div>
      </el-header>

      <el-main class="main">
        <router-view :key="route.fullPath + '#' + refreshKey" />
      </el-main>
    </el-container>
  </el-container>

  <ConnDialog v-model="dialog" @saved="onSaved" />
</template>

<style scoped>
.aside-foot {
  color: #6c86a3;
  font-size: 11px;
  padding: 12px 18px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
</style>
