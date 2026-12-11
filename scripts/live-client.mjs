import {setTimeout} from 'node:timers/promises'

export async function client(origin) {
  const headers = {origin}
  const cookies = new Map()
  const applyCookies = response => {
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]
      cookies.set(pair.split('=')[0],pair)
    }
    headers.cookie = [...cookies.values()].join('; ')
  }
  const home = await fetch(origin + '/api/home')
  applyCookies(home)
  let info = await home.json()
  const call = async (route, body) => {
    const reply = await fetch(origin + '/api' + route, {
      method: body ? 'POST' : 'GET',
      headers: {...headers, ...(body ? {'Content-Type':'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined
    })
    applyCookies(reply)
    const content = await reply.json()
    if (!reply.ok) throw new Error(content.error)
    return content
  }
  async function wait(project, id, {allowFailure = false} = {}) {
    const start = Date.now()
    const url = '/projects/' + project
    for (let tick=0; tick<200; tick++) {
      const state = await call(url)
      const run = state.runs.find(item => item.id === id)
      if (!['running','queued'].includes(run.state)) {
        const events = await fetch(origin + '/api' + url + '/runs/' + id + '/events', {headers})
        const activity = (await events.text()).split('\n').filter(line => line.startsWith('data: {"id"'))
          .map(line => JSON.parse(line.slice(6)))
        const evidence = {id, state:run.state, result:run.result, durationMs:Date.now()-start,
          tools:activity.filter(event => event.kind === 'tool').map(event => event.text),
          buildMs:activity.filter(event => event.kind === 'build').reduce((sum,event,index,list) =>
            index % 2 === 1 ? sum + event.created - list[index-1].created : sum, 0),
          queuedMs: (activity.find(event => event.kind === 'running')?.created ?? start) -
            (activity.find(event => event.kind === 'queued')?.created ?? start)}
        if (run.state !== 'succeeded' && !allowFailure) throw new Error(id + ' ' + run.error)
        return {state, evidence}
      }
      await setTimeout(1000)
    }
    throw new Error('运行超过等待时限 ' + id)
  }
  if (process.env.ATOMS_TEST_ACCOUNT === '1' || process.env.ATOMS_TEST_REDEEM_CODE) {
    await call('/session/register',{email:`qa-${crypto.randomUUID()}@forma.example`,display:'本机验收',password:crypto.randomUUID()})
    if (process.env.ATOMS_TEST_REDEEM_CODE) await call('/credits/redeem',{code:process.env.ATOMS_TEST_REDEEM_CODE})
    info = await call('/home')
  }
  return {call,wait,info}
}
