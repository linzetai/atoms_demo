import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';

const MAX_LINE = 1024 * 1024;
const quiet = () => {};
globalThis.console = new Proxy(console, {
  get(target, property) {
    const value = Reflect.get(target, property);
    return typeof value === 'function' ? quiet : value;
  },
});

function write(message) {
  const line = JSON.stringify(message);
  if (Buffer.byteLength(line) > MAX_LINE) throw new Error('response too large');
  process.stdout.write(`${line}\n`);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const iterator = lines[Symbol.asyncIterator]();
async function nextMessage() {
  const { value, done } = await iterator.next();
  if (done || Buffer.byteLength(value ?? '') > MAX_LINE) throw new Error('invalid protocol');
  return JSON.parse(value);
}

let rpcUsed = false;
let rpcId = 0;
async function model(messages) {
  if (rpcUsed) throw new Error('model call limit exceeded');
  rpcUsed = true;
  const id = ++rpcId;
  write({ type: 'model', id, messages });
  const reply = await nextMessage();
  if (reply.type !== 'model-result' || reply.id !== id) throw new Error('invalid model response');
  if (!reply.ok) throw new Error('model unavailable');
  if (typeof reply.text !== 'string') throw new Error('invalid model response');
  return reply.text;
}

try {
  const request = await nextMessage();
  const entryUrl = pathToFileURL('/backend-entry.mjs').href;
  const module = await import(entryUrl);
  const handlers = module.handlers;

  if (request.type === 'validate') {
    const actions = request.actions;
    const valid = handlers !== null && typeof handlers === 'object' &&
      Array.isArray(actions) && actions.every((name) => typeof name === 'string' &&
        Object.hasOwn(handlers, name) && typeof handlers[name] === 'function');
    write({ type: 'result', ok: true, valid });
  } else if (request.type === 'run') {
    const action = request.action;
    if (handlers === null || typeof handlers !== 'object' ||
        typeof action !== 'string' || !Object.hasOwn(handlers, action) ||
        typeof handlers[action] !== 'function') {
      write({ type: 'result', ok: false, error: 'action' });
    } else {
      const result = await handlers[action](request.input, { model });
      const encoded = JSON.stringify(result);
      if (encoded === undefined || Buffer.byteLength(encoded) > MAX_LINE) {
        write({ type: 'result', ok: false, error: 'result' });
      } else {
        write({ type: 'result', ok: true, value: result });
      }
    }
  } else {
    write({ type: 'result', ok: false, error: 'request' });
  }
} catch {
  try { write({ type: 'result', ok: false, error: 'worker' }); } catch {}
  process.exitCode = 1;
}
