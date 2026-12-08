import { reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api, errMsg, loadConn, saveConn } from './api/client'

const init = loadConn()

export const conn = reactive({
  baseURL: init.baseURL,
  token: init.token,
  rev: 0,
  online: false,
  checking: false,
})

/** 配置变更后自增，各页面用它做 key 重新挂载并拉取最新数据。 */
export const refreshKey = ref(0)
export function bump() {
  refreshKey.value++
  // 顺便同步一次 rev，让顶栏版本号不用手点"检测连接"
  api
    .health()
    .then((r) => {
      conn.rev = r.data.rev ?? conn.rev
      conn.online = true
    })
    .catch(() => {
      /* 交给各页面的错误提示 */
    })
}

export async function ping(silent = false): Promise<boolean> {
  conn.checking = true
  try {
    const r = await api.health()
    conn.rev = r.data.rev ?? 0
    conn.online = true
    if (!silent) ElMessage.success(`连接正常，rev=${conn.rev}`)
    return true
  } catch (e) {
    conn.online = false
    if (!silent) ElMessage.error('连接失败：' + errMsg(e))
    return false
  } finally {
    conn.checking = false
  }
}

export function applyConnection(baseURL: string, token: string) {
  saveConn(baseURL, token)
  const c = loadConn()
  conn.baseURL = c.baseURL
  conn.token = c.token
  bump()
}
