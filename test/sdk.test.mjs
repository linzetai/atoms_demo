import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'
import {measure} from '../server/model-catalog.mjs'

test('cache counts are exclusive across provider reports',()=>{
  const rates={input:20,output:30,read:1,write:40}
  const bill=measure({input_tokens:10,output_tokens:5,cache_read_input_tokens:4,cache_creation_input_tokens:6},rates)
  assert.equal(bill.micros,594)
  assert.deepEqual(bill,measure({prompt_tokens:20,completion_tokens:5,prompt_tokens_details:{cached_tokens:4,cache_write_tokens:6}},rates))
  assert.equal(measure({prompt_tokens:3,completion_tokens:1,prompt_cache_hit_tokens:4},rates),null)
})

test('catalog rights, quote binding, paid, free, developer ledger, earnings conversion and budget',async t=>{
  const root=await mkdtemp(join(tmpdir(),'forma-sdk-'))
  const origin='http://localhost:3400'
  const {app,db,artifact}=await createPlatform({root,fixture:true,platformOrigin:origin,artifactOrigin:'http://localhost:3401',
    providerKey:randomBytes(32).toString('base64'),apiKey:'test-only',modelId:'example'},{
    async build(dir,out){await mkdir(out,{recursive:true});await writeFile(join(out,'index.html'),'<head></head>')},
    appRuntime:{async run({input,model}){
      const text=await model([{role:'user',content:'test'}])
      if(input.fail)throw Error('fail')
      return {text}
    }}
  },[registerPublishing])
  t.after(async()=>{await app.close();await artifact.close();await rm(root,{recursive:true,force:true})})
  const guest=(await app.inject('/api/home')).headers['set-cookie'].split(';')[0]
  const call=async (cookie,url,data,key)=>app.inject({url:'/api/'+url,method:data?'POST':'GET',payload:data,headers:{cookie,origin,...key&&{'idempotency-key':key}}})
  const register=async display=>{
    const r=await call(guest,'session/register',{email:display+'@example.org',display,password:'demo-test-account'})
    return guest+'; forma_session='+r.cookies.find(c=>c.name==='forma_session').value
  }
  const owner=await register('creator'),user=await register('reader')
  const account=(await call(owner,'home')).json().account.id
  db.run('INSERT INTO sdk_admins VALUES(?,?)',account,Date.now())
  assert.equal((await call(user,'admin/models')).statusCode,403)
  assert.equal((await call(guest,'admin/models',{})).statusCode,403)
  const endpoint='https://example.org/v1'
  const connection={name:'test',endpoint,apiKey:'test-provider-key'}
  assert.equal((await call(owner,'admin/providers',connection)).statusCode,400)
  db.run("INSERT INTO sdk_origins VALUES('https://example.org')")
  const provider=(await call(owner,'admin/providers',connection)).json().id
  assert.ok(provider)
  assert.equal((await call(owner,'admin/models')).body.includes(connection.apiKey),false)
  assert.equal(db.get('SELECT secret FROM sdk_providers WHERE id=?',provider).secret.includes(connection.apiKey),false)
  const config={revision:0,enabled:true,conversion:10,markup:25,share:70,defaultId:'main',legacyPrice:1,guestDaily:1,dailyLimit:1,
    models:[{id:'main',model:'test-model',enabled:true,provider,input:2,output:4,read:.4,write:2}]}
  assert.equal((await call(owner,'admin/models',config)).statusCode,200)
  assert.equal((await call(owner,'admin/models',config)).statusCode,409)
  const files=Object.entries({'index.html':'<head></head>','backend/index.mjs':'export const handlers={read:()=>1}',
    'app.json':JSON.stringify({collections:{notes:{mode:'account',fields:{note:'string'}}},backend:{model:true,actions:['read'],metered:['read']}})}).map(([path,text])=>({path,content:Buffer.from(text).toString('base64')}))
  const {id}=(await call(owner,'projects/import',{title:'test',files})).json()
  const {url}=(await call(owner,'projects/'+id+'/publish',{})).json()
  const endpointPath='app-account'+new URL(url).pathname.slice(0,-1)
  const sdk='projects/'+id+'/sdk'
  const quote=async (cookie,input={})=>call(cookie,endpointPath,{action:'quote',operation:'read',input})
  const invoke=async (cookie,token,input={})=>call(cookie,endpointPath,{action:'invoke',operation:'read',input,token})
  const run=async (cookie,input={})=>invoke(cookie,(await quote(cookie,input)).json().token,input)
  const settings={model:'main',accepted:true,updated:0,enabled:true,dailyLimit:1,guestDaily:0,prices:{read:2},revision:1}
  assert.equal((await quote(user)).statusCode,409)
  assert.equal((await call(user,sdk,settings)).statusCode,404)
  const save=async patch=>{
    const result=await call(owner,sdk,{...settings,...patch})
    assert.equal(result.statusCode,200,result.body)
    settings.updated=result.json().updated
  }
  assert.equal((await call(owner,sdk,{...settings,networkDaily:-1})).statusCode,400)
  assert.equal((await call(owner,sdk,{...settings,networkDaily:1.5})).statusCode,400)
  await save({networkDaily:2})
  assert.equal((await call(owner,sdk)).json().settings.networkDaily,2)
  assert.equal((await quote(guest)).statusCode,401)
  const access=(capability,enabled)=>call(owner,sdk+'/access',{capability,enabled})
  assert.equal((await access('function/read',false)).statusCode,200)
  assert.equal((await quote(user)).statusCode,409)
  assert.equal((await access('function/read',true)).statusCode,200)
  const note=()=>call(user,endpointPath.replace('app-account','app-data'),{collection:'notes',action:'create',key:'note-0001',fields:{note:'hello'}})
  assert.equal((await access('write/notes',false)).statusCode,200)
  assert.equal((await note()).statusCode,409)
  assert.equal((await access('write/notes',true)).statusCode,200)
  assert.equal((await note()).statusCode,200)
  const stale=(await quote(user)).json().token
  await save({guestDaily:1})
  assert.equal((await call(guest,endpointPath,{action:'status'})).json().networkDaily,2)
  assert.equal((await invoke(user,stale)).statusCode,409)
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(url.href,endpoint+'/chat/completions')
    assert.equal(options.headers.authorization,'Bearer '+connection.apiKey)
    assert.equal(JSON.parse(options.body).model,'test-model')
    return Response.json({choices:[{message:{content:'ok'}}],usage:{prompt_tokens:100,completion_tokens:50,prompt_cache_hit_tokens:50}})
  })
  const balance=async cookie=>(await call(cookie,'credits')).json().available
  const initial=await balance(owner),start=await balance(user)
  assert.equal((await run(user,{fail:true})).statusCode,424)
  assert.equal(await balance(owner),initial)
  assert.equal((await run(user)).statusCode,200)
  assert.equal(await balance(user),start-2)
  assert.equal(await balance(owner),initial-.004)
  assert.equal((await call(owner,'credits/earnings')).json().available,140)
  for(let i=0;i<2;i++)assert.equal((await call(owner,'credits/earnings/convert',{amount:1},'example-mutation')).statusCode,200)
  assert.equal((await call(owner,'credits/earnings')).json().available,40)
  await save({prices:{read:0},guestDaily:1})
  assert.equal((await run(user)).statusCode,200)
  assert.equal((await run(guest)).statusCode,200)
  assert.equal((await quote(guest)).statusCode,401)
  assert.equal(await balance(user),start-2)
  assert.equal((await call(owner,'credits/earnings')).json().remaining,.992)
  assert.equal((await call(owner,sdk)).json().spent,.012)
  await save({dailyLimit:.01})
  assert.equal((await run(user)).statusCode,429)
  assert.equal(await balance(user),start-2)
  await save({enabled:false})
  assert.equal((await quote(user)).statusCode,409)
})
