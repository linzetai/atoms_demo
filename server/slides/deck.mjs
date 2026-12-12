import {cp, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {layoutSlide} from './layout.mjs'
import pptxgen from 'pptxgenjs'
import themes from './themes.json' with {type:'json'}

export const ratios=['16:9','4:3','1:1','3:4','9:16']
const limits={'1 - 10':[1,10],'10 - 20':[10,20],'20 - 30':[20,30],'30+':[31,48]}
export function slideTheme(id) {
  if(typeof id==='string' && id.startsWith('{')) {
    try {return slideTheme(JSON.parse(id))} catch {return undefined}
  }
  if(id && typeof id==='object' && Object.hasOwn(id,'theme')) {
    if(!ratios.includes(id.ratio) || !Object.hasOwn(limits,id.range) || id.theme?.theme) return undefined
    const base=slideTheme(id.theme)
    return base ? {...base,ratio:id.ratio,range:id.range} : undefined
  }
  if(id && typeof id==='object' && typeof id.id==='string' && /^custom-[a-f0-9-]{36}$/.test(id.id) &&
    [id.bg,id.ink,id.accent].every(v=>typeof v==='string' && /^[a-f0-9]{6}$/i.test(v)) && typeof id.name==='string' && id.name.trim()) {
    const name=id.name.trim().slice(0,64)
    return {id:id.id,name,label:name,style:'editorial',bg:id.bg,ink:id.ink,accent:id.accent}
  }
  return themes.find(theme=>theme.id===id)
}

export function deckIssue(raw,range,target) {
  if(!Array.isArray(raw?.slides) || raw.slides.length<range[0] || raw.slides.length>range[1] || (target && raw.slides.length!==target)) {
    return '演示页数与指定范围不符，请按页数要求重新输出。'
  }
  for(const [index,slide] of raw.slides.entries()) {
    if(!Array.isArray(slide?.points) || slide.points.length>4) return '第 '+(index+1)+' 页需要提供零至四条要点。'
    const count=String(slide.title).match(/([一二三四五六七八九]|[1-9])(?:步走|个环节|个步骤|段节奏)/)?.[1]
    if(count && slide.points.length && (Number(count)||'一二三四五六七八九'.indexOf(count)+1)!==slide.points.length) {
      return '第 '+(index+1)+' 页标题声称的步骤数与可见要点数不一致，请补全要点或修改标题。'
    }
  }
  return ''
}

function validateDeck(raw) {
  const text=(v,max)=>typeof v==='string' ? v.trim().slice(0,max) : ''
  if (!Array.isArray(raw?.slides) || !raw.slides.length || raw.slides.length>48) throw Error('幻灯片页数不正确，请重试')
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
  const range=theme.range ? limits[theme.range] : [1,48]
  const explicit=Number(run.prompt.match(/(\d+)\s*(?:页|slides?\b)/i)?.[1]||0)
  const target=explicit?Math.max(range[0],Math.min(range[1],explicit)):null
  const ratio=theme.ratio || ratios.find(v=>run.prompt.replaceAll('：',':').includes(v)) || (old && JSON.parse(old).ratio) || '16:9'
  let raw
  if(config.fixture) {
    const count=target ?? Math.max(4,range[0])
    raw={title:'社区读书会',slides:Array.from({length:count},(_,i)=>({title:['社区读书会','活动流程','时间安排','报名方式'][i%4],kicker:'READING CLUB',body:'围绕共同阅读的书目，分享一个问题与一段摘录。',points:i?['选一本书','提出问题','分享发现']:[]}))}
  } else {
    emit('model','连接 '+config.modelId)
    let correction=''
    for(let attempt=0;attempt<2;attempt++){
      const response=await fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{method:'POST',signal,
        headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},body:JSON.stringify({
          model:config.modelId,response_format:{type:'json_object'},max_tokens:range[0]>20 || (target??0)>20 ? 16000 : 6500,
          messages:[{role:'system',content:'你是演示文稿设计师。根据需求为演示撰写可直接投影的完整逐页内容，使用用户的语言。返回 JSON 对象 {title,slides:[{layout,kicker,title,body,points:[字符串]}]}。遵守指定页数（支持1至48页），未指定时按主题选择4至8页。为每页指定匹配的 layout：cover、agenda、timeline、grid 或 closing。封面和结尾可用空 points。首尾页各有明确目的，中间每页只传达一个不同的观点，提供具体例子和行动。标题简练，body 最多85个中文字符，points 每页0至4条，标题提及几步或几个环节时，逐条列出相同数量的要点，每条最多30个中文字符。勿编造具体统计、费用或网址。按模板的设计语言选择版式：'+theme.style+'；模板：'+theme.name+'。画幅 '+ratio+'。'+(target?'必须恰好输出 '+target+' 页。':'允许页数 '+range.join(' 至 ')+'。')+correction},{role:'user',content:(old ? '基于当前演示进行修改：\n'+old+'\n' : '')+run.prompt}]
        })})
      if(!response.ok) throw Error('演示内容生成失败（'+response.status+'），请重试')
      const result=await response.json()
      const value=result.choices?.[0]?.message?.content
      try {raw=JSON.parse(value)} catch {throw Error('模型返回的演示结构无效，请重试')}
      correction=deckIssue(raw,range,target)
      if(!correction)break
      if(attempt===1)throw Error(correction+' 请重试')

    }
  }
  const deck={...validateDeck(raw),theme,ratio}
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
  const [a,b]=deck.ratio.split(':').map(Number)
  const width=a>=b?13.333:13.333*a/b,height=width*b/a
  pptx.defineLayout({name:'DECK',width,height})
  pptx.layout='DECK'
  pptx.title=deck.title
  pptx.author='Forma'
  const {theme}=deck
  for(const index of deck.slides.keys()) {
    const page=pptx.addSlide()
    page.background={color:theme.bg}
    for(const item of layoutSlide(deck,index)) {
      const box={x:item.x*width/100,y:item.y*height/100,w:item.w*width/100,h:item.h*height/100}
      if(item.type==='shape') {
        page.addShape(item.round?pptx.ShapeType.ellipse:pptx.ShapeType.rect,{...box,rectRadius:0,line:{transparency:100},fill:{color:item.fill}})
      } else {
        page.addText(item.value,{...box,fontFace:'Microsoft YaHei',fontSize:item.size*width*.72,bold:item.role!=='body',color:item.color,margin:0,valign:'mid',fit:'shrink',breakLine:false})
      }
    }
  }
  await pptx.writeFile({fileName:join(out,'presentation.pptx')})
}
