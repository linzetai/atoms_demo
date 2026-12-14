import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto'
import {failure} from './http.mjs'

export function providerStore(db,config){
  db.run('CREATE TABLE IF NOT EXISTS sdk_admins(account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,created INTEGER NOT NULL)')
  db.run('CREATE TABLE IF NOT EXISTS sdk_origins(origin TEXT PRIMARY KEY)')
  db.run('CREATE TABLE IF NOT EXISTS sdk_providers(id TEXT PRIMARY KEY,name TEXT NOT NULL,endpoint TEXT NOT NULL,secret TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL)')
  const isAdmin=request=>!!request.account&&!!db.get('SELECT 1 FROM sdk_admins WHERE account=?',request.account.id)
  const master=Buffer.from(config.providerKey??'','base64')
  function decrypt(row){
    const bytes=Buffer.from(row.secret,'base64')
    const decipher=createDecipheriv('aes-256-gcm',master,bytes.subarray(0,12))
    decipher.setAuthTag(bytes.subarray(12,28))
    decipher.setAAD(Buffer.from(row.id+'|'+row.endpoint))
    return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString()
  }
  function connect(id){
    const row=db.get('SELECT * FROM sdk_providers WHERE id=?',id)
    if(!row&&id==='primary')return {name:'默认供应商',baseUrl:config.baseUrl,apiKey:config.apiKey}
    if(!row||!db.get('SELECT 1 FROM sdk_origins WHERE origin=?',new URL(row.endpoint).origin))
      throw failure(409,'模型供应商未启用')
    return {name:row.name,baseUrl:row.endpoint,apiKey:decrypt(row)}
  }
  function list(){
    const rows=db.all('SELECT id,name,endpoint FROM sdk_providers ORDER BY created')
    if(!rows.some(v=>v.id==='primary')&&config.apiKey)rows.unshift({id:'primary',name:'默认供应商',endpoint:config.baseUrl})
    return rows.map(row=>{
      let ready=false
      try{ready=!!connect(row.id).apiKey}catch{ready=false}
      return {...row,ready}
    })
  }
  const origins=()=>db.all('SELECT origin FROM sdk_origins').map(v=>v.origin)
  function add({name,endpoint,apiKey},actor,id=randomUUID()){
    if(master.length!==32)throw failure(409,'请先配置供应商加密主密钥')
    let url
    try{url=new URL(endpoint)}catch{throw failure(400,'供应商地址无效')}
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!origins().includes(url.origin))
      throw failure(400,'请使用平台已授权的 HTTPS 服务地址')
    if(typeof name!=='string'||!name.trim()||name.length>48||typeof apiKey!=='string'||!/^[!-~]{5,1000}$/.test(apiKey))
      throw failure(400,'请检查供应商名称与凭据')
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',master,iv)
    cipher.setAAD(Buffer.from(id+'|'+url.href))
    const data=Buffer.concat([cipher.update(apiKey),cipher.final()])
    const secret=Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
    db.run('INSERT INTO sdk_providers VALUES(?,?,?,?,?,?)',id,name.trim(),url.href,secret,actor,Date.now())
    return {id}
  }
  return {connect,add,list,isAdmin,origins}
}
