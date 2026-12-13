import {uuid} from './runs.mjs'
import {failure, input} from './http.mjs'

export function registerRace(app, {db, runs, project, getVersion, busy, generationReady, config, credits}) {
  app.post('/api/projects/:id/race', async request => {
    if (!config.race) throw failure(409, '当前环境未开启赛马')
    const p = project(request)
    const prompt = input(request.body?.prompt)
    return credits.once(request, () => {
      busy(p)
      generationReady(request.owner)
      if (credits.summary(request,p).plan !== 'pro') throw failure(403,'赛马需要 Pro 套餐')
      const id = uuid()
      const ids = ['A','B'].map(lane => runs.enqueue(p,'build',prompt,{race:id,lane,say:lane === 'A',request}))
      return {id,runs:ids}
    })
  })
  app.post('/api/projects/:id/race/select', async request => {
    const p = project(request)
    const v = getVersion(p, request.body?.version)
    if (!v.race || v.parent !== p.draft) throw failure(409, '该候选的起点已发生变化')
    db.tx(() => {
      db.run('UPDATE projects SET draft=?,deck_style=? WHERE id=?', v.id,runs.versionStyle(v,p.deck_style),p.id)
      runs.message(p.id, 'system', '已选用 ' + v.label)
    })
    return {id: v.id}
  })

}
