import {Server, createServer, request as sendRequest} from 'node:http';
import {dirname,resolve} from 'node:path';
import {once} from 'node:events';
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

// Run one HTTP request entirely inside the networkless container. No app
// ports, cookies or environment secrets are forwarded through the host.
async function runHttp({entry,http}) {
  const file = resolve('/work',entry);
  process.chdir(dirname(file));
  process.env.PORT = '3000';
  process.env.NODE_ENV = 'production';
  process.argv[1] = file;
  const listen = Server.prototype.listen;
  let server;
  Server.prototype.listen = function(...args) {
    server = this;
    const callback = typeof args.at(-1) === 'function' ? args.at(-1) : undefined;
    return listen.call(this,0,'127.0.0.1',callback);
  };
  const mod = await import(pathToFileURL(file).href);
  const app = mod.default ?? mod.app ?? mod.handler;
  if (!server && typeof app === 'function') createServer(app).listen();
  if (!server && typeof app?.listen === 'function') await app.listen({port:3000});
  if (!server) throw new Error('no HTTP server');
  if (!server.listening) await once(server,'listening');
  if (!http) return true;
  return new Promise((resolveResult,reject) => {
    const headers = http.body === undefined ? {} : {'content-type':http.contentType,'content-length':Buffer.byteLength(http.body)};
    const req = sendRequest({host:'127.0.0.1',port:server.address().port,path:http.path,method:http.method,headers},res=>{
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 512000) res.destroy(new Error('response too large'));
      });
      res.on('error',reject);
      res.on('end',()=>resolveResult({status:res.statusCode,json:res.headers['content-type']?.includes('json') === true,body}));
    });
    req.on('error',reject);
    req.end(http.body);
  });
}

try {
  const request = await nextMessage();
  if (request.type === 'http') {
    const value = await runHttp(request);
    write({type:'result',ok:true,value});
    process.stdout.write('',()=>process.exit(0));
  } else {
    const {handlers} = await import('file:///work/backend/index.mjs');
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
        const result = await handlers[action](request.input, { model, forma: {model: {chat:model}} });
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
  }
} catch {
  try { write({ type: 'result', ok: false, error: 'worker' }); } catch {}
  process.stdout.write('',()=>process.exit(1));
}
