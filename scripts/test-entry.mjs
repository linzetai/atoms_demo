import {spawn} from 'node:child_process'
import {createServer, request as send} from 'node:http'

const proxy = createServer((request, response) => {
  const artifact = request.url.startsWith('/runtime/')
  const path = artifact ? request.url.slice('/runtime'.length) : request.url
  const upstream = send({
    hostname: '127.0.0.1', port: artifact ? 3181 : 3182, path,
    method: request.method, headers: request.headers
  }, reply => {
    response.writeHead(reply.statusCode, reply.headers)
    reply.pipe(response)
  })
  upstream.on('error', () => response.writeHead(502).end())
  response.on('close', () => upstream.destroy())
  request.pipe(upstream)
})
const app = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: {...process.env, ATOMS_API_PORT: '3182', ATOMS_ARTIFACT_ORIGIN: 'http://localhost:3180/runtime'}
})
app.on('exit', code => {proxy.close();process.exitCode = code ?? 0})
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => {proxy.close();app.kill()})
proxy.listen(3180, '127.0.0.1')
