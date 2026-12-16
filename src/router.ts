import { createRouter, createWebHashHistory } from 'vue-router'

import OverviewView from './views/OverviewView.vue'
import SourcesView from './views/SourcesView.vue'
import DataSetsView from './views/DataSetsView.vue'
import PlaygroundView from './views/PlaygroundView.vue'
import ConfigView from './views/ConfigView.vue'
import ApiDocsView from './views/ApiDocsView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'overview', component: OverviewView, meta: { title: '概览' } },
    { path: '/sources', name: 'sources', component: SourcesView, meta: { title: '数据源' } },
    { path: '/datasets', name: 'datasets', component: DataSetsView, meta: { title: '数据集' } },
    { path: '/playground', name: 'playground', component: PlaygroundView, meta: { title: '查询测试' } },
    { path: '/api-docs', name: 'api-docs', component: ApiDocsView, meta: { title: 'API 文档' } },
    { path: '/config', name: 'config', component: ConfigView, meta: { title: '配置导入导出' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.afterEach((to) => {
  document.title = `${to.meta.title || ''} · datastore 配置台`
})

export default router
