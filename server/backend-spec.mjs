import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

export const backendEntry = 'backend/index.mjs'
const actionName = /^[a-z][a-z0-9-]{0,39}$/

export function parseBackendSpec(manifest) {
  const backend = manifest?.backend
  if (backend == null) return null
  const {actions, model} = backend
  if (!Array.isArray(actions) || actions.length < 1 || actions.length > 12 ||
      actions.some(name => typeof name !== 'string' || !actionName.test(name)) ||
      new Set(actions).size !== actions.length || (model !== undefined && typeof model !== 'boolean')) {
    throw new Error('app.json 的 backend.actions 应声明 1 到 12 个唯一的函数名，backend.model 应为布尔值')
  }
  const metered = backend.metered ?? []
  if (!Array.isArray(metered) || metered.some(name => !model || !actions.includes(name))) {
    throw new Error('backend.metered 只能声明已开启模型的后端函数')
  }
  return {actions, model: model === true, ...(metered.length ? {metered} : {})}
}

export async function readBackendSpec(dir) {
  let text
  try {
    text = await readFile(join(dir, 'app.json'), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  let app
  try {
    app = JSON.parse(text)
  } catch {
    throw new Error('app.json 格式无效，请检查 JSON 语法')
  }
  return parseBackendSpec(app)
}
