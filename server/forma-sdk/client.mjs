// Use inside an application served by Forma. Inject a test adapter for local development.
export function createClient(runtime=globalThis.Forma){
  if(!runtime?.functions||!runtime?.data)throw new Error('请在 Forma 预览或发布环境打开，或在本地传入测试适配器')
  return runtime
}
export const forma={
  functions:{call:(...args)=>createClient().functions.call(...args)},
  account:{
    status:operation=>createClient().account.status(operation),
    logout:()=>createClient().account.logout(),
    switchAccount:()=>createClient().account.switchAccount(),
    login:()=>createClient().account.login()
  },
  data:Object.fromEntries(['create','list','update','delete'].map(name=>[name,(...args)=>createClient().data[name](...args)]))
}
