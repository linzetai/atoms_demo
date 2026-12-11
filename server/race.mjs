import {uuid} from './runs.mjs'
import {failure, input} from './http.mjs'

export function registerRace(app, {db, runs, project, getVersion, busy, generationReady, config}) {
  app.post('/api/projects/:id/race', async request => {
    if (!config.race) throw failure(409, '当前环境未开启赛马')
    const p = project(request)
    busy(p)
    generationReady(request.owner)
    const prompt = input(request.body?.prompt)
    const race = uuid()
    const ids = db.tx(() => ['A','B'].map(lane => runs.enqueue(p, 'build', prompt, {race, lane, say: lane === 'A'})))
    return {id: race, runs: ids}
  })
  app.post('/api/projects/:id/race/select', async request => {
    const p = project(request)
    const v = getVersion(p, request.body?.version)
    if (!v.race || v.parent !== p.draft) throw failure(409, '该候选的起点已发生变化')
    db.tx(() => {
      db.run('UPDATE projects SET draft=? WHERE id=?', v.id, p.id)
      runs.message(p.id, 'system', '已选用 ' + v.label)
    })
    return {id: v.id}
  })

}
