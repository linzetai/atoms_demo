import Fastify from 'fastify'
import {createHash} from 'node:crypto'
import {readFile, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {registerAppBackend} from './app-backend.mjs'
import {parseBackendSpec} from './backend-spec.mjs'
import {validPath} from './project-files.mjs'

const contentTypes = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  ico: 'image/x-icon', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
  mjs: 'text/javascript; charset=utf-8', txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8', webmanifest: 'application/manifest+json'
}

// Standalone HTML often uses inline scripts or onclick attributes. Authorize the
// exact content shipped with this version while keeping external scripts scoped.
function inlinePolicy(html) {
  const scripts = new Set()
  const handlers = new Set()
  const hash = text => "'sha256-" + createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('base64') + "'"
  for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    if (body.trim()) scripts.add(hash(body))
    if (scripts.size >= 64) break
  }
  for (const [, , code] of html.matchAll(/\son[a-z]+\s*=\s*(["'])(.*?)\1/gi)) {
    handlers.add(hash(code))
    if (handlers.size >= 64) break
  }
  const attr = handlers.size ? "; script-src-attr 'unsafe-hashes' " + [...handlers].join(' ') : ''
  return [...scripts].join(' ') + attr
}

export async function manifest(runs, version) {
  if (!version) return {routes: [], collections: {}, privateCollections:{}}
  try {
    const raw = JSON.parse(await readFile(join(runs.sourceDir(version.source), 'app.json'), 'utf8'))
    const routes = Array.isArray(raw.routes) ? raw.routes.slice(0, 48).filter(item =>
      typeof item?.label === 'string' && item.label.length <= 80 && /^#\/[\w/-]*$/.test(item.path)) : []
    const privateCollections = Object.create(null)
    const accountNames = []
    const collections = Object.fromEntries(Object.entries(raw.collections ?? {}).slice(0, 12).flatMap(([name, fields]) => {
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(name) || !fields || typeof fields !== 'object') return []
      if (fields.mode === 'account') accountNames.push(name)
      const privateMode = ['private','account'].includes(fields.mode) && typeof fields.fields === 'object' && fields.fields
      const schema = Object.entries(privateMode ? fields.fields : fields).filter(([key, type]) =>
        /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) && ['string', 'number', 'boolean'].includes(type))
      if (privateMode) {
        if (schema.length && schema.length <= 16 && schema.every(([key]) => key !== 'id')) privateCollections[name] = Object.fromEntries(schema)
        return []
      }
      return schema.length && schema.length <= 16 ? [[name, Object.fromEntries(schema)]] : []
    }))
    let backend = null
    try { backend = parseBackendSpec(raw); if (runs.appPricing) backend = runs.appPricing(version.project,backend) } catch { /* Preserve frontend preview for older manifests. */ }
    return {routes, collections, privateCollections, accountNames, backend, presentationTitle:typeof raw.presentationTitle==='string'?raw.presentationTitle.slice(0,80):undefined}
  } catch {
    return {routes: [], collections: {}, privateCollections:{}}
  }
}

const bridge = `
(() => {
  const meta = window.__atoms;
  const routeApi = url => {
    const target = new URL(url,location.href);
    if (target.origin === location.origin && (target.pathname === '/api' || target.pathname.startsWith('/api/')))
      return meta.base + target.pathname.slice(1) + target.search;
    return url;
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (resource,options) => {
    if (resource instanceof Request) {
      const target = routeApi(resource.url);
      return nativeFetch(target === resource.url ? resource : new Request(target,resource),options);
    }
    return nativeFetch(routeApi(resource),options);
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method,url,...args) {
    return open.call(this,method,routeApi(url),...args);
  };
  if (meta.waitForScripts) {
    const loading = document.createElement('style');
    loading.textContent = 'body { visibility: hidden !important } html::before { content: "正在加载应用…"; position: fixed; inset: 0; display: grid; place-items: center; font: 14px system-ui; color: #808080 }';
    document.head.append(loading);
    document.addEventListener('DOMContentLoaded', () => loading.remove(), {once:true});
  }
  function data(action,collection,fields,id,key) {
    if (parent === window) return Promise.reject(new Error('请通过应用入口打开'));
    const channel = new MessageChannel();
    return new Promise((resolve,reject) => {
      const timeout = setTimeout(() => {channel.port1.close();reject(new Error('数据请求超时'));},['invoke','login','logout','switchAccount'].includes(action)?180000:15000);
      channel.port1.onmessage = event => {
        clearTimeout(timeout);channel.port1.close();
        if (event.data.error) reject(new Error(event.data.error));
        else resolve(event.data.result);
      };
      parent.postMessage({type:'forma:data',action,collection,fields,id,key,version:meta.version},meta.platform,[channel.port2]);
    });
  }
  if (meta.account) {
    window.atomsAccount = Object.freeze({
      status:operation=>data('status',operation),
      logout:()=>data('logout'),
      switchAccount:()=>data('switchAccount'),
      async login(){
        const result = await data('login');
        if (result) dispatchEvent(new Event('forma:account'));
        return result;
      }
    });
  }
  window.atomsData = Object.freeze({
    list(collection) {return data('list',collection)},
    update(collection,id,fields) {return data('update',collection,fields,id)},
    delete(collection,id) {return data('delete',collection,undefined,id)},
    async create(collection, fields, key = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('')) {
      if (meta.privateNames.includes(collection)) return data('create',collection,fields,undefined,key);
      const reply = await fetch(meta.base + '_data/' + encodeURIComponent(collection), {
        method:'POST', credentials:'omit', headers:{'content-type':'application/json'},
        body:JSON.stringify({fields,key})
      });
      if (!reply.ok) throw new Error('提交失败');
      return reply.json();
    }
  });
  if (meta.backendActions.length) {
    window.atomsBackend = Object.freeze({
      async call(action, input = {}, {signal} = {}) {
        if (!meta.backendActions.includes(action)) throw new Error('后端函数不存在');
        if (meta.metered.includes(action)) return data('invoke',action,input);
        const response = await fetch(meta.base + '_backend/' + encodeURIComponent(action), {
          method: 'POST', credentials: 'omit', headers: {'content-type': 'application/json'},
          body: JSON.stringify({input}), signal
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload || !Object.hasOwn(payload,'result')) {
          const error = new Error(payload?.error || '应用后端暂不可用，请重试');
          error.status = response.status;
          throw error;
        }
        return payload.result;
      }
    });
  }
  window.Forma = Object.freeze({
    version:1, data:window.atomsData, functions:window.atomsBackend ?? {call:()=>Promise.reject(new Error('请先声明后端函数'))},
    account:window.atomsAccount ?? {
      status:()=>Promise.reject(new Error('请在 app.json 声明 account 集合或计费函数')),
      logout:()=>Promise.reject(new Error('应用未接入 Forma 账户')),
      switchAccount:()=>Promise.reject(new Error('应用未接入 Forma 账户')),
      login:()=>Promise.reject(new Error('应用未接入 Forma 账户'))
    }
  });
  if (!meta.preview || parent === window) return;
  const send = (type, data) => parent.postMessage({type, ...data}, meta.platform);
  let selecting = false;
  let textOnly = false;
  const indicator = document.createElement('style');
  indicator.textContent = 'html.atoms-select :hover {outline:2px solid #4267ff!important;cursor:crosshair!important}';
  document.head.append(indicator);
  const navigate = () => send('atoms:route', {path:location.hash || '#/'});
  addEventListener('hashchange', navigate);
  document.addEventListener('click', event => {
    const path = event.target instanceof Element && event.target.closest('a')?.getAttribute('href');
    if (!event.defaultPrevented && path && /^#\\/[\\w/-]*$/.test(path)) {
      event.preventDefault();
      location.hash = path;
    }
  });

  addEventListener('error', event => send('atoms:error', {text:String(event.message).slice(0,240)}));
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== meta.platform) return;
    if (event.data?.type === 'atoms:select') {
      selecting = event.data.enabled === true;
      textOnly = event.data.mode === 'text';
      document.documentElement.classList.toggle('atoms-select', selecting);
    }
    if (event.data?.type === 'atoms:navigate' && /^#\\/[\\w/-]*$/.test(event.data.path)) location.hash = event.data.path;
  });
  document.addEventListener('click', event => {
    if (!selecting || !(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const node = textOnly ? event.target : event.target.closest('button,a,input,label,[data-atom-id]') || event.target;
    if (textOnly && !node.textContent.trim()) return;
    const tag = node.tagName.toLowerCase();
    const parts = [];
    for (let el = node; el && el !== document.documentElement; el = el.parentElement) {
      if (el.id) {parts.unshift('#' + CSS.escape(el.id)); break;}
      parts.unshift(el.tagName.toLowerCase() + ':nth-child(' + (Array.from(el.parentElement.children).indexOf(el) + 1) + ')');
    }
    const selector = parts.join(' > ');
    send('atoms:element', {path:location.hash || '#/', selector, tag, text:node.textContent.trim().slice(0,160)});
    selecting = false;
    document.documentElement.classList.remove('atoms-select');
  }, true);
  navigate();
})();
`

export function createArtifacts(db, runs, config, preview) {
  const app = Fastify({bodyLimit: 16 * 1024, logger: false})
  const rootFor = (scope, key, ticket) => {
    if (scope === 'examples') return config.examples?.find(example => example.id === key)
    if (scope === 'preview') {
      const version = runs.version(key)
      return preview.check(version,ticket) && runs.hasPreview(version) ? version : null
    }
    if (scope === 'apps') {
      const project = db.get('SELECT published FROM projects WHERE slug=?', key)
      return project?.published ? runs.version(project.published) : null
    }
    return null
  }
  const origin = config.artifactOrigin
  const source = new URL(origin).pathname === '/' ? origin : origin + '/'
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Access-Control-Allow-Origin', '*')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
  })
  const cors = async (_request, reply) =>
    reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS').header('Access-Control-Allow-Headers', 'content-type').code(204).send()
  registerAppBackend(app, {db, runs, config, rootFor, manifest, cors})
  app.options('/:scope/:key/_data/:collection', cors)
  app.options('/preview/:key/:ticket/_data/:collection', cors)
  const writeData = async (request, reply) => {
    const {scope = 'preview', key, ticket, collection} = request.params
    const version = rootFor(scope, key, ticket)
    const {fields, key: nonce} = request.body ?? {}
    const schema = (await manifest(runs, version)).collections
    const spec = Object.hasOwn(schema, collection) ? schema[collection] : null
    if (!version || !spec) return reply.code(404).send({error: '集合不存在'})
    if (!fields || typeof fields !== 'object' || !/^[\w-]{8,80}$/.test(nonce ?? '') ||
        Object.keys(fields).length !== Object.keys(spec).length ||
        Object.entries(spec).some(([name, type]) => typeof fields[name] !== type || String(fields[name]).length > 500)) {
      return reply.code(400).send({error: '提交字段不符合数据定义'})
    }
    if (scope === 'examples') return {id: 'example'}
    if (runs.paused?.(version.project,'write/'+collection))return reply.code(409).send({error:'开发者已暂停写入此集合'})
    const environment = scope === 'apps' ? 'live' : 'preview'
    const result = db.tx(() => {
      const previous = db.get('SELECT id FROM records WHERE project=? AND environment=? AND collection=? AND nonce=?',
        version.project, environment, collection, nonce)
      if (previous) return previous
      const {total} = db.get('SELECT count(*) AS total FROM records WHERE project=? AND environment=?',
        version.project, environment)
      if (total >= 1000) return null
      const row = db.run('INSERT INTO records(project,environment,collection,nonce,value,created) VALUES(?,?,?,?,?,?)',
        version.project, environment, collection, nonce, JSON.stringify(fields), Date.now())
      return {id: row.lastInsertRowid}
    })
    return result ?? reply.code(429).send({error: '应用记录已达上限'})
  }
  app.post('/:scope/:key/_data/:collection', writeData)
  app.post('/preview/:key/:ticket/_data/:collection', writeData)
  app.get('/:scope/:key/*', async (request, reply) => {
    const {scope, key} = request.params
    const parts = request.params['*'].split('/')
    const ticket = scope === 'preview' ? parts.shift() : undefined
    const version = rootFor(scope, key, ticket)
    const name = parts.join('/') || 'index.html'
    if (!version || !validPath(name)) return reply.code(404).send()
    const folder = runs.distDir(version.source)
    const path = join(folder, name)
    const ext = name.split('.').at(-1).toLowerCase()
    if (!Object.hasOwn(contentTypes, ext)) return reply.code(404).send()
    try {
      const file = await stat(path)
      if (!file.isFile() || file.size > 8 * 1024 * 1024) return reply.code(404).send()
      reply.type(contentTypes[ext]).header('Cache-Control', scope === 'preview' || ext === 'html' ? 'no-store' : 'no-cache')
      if (ext === 'svg') reply.header('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
      if (ext !== 'html') return await readFile(path)
      const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64')
      const html = await readFile(path, 'utf8')
      reply.header('Content-Security-Policy',
        `sandbox allow-scripts allow-forms; default-src 'none'; script-src ${source} 'nonce-${nonce}' ${inlinePolicy(html)}; style-src ${source} 'unsafe-inline'; img-src ${source} data:; font-src ${source} data:; connect-src ${source}; form-action 'none'; base-uri 'none'; frame-ancestors ${config.platformOrigin}`)
      const {privateCollections, backend, accountNames} = await manifest(runs, version)
      const privateNames = Object.keys(privateCollections)
      const base = `${origin}/${scope}/${key}/${ticket ? ticket + '/' : ''}`
      const metered = backend?.metered ?? []
      const account = !!(metered.length || accountNames?.length)
      if ((privateNames.length || account) && request.query.frame !== '1') {
        return reply.redirect(config.platformOrigin + '/app-view?' + new URLSearchParams({scope,key,ticket:ticket ?? ''}))
      }
      const waitForScripts = /<script\b(?![^>]*\b(?:async|type\s*=\s*["']?module)\b)[^>]*\bsrc\s*=/i.test(html)
      const meta = JSON.stringify({base, account, metered, version:version.id, privateNames, waitForScripts, backendActions: backend?.actions ?? [], preview: scope !== 'apps', platform: config.platformOrigin})
      const script = `<script nonce="${nonce}">window.__atoms=${meta};${bridge}</script>`
      if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, head => head + script)
      return html.replace(/^(?:\s*<!doctype[^>]*>)?(?:\s*<html\b[^>]*>)?/i, start => start + '<head>' + script + '</head>')
    } catch (error) {
      if (error.code === 'ENOENT') return reply.code(404).send()
      throw error
    }
  })
  return app
}
