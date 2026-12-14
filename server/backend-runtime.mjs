import {setupSource, packageMounts} from './packages.mjs';
import { spawn } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

const DEFAULT_IMAGE = 'atoms-builder:1';
const WORKER_PATH = fileURLToPath(new URL('./backend-worker.mjs', import.meta.url));
const MAX_LINE = 1024 * 1024;
const MAX_INPUT = 512 * 1024;
const TIMEOUT_MS = 35_000;
const OUTPUT_LIMIT = 2 * 1024 * 1024;
const SAFE_STATUS = new Map([
  [400, '请求格式无效'], [404, '未找到指定操作'], [429, '服务繁忙，请稍后重试'],
  [500, '后端处理失败'], [502, '应用后端暂不可用'], [503, '服务端模型暂未配置'], [504, '后端处理超时'],
]);

function failure(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function safeModelFailure(error) {
  const statusCode = SAFE_STATUS.has(error?.statusCode) ? error.statusCode : 502;
  return failure(statusCode, statusCode === 502 ? '模型服务暂不可用' : SAFE_STATUS.get(statusCode));
}

function encodeLine(value, limit = MAX_LINE) {
  let encoded;
  try { encoded = JSON.stringify(value); } catch {
    throw failure(400, SAFE_STATUS.get(400));
  }
  if (encoded === undefined || Buffer.byteLength(encoded) > limit) {
    throw failure(400, SAFE_STATUS.get(400));
  }
  return `${encoded}\n`;
}

async function regularFile(path) {
  const stat = await lstat(path).catch(() => null);
  if (!stat?.isFile() || stat.isSymbolicLink()) throw failure(400, SAFE_STATUS.get(400));
  return await realpath(path);
}

function containerUidGid() {
  if (typeof process.getuid !== 'function' || typeof process.getgid !== 'function') return '65534:65534';
  return `${process.getuid()}:${process.getgid()}`;
}

function dockerArgs(image, root, worker, name) {
  return [
    'run', '--rm', '--pull=never', '--log-driver=none', '--name', name, '-i', '--network=none', '--read-only', '--user', containerUidGid(),
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=32',
    '--memory=128m', '--memory-swap=128m', '--cpus=1',
    '--ulimit', 'fsize=1048576:1048576', '--ulimit', 'nofile=64:64',
    '--tmpfs','/work:rw,size=32m,mode=1777','--tmpfs','/tmp:rw,size=8m,mode=1777',
    '--mount','type=bind,src='+root+',dst=/source,readonly', ...packageMounts(root),
    '--mount', `type=bind,src=${worker},dst=/opt/backend-worker.mjs,readonly`,
    '--entrypoint=/usr/bin/timeout', image, '-k', '2s', '37s', '/bin/sh', '-ec', setupSource + 'exec node /opt/backend-worker.mjs',
  ];
}

function removeContainer(name) {
  return new Promise((resolvePromise) => {
    let done = false;
    let timer;
    let rm;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolvePromise();
    };
    try {
      rm = spawn('docker', ['rm', '-f', name], { stdio: 'ignore', windowsHide: true });
      timer = setTimeout(() => { rm.kill('SIGKILL'); finish(); }, 8_000);
      rm.once('error', finish);
      rm.once('close', finish);
    } catch { finish(); }
  });
}

async function invoke({ image, root, workerPath, request, model, signal }) {
  if (signal?.aborted) throw failure(504, SAFE_STATUS.get(504));
  const containerName = `atoms-backend-${randomUUID().replaceAll('-', '')}`;
  const child = spawn('docker', dockerArgs(image, root, workerPath, containerName), {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  return await new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let stoppingError;
    let resultSeen = false;
    let outcome;
    let outcomeError;
    let outputBytes = 0;
    let buffer = '';
    let timer;
    let rpcCount = 0;
    let modelPending = false;
    const decoder = new StringDecoder('utf8');
    const invocationController = new AbortController();

    const finish = async (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      invocationController.abort();
      signal?.removeEventListener('abort', onAbort);
      await removeContainer(containerName);
      if (error) rejectPromise(error);
      else resolvePromise(value);
    };
    const stop = (error) => {
      if (stoppingError) return;
      stoppingError = error;
      invocationController.abort(error);
      child.kill('SIGKILL');
    };
    const onAbort = () => stop(failure(504, SAFE_STATUS.get(504)));

    timer = setTimeout(() => stop(failure(504, SAFE_STATUS.get(504))), TIMEOUT_MS);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', () => { stoppingError ??= failure(502, SAFE_STATUS.get(502)); });
    const withinOutputLimit = chunk => {
      outputBytes += chunk.length;
      if (outputBytes <= OUTPUT_LIMIT) return true;
      stop(failure(502, SAFE_STATUS.get(502)));
      return false;
    };
    child.stderr.on('data', withinOutputLimit);
    const consume = (text) => {
      if (settled || stoppingError) return;
      buffer += text;
      if (Buffer.byteLength(buffer) > MAX_LINE && !buffer.includes('\n')) {
        return stop(failure(502, SAFE_STATUS.get(502)));
      }
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (Buffer.byteLength(line) > MAX_LINE) return stop(failure(502, SAFE_STATUS.get(502)));
        let message;
        try { message = JSON.parse(line); } catch { return stop(failure(502, SAFE_STATUS.get(502))); }
        if (message?.type === 'model' && Number.isInteger(message.id)) {
          if (!model || modelPending || ++rpcCount > 1 || !Array.isArray(message.messages)) {
            return stop(failure(502, SAFE_STATUS.get(502)));
          }
          modelPending = true;
          Promise.resolve().then(() => model(message.messages, invocationController.signal)).then((text) => {
            if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_LINE / 2) {
              throw failure(502, SAFE_STATUS.get(502));
            }
            child.stdin.write(encodeLine({ type: 'model-result', id: message.id, ok: true, text }));
          }).catch((error) => {
            const safe = safeModelFailure(error);
            stop(safe);
          }).finally(() => { modelPending = false; });
        } else if (message?.type === 'result' && !resultSeen) {
          resultSeen = true;
          if (message.ok && Object.hasOwn(message, 'value')) outcome = message.value;
          else if (message.ok && typeof message.valid === 'boolean') outcome = message.valid;
          else if (message.error === 'action') outcomeError = failure(404, SAFE_STATUS.get(404));
          else outcomeError = failure(502, SAFE_STATUS.get(502));
          child.stdin.end();
        } else {
          return stop(failure(502, SAFE_STATUS.get(502)));
        }
      }
    };
    child.stdout.on('data', (chunk) => {
      if (withinOutputLimit(chunk)) consume(decoder.write(chunk));
    });
    child.on('close', async (code) => {
      consume(decoder.end());
      if (stoppingError) return finish(stoppingError);
      if (code === 0 && resultSeen && !buffer) {
        if (outcomeError) return finish(outcomeError);
        if (request.type === 'validate' && outcome !== true) return finish(failure(400, 'backend/index.mjs 缺少 app.json 声明的后端函数'));
        return finish(null, outcome);
      }
      finish(failure(502, SAFE_STATUS.get(502)));
    });
    child.stdin.on('error', () => {});
    child.stdin.write(encodeLine(request, MAX_INPUT));
    if (signal?.aborted) onAbort();
  });
}

export function createBackendRuntime({ image = DEFAULT_IMAGE, maxConcurrent = 2 } = {}) {
  if (typeof image !== 'string' || !image || !Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new TypeError('invalid backend runtime configuration');
  }
  let active = 0;

  async function execute({ dir, request, model, signal }) {
    if (active >= maxConcurrent) throw failure(429, SAFE_STATUS.get(429));
    active++;
    try {
      if (signal?.aborted) throw failure(504, SAFE_STATUS.get(504));
      const root = await realpath(resolve(dir));
      const entry = request.entry ?? 'backend/index.mjs';
      const entryPath = await regularFile(resolve(root,entry));
      if (entryPath !== resolve(root,entry)) throw failure(400, SAFE_STATUS.get(400));
      const canonicalRelative = relative(root, entryPath);
      if (!canonicalRelative || canonicalRelative === '..' || canonicalRelative.startsWith(`..${sep}`) || isAbsolute(canonicalRelative)) {
        throw failure(400, SAFE_STATUS.get(400));
      }
      const workerPath = await regularFile(WORKER_PATH);
      return await invoke({ image, root, workerPath, request, model, signal });
    } catch (error) {
      if (error?.statusCode && SAFE_STATUS.has(error.statusCode)) throw error;
      throw failure(502, SAFE_STATUS.get(502));
    } finally {
      active--;
    }
  }

  return {
    http({dir, entry, http, signal}) {
      const request = {type:'http',entry,http};
      encodeLine(request, MAX_INPUT);
      return execute({dir, request, signal});
    },
    run({ dir, action, input, model, signal }) {
      if (!dir || typeof action !== 'string' || !action) {
        return Promise.reject(failure(400, SAFE_STATUS.get(400)));
      }
      let payload;
      try { encodeLine({ type: 'run', action, input }, MAX_INPUT); }
      catch (error) { return Promise.reject(error); }
      payload = { type: 'run', action, input };
      return execute({ dir, request: payload, model, signal });
    },
    validate({ dir, actions, signal }) {
      if (!dir || !Array.isArray(actions) || actions.some((a) => typeof a !== 'string' || !a)) {
        return Promise.reject(failure(400, SAFE_STATUS.get(400)));
      }
      try { encodeLine({ type: 'validate', actions }, MAX_INPUT); }
      catch (error) { return Promise.reject(error); }
      return execute({ dir, request: { type: 'validate', actions }, signal });
    },
  };
}
