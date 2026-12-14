import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'
import {registerVersionRoutes} from '../server/versions.mjs'

test('npm 依赖、Vite 前端和原有 Express 接口可预览和发布',{skip:!process.env.FORMA_DOCKER_TEST},async t=>{
  const root = await mkdtemp(join(tmpdir(),'forma-node-'))
  const origin = 'http://localhost:3200'
  const {app,artifact} = await createPlatform({root,platformOrigin:origin,artifactOrigin:'http://localhost:3201'}, {},[registerPublishing,registerVersionRoutes])
  t.after(async()=>{await artifact.close();await app.close();await rm(root,{recursive:true,force:true})})
  const cookie=(await app.inject('/api/home')).headers['set-cookie'].split(';')[0]
  const call=async (url,payload)=>{
    const res=await app.inject({url,headers:{origin,cookie},payload,method:payload?'POST':'GET'})
    assert.equal(res.statusCode,200,res.body.slice(0,240))
    return res.json()
  }
  const files=Object.entries({
    'frontend/index.html':'<script type="module" src="./app.js"></script>',
    'frontend/package.json':JSON.stringify({dependencies:{dayjs:'1.11.13'}}),
    'frontend/app.js':'import dayjs from "dayjs";fetch("/api/time").then(r=>r.json()).then(data=>document.body.textContent=dayjs(data.time).format())',
    'backend/package.json':JSON.stringify({dependencies:{express:'4.21.2'},scripts:{postinstall:'exit 1',start:'node src/api.cjs'}}),
    'backend/src/api.cjs':'const express=require("express");const app=express();app.use(express.json());app.all("/api/time",(req,res)=>res.json({time:123,q:req.query.q,body:req.body}));app.listen(process.env.PORT)'
  }).map(([path,text])=>({path,content:Buffer.from(text).toString('base64')}))
  const {id,version}=await call('/api/projects/import',{title:'time',files})
  const project=await call('/api/projects/'+id)
  assert.ok(project.versions[0].previewUrl,project.messages[0].text)
  const lock=await readFile(join(root,'versions',version,'source','backend','package-lock.json'),'utf8')
  assert.ok(lock.includes('express'))
  const {url}=await call('/api/projects/'+id+'/publish',{})
  for(const base of [project.versions[0].previewUrl,url]){
    const path=new URL(base).pathname
    assert.equal((await artifact.inject(path+'backend/src/api.cjs')).statusCode,404)
    const res=await artifact.inject({method:'POST',url:path+'api/time?q=ok',payload:{n:7}})
    assert.equal(res.statusCode,200,res.body)
    assert.deepEqual(res.json(),{time:123,q:'ok',body:{n:7}})
  }
})
