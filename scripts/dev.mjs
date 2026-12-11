import {spawn} from 'node:child_process'

const children = [
  spawn(process.execPath, ['server/index.mjs'], {stdio: 'inherit', env: {...process.env, ATOMS_DEV: '1'}}),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {stdio: 'inherit'})
]
for (const child of children) child.on('exit', code => {
  for (const peer of children) if (peer !== child) peer.kill()
  process.exitCode = code ?? 0
})
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => {
  for (const child of children) child.kill()
})
