import {cp, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {layoutSlide} from './layout.mjs'
import pptxgen from 'pptxgenjs'
import themes from './themes.json' with {type:'json'}

export function slideTheme(id) {
  if(typeof id==='string' && id.startsWith('{')) {
    try {return slideTheme(JSON.parse(id))} catch {return undefined}
  }
  if(id && typeof id==='object' && typeof id.id==='string' && /^custom-[a-f0-9-]{36}$/.test(id.id) &&
    [id.bg,id.ink,id.accent].every(v=>typeof v==='string' && /^[a-f0-9]{6}$/i.test(v)) && typeof id.name==='string' && id.name.trim()) {
    const name=id.name.trim().slice(0,64)
    return {id:id.id,name,label:name,style:'editorial',bg:id.bg,ink:id.ink,accent:id.accent}
  }
  return themes.find(theme=>theme.id===id)
}

function validateDeck(raw) {
  const text=(v,max)=>typeof v==='string' ? v.trim().slice(0,max) : ''
  if (!Array.isArray(raw?.slides) || !raw.slides.length || raw.slides.length>30) throw Error('幻灯片页数不正确，请重试')
  const slides=raw.slides.map((s,index)=>{
    const title=text(s?.title,72), body=text(s?.body,210)
    if (!title) throw Error('幻灯片缺少页标题，请重试')
    return {title,body,layout:['cover','agenda','timeline','grid','closing'].includes(s.layout)?s.layout:['cover','agenda','timeline','grid'][index%4],kicker:text(s.kicker,48),points:Array.isArray(s.points)?s.points.map(v=>text(v,90)).filter(Boolean).slice(0,4):[]}
  })
  return {title:text(raw.title,80)||slides[0].title, slides}
}

export async function createDeck({config,run,dir,signal,emit,theme}) {
  const old=run.base ? await readFile(join(dir,'src/deck.json'),'utf8').catch(()=>null) : null
  emit('tool','整理演示大纲与所选模板')
  let raw
  if(config.fixture) {
    const count=Math.max(1,Math.min(30,Number(run.prompt.match(/(\d+)\s*页/)?.[1] ?? 4)))
    raw={title:'社区读书会',slides:Array.from({length:count},(_,i)=>({title:['社区读书会','活动流程','时间安排','报名方式'][i%4],kicker:'READING CLUB',body:'围绕共同阅读的书目，分享一个问题与一段摘录。',points:i?['选一本书','提出问题','分享发现']:[]}))}
  } else {
    emit('model','连接 '+config.modelId)
    const response=await fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{method:'POST',signal,
      headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},body:JSON.stringify({
        model:config.modelId,response_format:{type:'json_object'},max_tokens:6000,
        messages:[{role:'system',content:'你是演示文稿设计师。根据需求为演示撰写可直接投影的完整逐页内容，使用用户的语言。返回 JSON 对象 {title,slides:[{layout,kicker,title,body,points:[字符串]}]}。遵守指定页数（支持1至30页），未指定时按主题选择4至8页。为每页指定匹配的 layout：cover、agenda、timeline、grid 或 closing。封面和结尾可用空 points。首尾页各有明确目的，中间每页只传达一个不同的观点，提供具体例子和行动。标题简练，body 最多85个中文字符，points 每页0至3条，每条最多30个中文字符。勿编造具体统计、费用或网址。模板：'+theme.name},{role:'user',content:(old ? '基于当前演示进行修改：\n'+old+'\n' : '')+run.prompt}]
      })})
    if(!response.ok) throw Error('演示内容生成失败（'+response.status+'），请重试')
    const result=await response.json()
    const value=result.choices?.[0]?.message?.content
    try {raw=JSON.parse(value)} catch {throw Error('模型返回的演示结构无效，请重试')}
  }
  const deck={...validateDeck(raw),theme}
  const file=JSON.stringify(deck,null,2)
  await writeFile(join(dir,'src/deck.json'),file)
  emit('source','src/deck.json\n'+file.slice(0,6000))
  await cp(new URL('./viewer.jsx',import.meta.url),join(dir,'src/main.jsx'))
  await cp(new URL('./layout.mjs',import.meta.url),join(dir,'src/layout.js'))
  await cp(new URL('./viewer.css',import.meta.url),join(dir,'src/slides.css'))
  await writeFile(join(dir,'app.json'),JSON.stringify({presentationTitle:deck.title,routes:deck.slides.map((s,i)=>({label:s.title,path:'#/slide/'+(i+1)}))}))
  return deck
}

export async function exportDeck(deck,out) {
  const pptx=new pptxgen()
  pptx.layout='LAYOUT_WIDE'
  pptx.title=deck.title
  pptx.author='Forma'
  const {theme}=deck
  for(const index of deck.slides.keys()) {
    const page=pptx.addSlide()
    page.background={color:theme.bg}
    for(const item of layoutSlide(deck,index)) {
      const box={x:item.x*13.333/100,y:item.y*7.5/100,w:item.w*13.333/100,h:item.h*7.5/100}
      if(item.type==='shape') {
        page.addShape(item.round?pptx.ShapeType.ellipse:pptx.ShapeType.rect,{...box,rectRadius:0,line:{transparency:100},fill:{color:item.fill}})
      } else {
        page.addText(item.value,{...box,fontFace:'Microsoft YaHei',fontSize:item.size*9.6,bold:item.role!=='body',color:item.color,margin:0,valign:'mid',fit:'shrink',breakLine:false})
      }
    }
  }
  await pptx.writeFile({fileName:join(out,'presentation.pptx')})
}
