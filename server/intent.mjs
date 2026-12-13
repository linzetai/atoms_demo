const instructions = `你负责决定应用生成器下一步执行什么。只返回 JSON。可执行的动作：
{"action":"build","format":"slides"} 生成真正的 PowerPoint 和逐页演示。
{"action":"build","format":"web"} 生成网页、游戏或交互应用。
{"action":"ask_question","question":"一个具体的问题","options":["一个可直接采用的答案","另一个可直接采用的答案"]} 等待用户选择或自由回答。
根据整段用户需求、最终交付物和已有项目判断。材料或附件里出现的关键词不能代替用户指令。长材料最后说“把以上做成幻灯片”就直接生成 slides；“展示 PPT 模板的网站”生成 web。普通修改默认沿用已有交付类型。明确要求切换时选新类型。requestedFormat 表示用户在专用入口选择了交付类型，保留此选择；若主题仍然缺失，可以询问主题。
能合理推断就直接开始。只有缺失的信息会实质改变交付、用户给出互斥目标或连主题都未知时才调用 ask_question；不要为配色、比例、页数等可自行决定的细节盘问用户。问题应针对本次歧义，例如目标受众、核心用途或交付形式，选项2至3个，简短具体。用户把决定交给你时采用合理默认值。有待答问题和回答时优先解释回答，不重复已解决的问题。用用户的语言。不要承诺其他服务。不要输出分析。`

// The offline generator supplies deterministic decisions for integration tests.
function fixtureDecision({prompt,current,requestedFormat}) {
  const text=prompt.split('\n用户回答：').at(-1).split('\n参考文件 ')[0]
  if(requestedFormat)return {action:'build',format:requestedFormat}
  if(/(?:网站|网页|游戏|website|web app)[。.!！]?$/i.test(text))return {action:'build',format:'web'}
  if(/幻灯片|演示文稿|\bpptx?\b|slide deck/i.test(text))return {action:'build',format:'slides'}
  if(!current && /帮我整理一下|做个东西|看情况再定/.test(text))return {action:'ask_question',question:'你想如何使用这些材料？',options:['制作现场讲解的幻灯片','制作可在线浏览的网页']}
  return {action:'build',format:current || 'web'}
}

export async function decideIntent(config,context,signal) {
  if(config.fixture)return fixtureDecision(context)
  const response=await fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{
    method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),
    headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({model:config.modelId,response_format:{type:'json_object'},max_tokens:1400,
      messages:[{role:'system',content:instructions},{role:'user',content:JSON.stringify(context)}]})
  })
  if(!response.ok)throw Error('暂时无法判断交付需求，请重试')
  const content=(await response.json()).choices?.[0]?.message?.content
  let result
  try { result=JSON.parse(content) } catch { throw Error('需求判断未完成，请重试') }
  if(result?.action==='build' && ['slides','web'].includes(result.format))return result
  if(result?.action==='ask_question' && typeof result.question==='string' && result.question.trim() &&
    Array.isArray(result.options) && result.options.length>=2 && result.options.length<=3 &&
    result.options.every(v=>typeof v==='string' && v.trim() && v.length<=160)){
    return {action:result.action,question:result.question.trim().slice(0,360),options:[...new Set(result.options.map(v=>v.trim()))]}
  }
  throw Error('需求判断未完成，请重试')
}
