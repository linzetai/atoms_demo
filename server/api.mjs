import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import {cp, mkdir, stat} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {failure, input} from './http.mjs'
import {registerGitHub} from './github.mjs'
import {slideTheme} from './slides/deck.mjs'
import {registerAssets} from './project-assets.mjs'
import {registerProjectImport} from './project-import.mjs'
import {registerFolders} from './folders.mjs'
import {registerAccounts,viewSession} from './accounts.mjs'
import {projectRole, registerWorkspaces} from './workspaces.mjs'
import {registerSDK,setupSDK} from './sdk.mjs'
import {registerAppAccount} from './app-account.mjs'
import {registerPrivateData} from './private-data.mjs'
import {createPreviewAccess} from './preview.mjs'
import {createCredits} from './credits.mjs'
import {openStore} from './store.mjs'
import {active, createRuns, projectTitle, uuid} from './runs.mjs'
import {createArtifacts, manifest} from './artifacts.mjs'
import {createBuilder, listFiles, repo} from './build.mjs'
import {catalog, prepareExample, readingClub} from './examples.mjs'


export async function createPlatform(config, override, plugins = []) {
  const db = openStore(config.root)
  db.run(`CREATE TABLE IF NOT EXISTS plans(
    id TEXT PRIMARY KEY REFERENCES runs(id), text TEXT NOT NULL, approved TEXT
  )`)
  db.run(`CREATE TABLE IF NOT EXISTS records(
    id INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), environment TEXT NOT NULL,
    collection TEXT NOT NULL, nonce TEXT NOT NULL, value TEXT NOT NULL, created INTEGER NOT NULL,
    UNIQUE(project,environment,collection,nonce)
  )`)
  const preview = createPreviewAccess(db)
  const credits = createCredits(db)
  const runs = createRuns(db, config, override, credits)
  config.catalog = setupSDK(db,runs,config)
  config.examples = catalog
  for (const example of catalog) {
    const exampleSrc = runs.sourceDir(example.source)
    if (!existsSync(join(runs.distDir(example.source), 'index.html'))) {
      await mkdir(exampleSrc, {recursive: true})
      await prepareExample(exampleSrc,example)
      // Bundled example is authored locally and can be built before deploying the platform.
      const prebuilt = join(repo, 'dist', 'examples', example.id)
      if (existsSync(join(prebuilt, 'index.html'))) await cp(prebuilt, runs.distDir(example.source), {recursive: true})
      else await createBuilder({trusted: true})(exampleSrc, runs.distDir(example.source), new AbortController().signal, () => {})
    }
  }

  const app = Fastify({logger: false, bodyLimit: 40 * 1024})
  await app.register(cookie)
  app.setErrorHandler((error, _request, reply) => {
    const status = error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500
    if (status === 500 && config.logErrors) console.error(error)
    reply.code(status).send({error: status === 500 ? '服务暂时不可用' : error.message})
  })
  const {guestCount, requireAccount} = registerAccounts(app, db, config)
  registerWorkspaces(app, db, config, requireAccount)
  registerGitHub(app, db, config, requireAccount, config.githubFetch)
  credits.register(app, requireAccount)
  registerPrivateData(app,db,runs,preview)
  registerAppAccount(app,{db,runs,preview,config,credits,override})
  const actor = request => ({account:request.account?.id, guest:request.guest})
  const project = (request, required = request.method === 'GET' ? 'viewer' : 'editor') => {
    const row = db.get('SELECT * FROM projects WHERE id=?', request.params.id)
    const role = row && projectRole(db, row, actor(request))
    if (!role) throw failure(404, '项目不存在')
    if ((role === 'viewer' && required !== 'viewer') || (required === 'owner' && role !== 'owner')) throw failure(403, '权限不足')
    if (row.archived && required !== 'viewer' && !request.url.endsWith('/restore-project')) throw failure(409, '请先恢复归档项目')
    return {...row, role}
  }
  registerSDK(app,{db,runs,project,config,credits})
  registerAssets(app,db,project)
  const getVersion = (p, key) => {
    const v = runs.version(key)
    if (!v || v.project !== p.id) throw failure(404, '版本不存在')
    return v
  }
  const busy = p => {
    if(db.get("SELECT id FROM runs WHERE project=? AND state='needs_input'",p.id))throw failure(409,'请先回答或取消待确认的问题')
    if (db.get("SELECT id FROM runs WHERE project=? AND state IN ('queued','running')", p.id)) throw failure(409, '项目已有运行')
  }
  const generationReady = owner => {
    if (!config.fixture && !config.apiKey) throw failure(503, '真实生成需要配置模型密钥。你可以先体验示例。')
    if (config.fixture) return
    const {total} = db.get('SELECT count(*) AS total FROM runs r JOIN projects p ON p.id=r.project LEFT JOIN credit_uses c ON c.id=r.id WHERE COALESCE(c.actor,p.owner)=? AND r.created>?',
      owner, Date.now() - 3600_000)
    const {pending} = db.get("SELECT count(*) AS pending FROM runs WHERE state IN ('queued','running')")
    const all = db.get('SELECT count(*) AS total FROM runs WHERE created>?', Date.now() - 86400_000)
    if (total >= 12 || pending >= 6 || all.total >= config.dailyLimit) throw failure(429, '生成额度或队列达到上限，请稍后再试')
  }
  const previewUrl = (v, request) => `${config.artifactOrigin}/preview/${v.id}/${preview.issue(request,v)}/`
  const makeProject = (request, title, deckStyle=null) => {
    if (request.workspace?.role === 'viewer') throw failure(403, '查看者不能创建项目')
    const id = uuid()
    db.run('INSERT INTO projects(id,owner,title,created,workspace,deck_style) VALUES(?,?,?,?,?,?)', id, request.workspace?.owner ?? request.owner, title, Date.now(), request.workspace?.id ?? null, deckStyle)
    return db.get('SELECT * FROM projects WHERE id=?', id)
  }
  const projectData = async (p,request) => {
    const {owner: _owner, ...visible} = p
    const versions = db.all('SELECT * FROM versions WHERE project=? ORDER BY created DESC,rowid DESC', p.id)
    const snapshot = {...visible, credits:credits.summary(request,p), canRace:config.race && credits.summary(request,p).plan === 'pro',
      messages: db.all('SELECT id,role,text,created FROM messages WHERE project=? ORDER BY id', p.id),
      questions:db.all('SELECT q.* FROM run_questions q JOIN runs r ON r.id=q.run WHERE r.project=? ORDER BY r.created',p.id).map(q=>({...q,options:JSON.parse(q.options)})),
      runs: db.all('SELECT * FROM runs WHERE project=? ORDER BY created DESC,rowid DESC', p.id),
      plans: db.all(`SELECT r.id,COALESCE(p.text,r.result) AS text,p.approved FROM runs r LEFT JOIN plans p ON p.id=r.id
        WHERE r.project=? AND r.kind='plan' AND r.state='succeeded' ORDER BY r.created DESC,r.rowid DESC`, p.id),
      publicUrl: p.published ? `${config.artifactOrigin}/apps/${p.slug}/` : null}
    const summaries = await Promise.all(versions.map(async v => {
      const info = await manifest(runs,v)
      return {...v, presentationTitle:info.presentationTitle ?? (p.deck_style ? /^已完成《(.+?)》，共/.exec(v.label)?.[1] : undefined), presentation:runs.hasPresentation(v), previewUrl:runs.hasPreview(v) ? previewUrl(v,request) : null, privateData:Object.keys(info.privateCollections).length > 0 || !!info.backend?.metered?.length,
        ticket:preview.issue(request,v),routes:info.routes,backend:info.backend ?? null}
    }))
    return {...snapshot, versions:summaries}
  }

  app.get('/api/health', async () => ({ok: true}))
  app.get('/api/app-view', async request => ({artifactOrigin:config.artifactOrigin,sessionScope:viewSession(request)}))
  app.post('/api/projects/:id/favorite', async request => {
    const p = project(request, 'viewer')
    if (typeof request.body?.saved !== 'boolean') throw failure(400, '请选择收藏状态')
    if (request.body.saved) db.run('INSERT OR IGNORE INTO favorites VALUES(?,?)',request.owner,p.id)
    else db.run('DELETE FROM favorites WHERE actor=? AND project=?',request.owner,p.id)
    return {ok:true}
  })
  const listFolders = registerFolders(app,db,project)
  app.post('/api/examples/:example/save',async request => {
    const exampleId = request.params.example
    if (!catalog.some(item => item.id === exampleId)) throw failure(404,'示例不存在')
    if (typeof request.body?.saved !== 'boolean') throw failure(400,'请选择保存状态')
    if (request.body.saved) db.run('INSERT OR IGNORE INTO saved_examples VALUES(?,?)',request.owner,exampleId)
    else db.run('DELETE FROM saved_examples WHERE actor=? AND example=?',request.owner,exampleId)
    return {saved:request.body.saved}
  })
  const projectList = `SELECT id,title,draft,published,created,archived,folder,
    EXISTS(SELECT 1 FROM favorites WHERE actor=? AND project=projects.id) AS favorite FROM projects`
  const publicExample = (example,request) => ({...example,
    saved:!!db.get('SELECT 1 FROM saved_examples WHERE actor=? AND example=?',request.owner,example.id),
    url:config.artifactOrigin+'/examples/'+example.id+'/'})
  app.get('/api/workspace-storage', async request => {
    requireAccount(request)
    const workspace=request.query.workspace ?? request.workspace.id
    const projects=db.all(`SELECT p.id,p.title,p.workspace,w.name AS workspace_name FROM projects p JOIN workspaces w ON p.workspace=w.id
      WHERE (w.owner=? OR EXISTS(SELECT 1 FROM members m WHERE m.workspace=w.id AND m.account=?))
      AND (?='all' OR p.workspace=?) AND (? IS NULL OR p.id=?) ORDER BY p.created DESC`,
      request.account.id,request.account.id,workspace,workspace,request.query.project ?? null,request.query.project ?? null)
    const entries=[]
    let bytes=0, snapshots=0
    const details=[]
    for (const project of projects) {
      const versions=db.all('SELECT source,MAX(created) AS updated FROM versions WHERE project=? GROUP BY source',project.id)
      let size=0, files=0, updated=0
      for (const version of versions) {
        updated=Math.max(updated,version.updated)
        for (const dir of [runs.sourceDir(version.source),runs.distDir(version.source)]) {
          for (const file of await listFiles(dir)) {
            const length=(await stat(join(dir,file))).size
            size+=length
            if (request.query.project) entries.push({path:file,kind:dir===runs.sourceDir(version.source)?'源文件':'构建产物',version:version.source,bytes:length})
            files++
          }
        }
      }
      for (const asset of db.all('SELECT name,bytes,created FROM project_assets WHERE project=?',project.id)) {
        size+=asset.bytes;files++;updated=Math.max(updated,asset.created)
        if(request.query.project) entries.push({path:asset.name,kind:'项目素材',version:project.id,bytes:asset.bytes})
      }
      bytes+=size
      snapshots+=versions.length
      details.push({...project,bytes:size,files,updated})
    }
    return {bytes,snapshots,projects:details,entries}
  })
  app.get('/api/home', async request => ({
    folders:listFolders(request),
    projects: request.workspace
      ? db.all(projectList + ' WHERE workspace=? ORDER BY created DESC', request.owner, request.workspace.id)
      : db.all(projectList + ' WHERE workspace IS NULL AND owner=? ORDER BY created DESC', request.owner, request.guest),
    sdkAdmin:config.catalog.isAdmin(request),account: request.account, workspace: request.workspace && {id:request.workspace.id,name:request.workspace.name,role:request.workspace.role,personal:request.workspace.personal,description:request.workspace.description,avatar:request.workspace.avatar}, claimable: guestCount(request.guest),
    credits:credits.summary(request),
    accountCredits:request.account && request.workspace?.owner!==request.account.id ? credits.summary({workspace:{owner:request.account.id}}) : undefined,
    mode: config.fixture ? 'fixture' : config.apiKey ? 'live' : 'browse',
    model: config.modelId, race: config.race && credits.summary(request).plan === 'pro', example:publicExample(readingClub,request),
    examples:catalog.map(item => publicExample(item,request))
  }))
  registerProjectImport(app, {db, runs, makeProject, credits, project, getVersion, busy})
  app.post('/api/projects', async request => {
    if (request.body?.template) {
      const example = catalog.find(item => item.id === request.body.template)
      if (!example) throw failure(404,'示例不存在')
      const exampleSrc = runs.sourceDir(example.source)
      const p = makeProject(request, input(request.body.title ?? example.label, 80))
      try {
        const version = uuid()
        await cp(exampleSrc, runs.sourceDir(version), {recursive: true})
        await cp(runs.distDir(example.source), runs.distDir(version), {recursive: true})
        db.tx(() => {
          db.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)', version, p.id, null, version, example.label+'模板', Date.now(), null)
          db.run('UPDATE projects SET draft=? WHERE id=?', version, p.id)
        })
        return {id: p.id}
      } catch (error) {
        db.run('DELETE FROM projects WHERE id=?', p.id)
        throw error
      }
    }
    const prompt = input(request.body?.prompt)
    const kind = request.body?.mode === 'plan' ? 'plan' : 'build'
    return credits.once(request, () => {
      generationReady(request.owner)
      const template=request.body?.slideTheme ?? 'folio'
      const options=request.body?.slideOptions
      const style=request.body?.productType==='slides' ? (options?{theme:template,ratio:options.ratio,range:options.range}:template) : null
      if (style!==null && !slideTheme(style)) throw failure(400,'无效的幻灯片模板')
      const p = makeProject(request, projectTitle(prompt),typeof style==='object' && style!==null ? JSON.stringify(style) : style)
      return {id: p.id, runId: runs.enqueue(p, kind, prompt, {request})}
    })
  })
  app.post('/api/projects/:id/rename', async request => {
    const p = project(request)
    db.run('UPDATE projects SET title=? WHERE id=?',input(request.body?.title,80),p.id)
    return {ok:true}
  })
  app.post('/api/projects/:id/archive', async request => {
    const p = project(request)
    busy(p)
    db.run('UPDATE projects SET archived=1 WHERE id=?',p.id)
    return {ok:true}
  })
  app.post('/api/projects/:id/restore-project', async request => {
    const p = project(request)
    db.run('UPDATE projects SET archived=0 WHERE id=?',p.id)
    return {ok:true}
  })
  app.get('/api/projects/:id', async request => projectData(project(request),request))
  app.post('/api/projects/:id/runs', async request => {
    const p = project(request)
    const prompt = input(request.body?.prompt)
    const kind = request.body?.mode === 'plan' ? 'plan' : 'build'
    return credits.once(request, () => {
      const after = request.body?.after
      if (after !== undefined) {
        const latest = db.get('SELECT id,state,kind,race,result FROM runs WHERE project=? ORDER BY created DESC,rowid DESC LIMIT 1',p.id)
        if (typeof after !== 'string' || !latest || latest.id !== after || latest.race || latest.kind !== 'build' ||
          !(active(latest.state) || (latest.state === 'succeeded' && p.draft === latest.result))) throw failure(409,'项目运行已变化，请刷新后重试')
      } else busy(p)
      generationReady(request.owner)
      return {runId:runs.enqueue(p,kind,prompt,{request,after})}
    })
  })
  function ownedPlan(request) {
    const p = project(request)
    const plan = runs.get(request.params.plan)
    if (!plan || plan.project !== p.id || plan.kind !== 'plan' || plan.state !== 'succeeded') throw failure(404, '计划不存在')
    return {p,plan}
  }
  app.post('/api/projects/:id/plans/:plan/revise', async request => {
    const {p,plan} = ownedPlan(request)
    const text = input(request.body?.text,12000)
    return credits.once(request, () => {
      const current = db.get('SELECT * FROM plans WHERE id=?',plan.id)
      if (current?.approved) throw failure(409,'已批准的计划不能修改')
      if ((current?.text ?? plan.result) !== text) {
        const id = uuid()
        credits.reserve(request,p,'revise',id,null)
        db.run('INSERT INTO plans VALUES(?,?,NULL) ON CONFLICT(id) DO UPDATE SET text=excluded.text',plan.id,text)
        credits.settle(id,true)
      }
      return {ok:true}
    })
  })
  app.post('/api/projects/:id/plans/:plan/approve', async request => {
    const {p,plan} = ownedPlan(request)
    return db.tx(() => {
      const current = db.get('SELECT * FROM plans WHERE id=?', plan.id)
      if (current?.approved) return {runId: current.approved}
      busy(p)
      generationReady(request.owner)
      const text = input(request.body?.text ?? current?.text ?? plan.result, 12000)
      const runId = runs.enqueue(p, 'build', `原始需求\n${plan.prompt}\n\n已批准的方案\n${text}`, {request,style:plan.output_style})
      db.run('INSERT INTO plans VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET text=excluded.text,approved=excluded.approved', plan.id, text, runId)
      return {runId}
    })
  })
  function ownedRun(request) {
    const p = project(request)
    const run = runs.get(request.params.run)
    if (!run || run.project !== p.id) throw failure(404, '运行不存在')
    return {p, run}
  }
  app.post('/api/projects/:id/runs/:run/answer',async request=>{
    const {p,run}=ownedRun(request)
    const answer=input(request.body?.answer,800)
    return credits.once(request,()=>{
      const q=db.get('SELECT * FROM run_questions WHERE run=?',run.id)
      if(q?.continuation && q.answer===answer)return {runId:q.continuation}
      if(!q || run.state!=='needs_input' || q.continuation)throw failure(409,'此问题已关闭，请刷新项目')
      generationReady(request.owner)
      const prompt=run.prompt+'\n\n智能体询问：'+q.question+'\n用户回答：'+answer
      const runId=runs.enqueue(p,run.kind,prompt,{request,say:false})
      db.run('UPDATE run_questions SET answer=?,continuation=? WHERE run=?',answer,runId,run.id)
      db.run("UPDATE runs SET state='answered' WHERE id=?",run.id)
      db.run("UPDATE runs SET after_run=? WHERE after_run=? AND state='queued'",runId,run.id)
      return {runId}
    })
  })
  app.post('/api/projects/:id/runs/:run/queue', async request => {
    const {run} = ownedRun(request)
    if (!run.after_run || run.state !== 'queued') throw failure(409,'消息已开始处理，请刷新队列')
    const {paused,prompt} = request.body ?? {}
    if (typeof paused !== 'boolean' && typeof prompt !== 'string') throw failure(400,'需要提供待修改的消息或暂停状态')
    db.tx(() => {
      if (typeof prompt === 'string') {
        const text = input(prompt)
        db.run('UPDATE runs SET prompt=? WHERE id=?',text,run.id)
        db.run('UPDATE messages SET text=? WHERE id=? AND project=?',text,run.input_message,run.project)
      }
      if (typeof paused === 'boolean') db.run('UPDATE runs SET paused=? WHERE id=?',Number(paused),run.id)
    })
    runs.event(run.id,'queue_updated','待处理消息已更新')
    queueMicrotask(runs.pump)
    return {ok:true}
  })
  app.post('/api/projects/:id/runs/:run/cancel', async request => {
    const {run} = ownedRun(request)
    runs.cancel(run.id)
    return {ok: true}
  })
  app.post('/api/projects/:id/runs/:run/retry', async request => {
    const {p,run} = ownedRun(request)
    return credits.once(request, () => {
      busy(p)
      if (!['failed','cancelled'].includes(run.state)) throw failure(409, '仅失败或取消的任务可以重试')
      generationReady(request.owner)
      if (run.race && (!config.race || credits.summary(request,p).plan !== 'pro')) throw failure(403,'赛马需要 Pro 套餐')
      const options = run.race ? {race:run.race,lane:run.lane,base:run.base} : {}
      return {runId:runs.enqueue(p,run.kind,run.prompt,{...options,request,style:run.output_style})}
    })
  })
  app.get('/api/projects/:id/runs/:run/events', async (request, reply) => {
    const {run} = ownedRun(request)
    let cursor = Math.max(0, Number(request.headers['last-event-id'] ?? request.query.after) || 0)
    reply.hijack()
    reply.raw.writeHead(200, {...reply.getHeaders(), 'Content-Type': 'text/event-stream', 'Cache-Control':'no-cache, no-transform', 'X-Accel-Buffering': 'no'})
    const close = () => { clearInterval(ping); runs.bus.off(run.id, flush) }
    const allowed = () => {
      const row = db.get('SELECT * FROM projects WHERE id=?', run.project)
      const validSession = !request.account || db.get('SELECT id FROM sessions WHERE id=? AND expires>?', request.session, Date.now())
      if (validSession && row && projectRole(db,row,actor(request))) return true
      close()
      reply.raw.end()
      return false
    }
    const flush = () => {
      if (!allowed()) return
      for (const ev of db.all('SELECT * FROM events WHERE run=? AND id>? ORDER BY id', run.id, cursor)) {
        cursor = ev.id
        reply.raw.write(`id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`)
      }
      if (!active(runs.get(run.id).state)) {
        reply.raw.write('event: complete\ndata: {}\n\n')
        close()
        reply.raw.end()
      }
    }
    const ping = setInterval(() => {
      if (allowed()) reply.raw.write(': keepalive\n\n')
    }, 5000)
    runs.bus.on(run.id, flush)
    reply.raw.on('close', close)
    flush()
  })

  for (const plugin of plugins) plugin(app, {
    db, runs, project, getVersion, busy, makeProject, message: runs.message, generationReady, config, credits
  })

  if (config.webRoot) {
    await app.register(fastifyStatic, {root: config.webRoot, wildcard: false})
    app.get('/projects/:id', (_request, reply) => reply.sendFile('index.html'))
    app.get('/app-view', (_request, reply) => reply.header('Content-Security-Policy',"frame-ancestors 'none'").sendFile('index.html'))
    for (const path of ['/profile/:id','/game','/slides','/my-projects','/resources','/discover','/templates',...catalog.map(item => '/discover/'+item.id)]) {
      app.get(path, (_request,reply) => reply.sendFile('index.html'))
    }
    app.get('/settings', (_request, reply) => reply.sendFile('index.html'))
  }
  app.addHook('onClose', async () => { await runs.close(); db.close() })
  return {app, artifact: createArtifacts(db, runs, config, preview), db}
}
