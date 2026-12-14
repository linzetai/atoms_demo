import {resolve, join} from 'node:path'
import {createPlatform} from './api.mjs'
import {registerVersionRoutes} from './versions.mjs'
import {registerPublishing} from './publishing.mjs'
import {registerRace} from './race.mjs'

const dev = process.env.ATOMS_DEV === '1'
const fixture = process.env.ATOMS_FIXTURE === '1'
if (fixture && process.env.NODE_ENV === 'production') throw new Error('生产环境禁用测试适配器')
const config = {
  root: resolve(process.env.ATOMS_DATA ?? '.data'),
  platformOrigin: process.env.ATOMS_ORIGIN ?? (dev ? 'http://localhost:5173' : 'http://localhost:3000'),
  artifactOrigin: process.env.ATOMS_ARTIFACT_ORIGIN ?? 'http://127.0.0.1:3001',
  fixture,
  apiKey: process.env.DEEPSEEK_API_KEY?.trim(),
  modelId: process.env.ATOMS_MODEL ?? 'deepseek-v4-pro',
  baseUrl: process.env.ATOMS_MODEL_BASE_URL ?? 'https://api.deepseek.com',
  race: process.env.ATOMS_RACE === '1' || fixture,
  image: process.env.ATOMS_BUILDER_IMAGE,
  dailyLimit: Number(process.env.ATOMS_DAILY_LIMIT ?? 60),
  providerKey: process.env.FORMA_PROVIDER_KEY,
  appModelLimit: Number(process.env.ATOMS_APP_MODEL_DAILY_LIMIT ?? 120),
  appModelProjectLimit: Number(process.env.ATOMS_APP_MODEL_PROJECT_DAILY_LIMIT ?? 48),
  logErrors: true,
  webRoot: dev ? undefined : join(process.cwd(), 'dist')
}
const platform = new URL(config.platformOrigin)
const artifactUrl = new URL(config.artifactOrigin)
if (artifactUrl.origin === platform.origin && artifactUrl.pathname !== '/runtime') {
  throw new Error('共用 HTTPS 入口时，产物应通过 /runtime 路由进入沙箱服务')
}
const {app,artifact} = await createPlatform(config, {}, [registerVersionRoutes, registerPublishing, registerRace])
await artifact.listen({port: Number(process.env.ATOMS_ARTIFACT_PORT ?? 3001), host: process.env.ATOMS_BIND ?? '127.0.0.1'})
await app.listen({port: Number(process.env.ATOMS_API_PORT ?? 3000), host: process.env.ATOMS_BIND ?? '127.0.0.1'})
console.log('Atoms platform', config.platformOrigin, '| artifacts', config.artifactOrigin)
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, async () => {
  await artifact.close()
  await app.close()
})
