// Pure Node.js. The platform injects the per-invocation model gateway.
export function createServer(context){
  if(context?.forma?.model)return context.forma
  if(typeof context?.model!=='function')throw new Error('缺少 Forma 云函数上下文')
  return {model:{chat:messages=>context.model(messages)}}
}
export function defineFunctions(actions){
  return Object.freeze(Object.fromEntries(Object.entries(actions).map(([name,fn])=>[
    name,(input,context)=>fn(input,createServer(context))
  ])))
}
