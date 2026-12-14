import {uuid} from './runs.mjs'
import {failure} from './http.mjs'

export function registerPublishing(app, {db, project, config, runs}) {
  app.post('/api/projects/:id/publish', async request => {
    const p = project(request, 'owner')
    if (!p.draft || !runs.hasPreview(runs.version(p.draft))) throw failure(409, '请先完成构建再发布')
    const slug = p.slug ?? uuid().slice(0, 18)
    db.run('UPDATE projects SET published=draft,slug=? WHERE id=?', slug, p.id)
    return {url: `${config.artifactOrigin}/apps/${slug}/`}
  })
  app.get('/api/projects/:id/records', async request => {
    const p = project(request, 'owner')
    return db.all('SELECT id,environment,collection,value,created FROM records WHERE project=? ORDER BY id DESC LIMIT 200', p.id)
      .map(row => ({...row, value: JSON.parse(row.value)}))
  })
}
