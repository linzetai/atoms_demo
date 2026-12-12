import {randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {mkdir, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createBuilder, prepareSource} from './build.mjs'
import {projectRole} from './workspaces.mjs'
import {createDeck, exportDeck, slideTheme} from './slides/deck.mjs'
import {fixtureGenerate} from './fixture.mjs'
import {previewTarget} from './design.mjs'
import {createPiGenerator} from './pi.mjs'

export const uuid = () => randomUUID()
export const active = state => state === 'queued' || state === 'running'

export function projectTitle(prompt) {
  const first=prompt.split(/[。！？!?\n]/u).find(part=>part.trim())?.trim()||prompt
  return (first.replace(/^(?:请)?(?:做|开发|创建|制作)一个\s*/u,'')||first).slice(0,36)
}

export function createRuns(db, config, override, credits) {
  const {root, fixture} = config
  const workspaces = join(root, 'runs')
  const snapshots = join(root, 'versions')
  const bus = new EventEmitter().setMaxListeners(0)
  const tasks = new Map()
  const waiting = []
  const build = override.build ?? createBuilder({trusted: fixture, image: config.image})
  const generate = override.generate ?? (fixture ? fixtureGenerate : createPiGenerator(config))
  const event = (id, kind, text) => {
    db.run('INSERT INTO events(run, kind, text, created) VALUES(?,?,?,?)', id, kind, String(text).slice(0, 12000), Date.now())
    bus.emit(id)
  }
  const message = (project, role, text) => db.run(
    'INSERT INTO messages(project, role, text, created) VALUES(?,?,?,?)', project, role, text, Date.now()
  )
  const get = id => db.get('SELECT * FROM runs WHERE id=?', id)
  const sourceDir = id => join(snapshots, id, 'source')
  const distDir = id => join(snapshots, id, 'dist')
  const version = id => db.get('SELECT * FROM versions WHERE id=?', id)

  for (const abandoned of db.all("SELECT id FROM runs WHERE state IN ('queued','running')")) {
    db.tx(() => {
      db.run("UPDATE runs SET state='failed', error=? WHERE id=?", '服务重启，运行已中断', abandoned.id)
      credits.settle(abandoned.id,false)
      event(abandoned.id, 'failed', '服务重启，运行已中断')
    })
  }

  function enqueue(project, kind, prompt, {race = null, lane = null, say = true, base = project.draft, request, after = null} = {}) {
    const id = uuid()
    db.run("INSERT INTO runs(id, project, kind, prompt, base, state, created, race, lane, after_run) VALUES(?,?,?,?,?,'queued',?,?,?,?)",
      id, project.id, kind, prompt, base, Date.now(), race, lane, after)
    credits.reserve(request,project,kind,id)
    if (say) {
      const inserted = message(project.id, 'user', prompt)
      db.run('UPDATE runs SET input_message=? WHERE id=?',inserted.lastInsertRowid,id)
    }
    const target = previewTarget(request?.body?.viewport)
    if (target) event(id,'viewport',JSON.stringify(target))
    event(id, 'queued', '等待运行')
    waiting.push(id)
    queueMicrotask(pump)
    return id
  }

  function pump() {
    const limit = config.race ? 2 : 1
    while (tasks.size < limit && waiting.length) {
      const index = waiting.findIndex(id => {
        const next = get(id)
        if (!next || next.state !== 'queued') return true
        const previous = next.after_run && get(next.after_run)
        if (previous && (active(previous.state) || (next.paused && previous.state === 'succeeded'))) return false
        const current = tasks.values().next().value?.run
        return !current || (next.race && next.race === current.race)
      })
      if (index < 0) break
      const [id] = waiting.splice(index,1)
      const run = get(id)
      if (!run || !active(run.state)) continue
      const controller = new AbortController()
      const done = execute(run, controller.signal).finally(() => {
        tasks.delete(id)
        pump()
      })
      tasks.set(id, {controller, done, run})
    }
  }

  async function execute(run, requestedSignal) {
    const signal = AbortSignal.any([requestedSignal, AbortSignal.timeout(config.runTimeout ?? 180_000)])
    const dir = join(workspaces, run.id)
    const source = join(dir, 'source')
    const out = join(dir, 'dist')
    const emit = (kind, text) => event(run.id, kind, text)
    db.run("UPDATE runs SET state='running' WHERE id=?", run.id)
    emit('running', '开始' + (run.kind === 'plan' ? '规划' : '生成'))
    let snapshot
    try {
      if (run.after_run) {
        const p = db.get('SELECT * FROM projects WHERE id=?',run.project)
        const actor = db.get('SELECT actor FROM credit_uses WHERE id=?',run.id).actor
        const role = projectRole(db,p,p.workspace ? {account:actor} : {guest:actor})
        if (!role || role === 'viewer' || p.archived) throw new Error('项目已归档或编辑权限已变更')
        const previous = get(run.after_run)
        if (previous?.state !== 'succeeded' || previous.result !== p.draft) throw new Error('上一轮未生成当前草稿，请确认后重试')
        run.base = p.draft
        db.run('UPDATE runs SET base=? WHERE id=?',run.base,run.id)
      }
      await mkdir(dir, {recursive: true})
      await prepareSource(run.base ? sourceDir(version(run.base).source) : null, source)
      const history = db.all('SELECT role,text FROM messages WHERE project=? ORDER BY id DESC LIMIT 10', run.project)
        .reverse().map(item => ({...item, text: item.text.slice(0, 5000)}))
      const target = db.get("SELECT text FROM events WHERE run=? AND kind='viewport' LIMIT 1",run.id)
      const viewport = target ? JSON.parse(target.text) : null
      const theme=slideTheme(db.get('SELECT deck_style FROM projects WHERE id=?',run.project).deck_style)
      const deck=theme && run.kind==='build' ? await createDeck({config,run,dir:source,signal,emit,theme}) : null
      const note=deck ? '已完成《'+deck.title+'》，共 '+deck.slides.length+' 页。可逐页预览，也可下载可编辑的 PowerPoint 文件。'
        : (await generate({run, slideTheme:theme, viewport, dir: source, out, emit, signal, history, build})).slice(0, 12000)
      signal.throwIfAborted()
      if (run.kind === 'plan') {
        db.tx(() => {
          db.run("UPDATE runs SET state='succeeded', result=? WHERE id=?", note, run.id)
          credits.settle(run.id,true)
          message(run.project, 'plan', note)
        })
      } else {
        await build(source, out, signal, emit)
        if (deck) {emit('build','导出 PowerPoint 演示文稿');await exportDeck(deck,out)}
        signal.throwIfAborted()
        snapshot = join(snapshots, run.id)
        await mkdir(snapshots, {recursive: true})
        await rename(dir, snapshot)
        signal.throwIfAborted()
        db.tx(() => {
          db.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)', run.id, run.project, run.base, run.id,
            run.lane ? '候选 ' + run.lane : note.split('\n')[0].slice(0, 65), Date.now(), run.race)
          if(deck && !run.base && !run.race) {
            const first=db.get("SELECT text FROM messages WHERE project=? AND role='user' ORDER BY id LIMIT 1",run.project)?.text || run.prompt
            db.run('UPDATE projects SET title=? WHERE id=? AND title=? AND draft IS NULL',deck.title,run.project,projectTitle(first))
          }
          if (!run.race) db.run('UPDATE projects SET draft=? WHERE id=?', run.id, run.project)
          db.run("UPDATE runs SET state='succeeded', result=? WHERE id=?", run.id, run.id)
          credits.settle(run.id,true)
          message(run.project, 'agent', (run.lane ? '候选 ' + run.lane + '\n' : '') + note)
        })
        snapshot = undefined
      }
      emit('succeeded', run.kind === 'plan' ? '计划已生成' : '版本可预览')
    } catch (error) {
      if (snapshot) await rm(snapshot, {recursive: true, force: true})
      const state = requestedSignal.aborted ? 'cancelled' : 'failed'
      const reason = requestedSignal.aborted ? '已取消' : signal.aborted ? '运行超时' : String(error.message).slice(0, 4000)
      db.tx(() => {
        db.run('UPDATE runs SET state=?, error=? WHERE id=?', state, reason, run.id)
        credits.settle(run.id,false)
      })
      emit(state, reason)
    } finally {
      await rm(dir, {recursive: true, force: true})
    }
  }

  return {enqueue, get, event, bus, pump, message, version, sourceDir, distDir, build,
    cancel(id) {
      if (tasks.has(id)) tasks.get(id).controller.abort()
      else if (get(id)?.state === 'queued') {
        db.tx(() => {
          db.run("UPDATE runs SET state='cancelled', error='已取消' WHERE id=?", id)
          credits.settle(id,false)
        })
        event(id, 'cancelled', '已取消')
      }
    },
    async close() {
      waiting.length = 0
      for (const task of tasks.values()) task.controller.abort()
      await Promise.allSettled([...tasks.values()].map(task => task.done))
    }
  }
}
