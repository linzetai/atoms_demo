import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'
import {clientAddress} from '../server/guest-policy.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'forma-account-app-'))
  const origin = 'http://localhost:3400'
  const {app,artifact,db} = await createPlatform({root,fixture:true,platformOrigin:origin,artifactOrigin:'http://localhost:3401'},{
    async build(dir,out){await mkdir(out,{recursive:true});await writeFile(join(out,'index.html'),'<head></head>')},
    appRuntime:{async run({input,model}){
      if (input.fail) throw new Error('test')
      if (input.fake) return {text:'no model'}
      return {text:await model([])}
    }},
    appModel:async()=> 'ok'
  },[registerPublishing])
  t.after(async()=>{await app.close();await artifact.close();await rm(root,{recursive:true,force:true})})
  db.run('INSERT INTO model_catalog(actor,created,document) VALUES(?,?,?)','fixture',Date.now(),
    JSON.stringify({enabled:false,share:0,conversion:0,markup:0,guestDaily:1,legacyPrice:1,defaultId:'mock',
      models:[{id:'mock',model:'mock',provider:'primary',enabled:true,input:0,output:0,read:0,write:0}]}))
  const guest = (await app.inject('/api/home')).headers['set-cookie'].split(';')[0]
  const post=(url,payload,cookie=guest)=>app.inject({method:'POST',url:'/api/'+url,payload,headers:{origin,cookie}})
  const files=Object.entries({
    'index.html':'<head></head>','backend/index.mjs':'export const handlers={read:()=>1}',
    'app.json':JSON.stringify({collections:{notes:{mode:'account',fields:{note:'string'}}},backend:{model:true,actions:['read'],metered:['read']}})
  }).map(([path,text])=>({path,content:Buffer.from(text).toString('base64')}))
  const {id}=(await post('projects/import',{title:'test',files})).json()
  const {url}=(await post('projects/'+id+'/publish',{})).json()
  const base = new URL(url).pathname
  const account = (payload,cookie)=>post('app-account'+base.slice(0,-1),payload,cookie)
  const note = (payload,cookie)=>post('app-data'+base.slice(0,-1),{collection:'notes',...payload},cookie)
  const quote = (input,cookie)=>account({action:'quote',operation:'read',input},cookie)
  const invoke = (token,input,cookie)=>account({action:'invoke',token,operation:'read',input},cookie)
  return {app,artifact,db,origin,guest,post,base,id,account,note,quote,invoke}
}

test('AI 仅结算成功调用，访客额度、个人积分与云端记录相互隔离',async t=>{
  const {app,artifact,guest,post,base,account,note,quote,invoke}=await fixture(t)
  assert.equal((await artifact.inject({url:base+'_backend/read',method:'POST',payload:{input:{}}})).statusCode,403)
  assert.equal((await note({action:'list'})).statusCode,401)
  assert.equal((await account({action:'status'})).json().freeRemaining,1)
  for(const input of [{fail:true},{fake:true}]) {
    const {token}=(await quote(input)).json()
    assert.equal((await invoke(token,input)).statusCode,424)
  }
  const tokens=await Promise.all([quote({}),quote({})])
  const answers=await Promise.all(tokens.map(q=>invoke(q.json().token,{})))
  assert.deepEqual(answers.map(a=>a.statusCode).sort(),[200,429])
  assert.equal((await quote({})).statusCode,401)
  const register=async name=>{
    const res=await post('session/register',{display:name,email:name+'@example.com',password:'safe-example-1234'})
    return guest+'; '+res.cookies.find(c=>c.name==='forma_session').name+'='+res.cookies.find(c=>c.name==='forma_session').value
  }
  const user=await register('one')
  const second=await register('two')
  const status=async()=> (await account({action:'status'},user)).json()
  const start=await status()
  assert.equal(start.loggedIn,true)
  assert.equal(start.cost,1)
  const {token}=(await quote({},user)).json()
  assert.equal((await invoke(token,{},second)).statusCode,409)
  assert.equal((await invoke(token,{},user)).statusCode,200)
  assert.equal((await invoke(token,{},user)).statusCode,409)
  assert.equal((await invoke((await quote({fail:true},user)).json().token,{fail:true},user)).statusCode,424)
  assert.equal((await status()).available,start.available-1)
  const ledger=(await app.inject({url:'/api/credits/usage',headers:{cookie:user}})).json()
  assert.deepEqual(ledger.map(row=>[row.kind,row.amount,row.state]).sort(),[['app_ai',1,'charged'],['app_ai',1,'released']])
  assert.equal((await note({action:'create',key:'test-record-123',fields:{note:'personal'}},user)).statusCode,200)
  assert.equal((await note({action:'list'},user)).json()[0].note,'personal')
  assert.deepEqual((await note({action:'list'},second)).json(),[])
})

test('only use the last hop from the local HTTPS reverse proxy and normalize IPv6',()=>{
  const ip=(remoteAddress,forwarded,platformOrigin='https://example.org')=>clientAddress({
    raw:{socket:{remoteAddress}},headers:{'x-forwarded-for':forwarded}
  },{platformOrigin})
  assert.equal(ip('203.0.113.1','192.0.2.1'),'203.0.113.1')
  assert.equal(ip('127.0.0.1','192.0.2.1, 203.0.113.1'),'203.0.113.1')
  assert.equal(ip('127.0.0.1','192.0.2.1','http://localhost'),'127.0.0.1')
  assert.equal(ip('::1','2001:db8:0:0::1'),'2001:db8::1')
  assert.equal(ip('::ffff:127.0.0.1','::ffff:203.0.113.1'),'203.0.113.1')
  assert.equal(ip('::1','192.0.2.1, invalid'),'::1')
})

test('guest quota shares a public IP across browsers, reserves atomically and resets at Beijing midnight',async t=>{
  const {db,id,origin,app,base,guest}=await fixture(t)
  db.run('INSERT INTO app_guest_limits VALUES(?,?)',id,1)
  const nextBrowser=async()=>(await app.inject('/api/home')).headers['set-cookie'].split(';')[0]
  const second=await nextBrowser(), third=await nextBrowser()
  const addr='203.0.113.2', other='203.0.113.3'
  const send=(cookie,remoteAddress,action,token,input={})=>app.inject({
    url:'/api/app-account'+base.slice(0,-1),payload:{action,operation:'read',token,input},method:'POST',
    remoteAddress,headers:{cookie,origin,'x-forwarded-for':cookie===guest?'192.0.2.5':'192.0.2.6'}
  })
  const status=async (cookie,ip)=>(await send(cookie,ip,'status')).json()
  const quote=async (cookie,ip,input)=>(await send(cookie,ip,'quote',undefined,input)).json().token
  const late=Date.parse('2026-01-01T15:59:59Z')
  const now=t.mock.method(Date,'now',()=>late)
  const fail={fail:true}
  assert.equal((await send(guest,addr,'invoke',await quote(guest,addr,fail),fail)).statusCode,424)
  const tickets=await Promise.all([quote(guest,addr),quote(second,addr)])
  assert.ok(tickets.every(Boolean))
  assert.equal((await send(guest,other,'invoke',tickets[0])).statusCode,409)
  const replies=await Promise.all([guest,second].map((cookie,i)=>send(cookie,addr,'invoke',tickets[i])))
  assert.deepEqual(replies.map(r=>r.statusCode).sort(),[200,429])
  const winner=[guest,second][replies.findIndex(r=>r.statusCode===200)]
  const record=db.get('SELECT * FROM app_free_uses')
  assert.match(record.network,/^[a-f0-9]{64}$/)
  assert.equal(JSON.stringify(record).includes(addr),false)
  assert.equal((await status(third,addr)).freeRemaining,0)
  assert.match((await status(third,addr)).guestReason,/公网 IP/)
  assert.equal((await send(third,addr,'quote')).statusCode,401)
  assert.equal((await status(winner,other)).freeRemaining,0)
  assert.equal((await status(third,other)).freeRemaining,1)
  now.mock.mockImplementation(()=>late+1000)
  assert.equal((await status(winner,addr)).freeRemaining,1)
  assert.equal((await send(winner,addr,'invoke',await quote(winner,addr))).statusCode,200)
  assert.notEqual(db.get('SELECT network FROM app_free_uses ORDER BY day DESC').network,record.network)
  assert.equal(db.get('SELECT count(*) AS n FROM app_guest_keys').n,1)
})

test('switch preserves the old session on failure and rejects stale app writes, quotes and logout',async t=>{
  const {app,post,guest,note,account}=await fixture(t)
  const profile=name=>({email:name+'@example.test',display:'reader',password:'correct-passphrase'})
  const cookies=result=>guest+'; forma_session='+result.cookies.find(c=>c.name==='forma_session').value
  const signup=await post('session/register',profile('alice'))
  const first=cookies(signup)
  const {sessionScope}=signup.json()
  assert.ok(sessionScope)
  const view=async cookie=>(await app.inject({url:'/api/app-view',headers:{cookie}})).json().sessionScope
  assert.equal(await view(first),sessionScope)
  await post('session/register',profile('bob'))
  const bad=await post('session/login',{...profile('bob'),sessionScope,password:'wrong-passphrase'},first)
  assert.equal(bad.statusCode,401)
  assert.equal(await view(first),sessionScope)
  const fields={action:'create',key:'reading-original',fields:{note:'private'},sessionScope}
  assert.equal((await note(fields,first)).statusCode,200)
  const switched=await post('session/login',{...profile('bob'),sessionScope},first)
  const second=cookies(switched)
  const current=await view(second)
  assert.equal(await view(first),'guest')
  assert.equal(current,switched.json().sessionScope)
  assert.notEqual(current,sessionScope)
  assert.equal((await note(fields,second)).statusCode,412)
  assert.equal((await account({action:'quote',operation:'read',input:{},sessionScope},second)).statusCode,412)
  assert.equal((await post('session/logout',{sessionScope},second)).statusCode,412)
  assert.deepEqual((await note({action:'list',sessionScope:current},second)).json(),[])
  assert.equal((await post('session/logout',{sessionScope:current},second)).statusCode,200)
  assert.equal(await view(second),'guest')
  const again=cookies(await post('session/login',{...profile('alice'),sessionScope:'guest'}))
  assert.equal((await note({action:'list'},again)).json()[0].note,'private')
})
