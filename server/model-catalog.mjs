import {providerStore} from './providers.mjs'
import {failure} from './http.mjs'

const fields=['input','output','read','write']
const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e8
const inRange=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max&&Math.round(x*1e6)/1e6===x
const clean=x=>typeof x==='string'&&/^[A-Za-z0-9_.:/-]{1,100}$/.test(x)
export const dayStart=(now=Date.now())=>Math.floor((now+28800000)/86400000)*86400000-28800000

// Adapters must distinguish inclusive prompt counts from additive cache counts.
export function measure(usage={},rates){
  const read=usage.prompt_cache_hit_tokens??usage.prompt_tokens_details?.cached_tokens??usage.cache_read_input_tokens??0
  const write=usage.cache_creation_input_tokens??usage.prompt_tokens_details?.cache_write_tokens??0
  const inclusive=usage.prompt_tokens!=null
  const input=inclusive?usage.prompt_tokens-read-write:usage.input_tokens
  const output=usage.completion_tokens??usage.output_tokens
  if(![input,output,read,write].every(valid))return null
  const counts={input,output,read,write}
  const raw=fields.reduce((sum,k)=>sum+BigInt(counts[k])*BigInt(Math.round(rates[k]*1e6)),0n)
  const micros=Number((raw+999999n)/1000000n)
  return {counts,micros,prompt:input+read+write,completion:output,total:input+read+write+output}
}
export function createCatalog(db,config){
  db.run(`CREATE TABLE IF NOT EXISTS model_catalog(revision INTEGER PRIMARY KEY, actor TEXT NOT NULL,
    created INTEGER NOT NULL, document TEXT NOT NULL)`)
  const providers=providerStore(db,config)
  const {isAdmin}=providers
  // A legacy installation can continue serving its existing model without financial settlement.
  const fallback={enabled:false,conversion:0,markup:0,share:0,defaultId:'primary',
    models:[{id:'primary',provider:'primary',model:config.modelId,enabled:true,input:0,output:0,read:0,write:0}]}
  const current=()=>{
    const row=db.get('SELECT * FROM model_catalog ORDER BY revision DESC LIMIT 1')
    return row?{...JSON.parse(row.document),revision:row.revision}:{...fallback,revision:0}
  }
  const list=c=>{
    const slots=providers.list()
    return c.models.filter(m=>m.enabled).map(m=>({
    id:m.id,model:m.model,provider:slots.find(p=>p.id===m.provider)?.name??'默认供应商',
    rates:Object.fromEntries(fields.map(key=>[key,Number((m[key]*c.conversion*(1+c.markup/100)).toFixed(6))]))
  }))
  }
  function resolve(project){
    const settings=db.get('SELECT * FROM app_settings WHERE project=?',project)
    const c=current()
    const id=settings?.model??c.defaultId
    const item=list(c).find(m=>m.id===id)
    if(!item||settings?.enabled===0)throw failure(409,'此应用的模型已暂停，请联系开发者更新应用配置')
    if(c.enabled&&!settings?.accepted)throw failure(409,'开发者尚未确认模型费用，请先在应用配置中设置预算')
    return {...item,...providers.connect(c.models.find(m=>m.id===id).provider),revision:c.revision,
      enabled:c.enabled,share:c.share,limit:settings?.dailyLimit}
  }
  function register(app){
    const authorize=request=>{
      if(!isAdmin(request))throw failure(403,'仅平台管理员可管理模型')
    }
    app.post('/api/admin/providers',async request=>{
      authorize(request)
      return providers.add(request.body??{},request.account.id)
    })
    app.get('/api/admin/models',async request=>{
      authorize(request)
      const history=db.all('SELECT revision,created,document FROM model_catalog ORDER BY revision DESC LIMIT 20')
      return {...current(),providers:providers.list(),origins:providers.origins(),
        history:history.map(({revision,created,document})=>({revision,created,...JSON.parse(document)}))}
    })
    app.post('/api/admin/models',async request=>{
      authorize(request)
      const {revision,enabled,conversion,markup,share,models,defaultId,guestDaily,dailyLimit,legacyPrice}=request.body??{}
      if(!Number.isInteger(guestDaily)||guestDaily<0||guestDaily>100||!inRange(dailyLimit,.01,10000)||
        !Number.isInteger(legacyPrice)||legacyPrice<0||legacyPrice>100||typeof enabled!=='boolean'||!inRange(conversion,.000001,10000)||!inRange(markup,0,1000)||
        !Number.isInteger(share)||share<0||share>100||!Array.isArray(models)||!models.length||models.length>40)
        throw failure(400,'请检查积分换算、加价、分成及模型数量')
      const ids=new Set()
      const slots=providers.list()
      const rows=models.map(m=>{
        if(!clean(m?.id)||ids.has(m.id)||!clean(m.model)||typeof m.provider!=='string'||!slots.some(p=>p.id===m.provider)||
           typeof m.enabled!=='boolean'||(m.enabled&&!slots.find(p=>p.id===m.provider).ready)||
           fields.some(k=>!inRange(m[k],0,100000)||m[k]*conversion*(1+markup/100)>1000000)||
           (enabled&&m.enabled&&(Math.min(m.input,m.output)*conversion*(1+markup/100)<.000001)))
          throw failure(400,'请检查模型标识、供应商凭据或价格。正式计费时输入和输出单价应为正数。')
        ids.add(m.id)
        const {id,provider,model,enabled:active,input,output,read,write}=m
        return {id,provider,model,enabled:active,input,output,read,write}
      })
      if(!rows.some(m=>m.enabled&&m.id===defaultId))throw failure(400,'请指定已启用的默认模型')
      const document=JSON.stringify({enabled,conversion,markup,share,defaultId,guestDaily,dailyLimit,legacyPrice,models:rows})
      return db.tx(()=>{
        if(current().revision!==revision)throw failure(409,'后台配置已更新，请刷新')
        db.run('INSERT INTO model_catalog(actor,created,document) VALUES(?,?,?)',request.account.id,Date.now(),document)
        return {revision:current().revision}
      })
    })
  }
  return {current,list,resolve,isAdmin,register}
}
