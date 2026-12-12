import {defineConfig} from '@playwright/test'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const chrome = process.env.ATOMS_CHROME
const browserName = process.env.ATOMS_BROWSER ?? 'chromium'
export default defineConfig({
  testDir: './test/browser',
  workers: 1,
  timeout: 65000,
  reporter: [['list'], ['html', {open: 'never'}]],
  use: {
    baseURL: 'http://localhost:3180',
    browserName,
    launchOptions: chrome && browserName==='chromium' ? {executablePath: chrome} : {},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'npm run build && ' + (process.env.ATOMS_SHARED_ENTRY ? 'node scripts/test-entry.mjs' : 'npm start'),
    url: 'http://localhost:3180/api/health',
    timeout: 35000,
    env: {ATOMS_FIXTURE:'1', ATOMS_DATA:mkdtempSync(join(tmpdir(),'atoms-e2e-')), ATOMS_ORIGIN:'http://localhost:3180',
      ATOMS_ARTIFACT_ORIGIN:'http://127.0.0.1:3181', ATOMS_ARTIFACT_PORT:'3181', ATOMS_API_PORT:'3180'}
  }
})
