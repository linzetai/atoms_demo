import {useEffect,useState,type ReactNode} from 'react'
import {ExternalLink,Pencil} from 'lucide-react'
import {api,type Home} from './api'
import {Avatar} from './account-menu'

export function AccountRow({title,hint,children}:{title:string;hint:string;children:ReactNode}) {
  return <div className="account-detail-row"><div><strong>{title}</strong><p>{hint}</p></div><div className="row-control">{children}</div></div>
}
async function avatarData(file:File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>5*1024*1024) throw new Error('请选择 5 MB 以内的 JPG、PNG 或 WebP 图片。')
  const image=new Image()
  const url=URL.createObjectURL(file)
  try {
    image.src=url
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=128
    const ctx=canvas.getContext('2d')!
    const side=Math.min(image.width,image.height)
    ctx.fillStyle='#fff';ctx.fillRect(0,0,128,128)
    ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,128,128)
    return canvas.toDataURL('image/jpeg',0.8)
  } finally {URL.revokeObjectURL(url)}
}
export function AccountDetails({account,onSave}:{account:NonNullable<Home['account']>;onSave:(data:object)=>Promise<void>}) {
  const [edit,setEdit]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function save(data:Promise<object>) {
    setBusy(true);setError('')
    try {await onSave(await data);setEdit(false)} catch(e){setError((e as Error).message)} finally{setBusy(false)}
  }
  return <section className="settings-panel account-details">
    <AccountRow title="语言" hint="用户界面使用的语言"><select aria-label="界面语言" defaultValue="zh-CN"><option value="zh-CN">中文</option></select></AccountRow>
    <AccountRow title="个人主页" hint="管理你的公开个人资料"><a href={'/profile/'+account.id}>打开个人资料@{account.display} <ExternalLink size={14}/></a></AccountRow>
    <AccountRow title="头像" hint="上传或更换你的头像"><label className="avatar-upload"><Avatar person={account}/><input type="file" aria-label="更换头像" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(file)void save(avatarData(file).then(avatar=>({avatar})))
    }}/></label></AccountRow>
    <AccountRow title="用户名" hint="选择你的名字在 Forma 上的显示方式">{edit ? <form onSubmit={e=>{
      e.preventDefault();void save(Promise.resolve({display:new FormData(e.currentTarget).get('display')}))
    }}><input aria-label="显示名" name="display" defaultValue={account.display} required maxLength={64} autoFocus/><button disabled={busy}>保存</button><button type="button" onClick={()=>setEdit(false)}>取消</button></form> :
      <button aria-label="修改用户名" onClick={()=>setEdit(true)}>{account.display}<Pencil size={14}/></button>}</AccountRow>
    <AccountRow title="邮箱地址" hint="管理你的账户邮箱">{account.email}</AccountRow>
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}
export function StorageDetails() {
  const [usage,setUsage]=useState<{bytes:number;snapshots:number}>()
  const [error,setError]=useState('')
  useEffect(()=>{void api<{bytes:number;snapshots:number}>('/workspace-storage').then(setUsage).catch(e=>setError(e.message))},[])
  return <section className="settings-panel"><h2>工作区存储用量</h2>{usage ? <p>{(usage.bytes/1024/1024).toFixed(2)} MB · {usage.snapshots} 个版本</p> : <p role={error?'alert':'status'}>{error||'正在读取用量…'}</p>}</section>
}
