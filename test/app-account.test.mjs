import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'

test('AI 仅结算成功调用，访客额度、个人积分与云端记录相互隔离',async t=>{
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
