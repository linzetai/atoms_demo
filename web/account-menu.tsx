import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Bell, BookOpen, Check, ChevronRight, CircleHelp, CircleUserRound, Contrast, ExternalLink, Folder, Gamepad2, Gem, Gift, Bolt, Home as HomeIcon, LogOut, MessageSquareMore, Monitor, Moon, Plug, Presentation, Sun, Ticket, Timer, UserRound, Video, X} from 'lucide-react'
import {api,type Home} from './api'
import {applyTheme} from './theme'

type Identity = {display:string;avatar:string|null}
export function Avatar({person}:{person?:Identity|null}) {
  return <span className="account-avatar" aria-hidden="true">{person?.avatar ? <img src={person.avatar} alt=""/> : Array.from(person?.display || '访')[0].toUpperCase()}</span>
}

export function Profile({home}:{home?:Home}) {
  const id=location.pathname.split('/')[2]
  const owner=home?.account?.id===id
  const [person,setPerson]=useState<Identity|null>(owner ? home!.account : null)
  const [visible,setVisible]=useState(!!home?.account?.public_profile)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    if (owner) return
    let active=true
    void api<Identity>('/profiles/'+encodeURIComponent(id)).then(value=>{if(active)setPerson(value)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[id,owner])
  return <main className="profile-page"><a className="quiet" href="/">返回首页</a>
    {person && <section><Avatar person={person}/><h1>{person.display}</h1><p>个人主页</p>
      {owner && <><label><input type="checkbox" checked={visible} disabled={pending} onChange={async e=>{
        const checked=e.currentTarget.checked
        setPending(true)
        setVisible(checked)
        setError('')
        try {await api('/account',{public_profile:Number(checked)})} catch(e){setVisible(!checked);setError((e as Error).message)} finally {setPending(false)}
      }}/> 允许通过链接查看我的用户名和头像</label><a href="/settings#account">编辑个人资料</a></>}
    </section>}{error && <p role="alert">{error}</p>}</main>
}

export function AccountFooter({home,compact}:{home?:Home;compact:boolean}) {
  const person=home?.account
  const dialog=useRef<HTMLDialogElement>(null)
  const trigger=useRef<HTMLElement|null>(null)
  const [panel,setPanel]=useState<'account'|'notifications'|null>(null)
  const [submenu,setSubmenu]=useState('')
  const [subTop,setSubTop]=useState(0)
  const [theme,setTheme]=useState(person?.theme ?? document.documentElement.dataset.theme ?? 'system')
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const [tab,setTab]=useState('有什么新功能')
  const notices=(home?.projects ?? []).filter(p=>p.draft && !p.archived)
  const readKey='forma-inbox-'+(home?.workspace?.id ?? 'guest')
  const [read,setRead]=useState(()=>{try{return JSON.parse(localStorage.getItem(readKey) ?? '[]') as string[]}catch{return []}})
  const profile=person ? '/profile/'+person.id : '/settings#account'
  function open(next:typeof panel,button:HTMLElement) {
    trigger.current=button
    setError('')
    setSubmenu('')
    setPanel(next)
  }
  useLayoutEffect(()=>{
    const box=dialog.current
    if (!box || !panel) return
    box.showModal()
    function place() {
      const r=trigger.current?.getBoundingClientRect()
      if(!box || !r || compact) return
      const left=panel==='notifications' ? r.right+16 : r.left
      box.style.left=Math.max(8,Math.min(left,innerWidth-box.offsetWidth-8))+'px'
      box.style.bottom=(panel==='notifications' ? 16 : innerHeight-r.top+6)+'px'
    }
    place()
    window.addEventListener('resize',place)
    return ()=>{window.removeEventListener('resize',place);box.close()}
  },[panel,compact])
  function expand(name:string,button:HTMLElement) {
    setSubTop(Math.max(8,Math.min(innerHeight-130,button.getBoundingClientRect().top)))
    setSubmenu(name)
  }
  const item=(label:string,Icon:typeof Bell,href:string,external=false)=><a className="account-item" href={href} target={external?'_blank':undefined} rel={external?'noreferrer':undefined} onPointerEnter={e=>{if(!e.currentTarget.closest('.account-submenu'))setSubmenu('')}}><Icon/>{label}</a>
  const group=(name:string,Icon:typeof Bell)=><div className="account-group">
    <button className="account-item" aria-expanded={submenu===name} onPointerEnter={e=>{if(e.pointerType==='mouse'&&!compact)expand(name,e.currentTarget)}} onClick={e=>expand(name,e.currentTarget)}><Icon/>{name}<ChevronRight className="item-end"/></button>
    {submenu===name && <div className="account-submenu" style={compact?undefined:{top:subTop,left:Math.min(innerWidth-164,(dialog.current?.getBoundingClientRect().right ?? 248)-2)}}>
      {name==='外观' ? ([['light','亮色',Sun],['dark','暗色',Moon],['system','系统',Monitor]] as const).map(([value,label,Symbol])=><button key={value} className="account-item" disabled={pending} aria-pressed={theme===value} onClick={async()=>{
        setPending(true)
        try {if(person)await api('/account',{theme:value});applyTheme(value);setTheme(value);setSubmenu('');setPanel(null)}catch(e){setError((e as Error).message)}finally{setPending(false)}
      }}><Symbol/>{label}{theme===value && <Check className="item-end"/>}</button>) : <>
        {item('GitHub',ExternalLink,'https://github.com/linzetai/atoms_demo',true)}
        {item('问题反馈',MessageSquareMore,'https://github.com/linzetai/atoms_demo/issues',true)}</>}
    </div>}
  </div>
  return <><a className="credit-entry" href={person?'/settings#redeem':'/settings#account'}><Gift size={16}/><span><strong>获取积分</strong><small>{person?'使用兑换码领取套餐积分':'注册可领取 '+(home?.credits.allowances.free ?? 20)+' 积分'}</small></span><ChevronRight size={14}/></a>
  <div className="sidebar-foot account-footer">
    <button className="account-trigger" aria-label="用户设置" aria-haspopup="dialog" aria-expanded={panel==='account'} onClick={e=>open('account',e.currentTarget)}><Avatar person={person}/></button>
    <a className="account-shortcut" href="/settings" aria-label="账户设置" title="设置"><Bolt size={16}/></a>
    <button className="account-shortcut" aria-label="通知" title="通知" onClick={e=>open('notifications',e.currentTarget)}><Bell size={16}/></button>
    {panel && <dialog ref={dialog} className={'account-popup '+(panel==='notifications'?'inbox-popup':'')} aria-label={panel==='account'?'用户设置':'通知'} onCancel={e=>{e.preventDefault();e.stopPropagation();if(submenu)setSubmenu('');else setPanel(null)}} onClick={e=>{
      if(e.target!==e.currentTarget)return
      const r=e.currentTarget.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)setPanel(null)
    }}>
      <button className="sheet-handle" aria-label="关闭面板" onClick={()=>setPanel(null)}><span/></button>
      {panel==='account' ? <><div className="account-identity"><Avatar person={person}/><div><strong>{person?.display ?? '访客'}</strong><small>{person?.email ?? '访客工作区'}</small></div></div>
        {compact ? <>
          <button className="account-item" onClick={()=>{setSubmenu('');setPanel('notifications')}}><Bell/>通知</button>
          <hr/>{item('个人主页',UserRound,profile)}{item('项目',Folder,'/my-projects')}{item('游戏',Gamepad2,'/game')}
          <button className="account-item" disabled><Video/>视频</button>{item('幻灯片',Presentation,'/slides')}
          <button className="account-item" disabled><Timer/>定时任务</button>{item('套餐',Gem,'/settings#credits')}{item('设置',Bolt,'/settings')}
        </> : <>{item('设置',Bolt,'/settings')}{item('套餐',Gem,'/settings#credits')}{item('个人主页',UserRound,profile)}</>}
        {item('兑换',Ticket,'/settings#redeem')}{compact && <button className="account-item" disabled><Plug/>连接器</button>}
        {group('外观',Contrast)}{item('帮助中心',CircleHelp,'https://github.com/linzetai/atoms_demo#readme',true)}{group('社区',MessageSquareMore)}{item('官网首页',HomeIcon,'/')}
        <hr/>{person ? <button className="account-item logout" disabled={pending} onClick={async()=>{
          setPending(true)
          try {await api('/session/logout',{});applyTheme('system');location.assign('/')}catch(e){setError((e as Error).message);setPending(false)}
        }}><LogOut/>退出登录</button> : item('登录或注册',CircleUserRound,'/settings#account')}
      </> : <><div className="inbox-head"><div className="pill-tabs">{['收件箱','有什么新功能'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</div><button className="icon-button" aria-label="关闭通知" onClick={()=>setPanel(null)}><X size={16}/></button></div>
        {tab==='收件箱' ? <>{notices.length ? notices.map(n=><a className="notice-row" key={n.id} href={'/projects/'+n.id}><strong>{n.title}</strong><small>{read.includes(n.draft!)?'已读':'未读'} · 预览已就绪</small></a>) : <p className="inbox-empty">暂无通知</p>}
          <button className="quiet" disabled={notices.every(n=>read.includes(n.draft!))} onClick={()=>{const ids=notices.map(n=>n.draft!);setRead(ids);localStorage.setItem(readKey,JSON.stringify(ids))}}>全部标为已读</button></> :
          <div className="notice-row"><strong>游戏创建与试玩</strong><p>在游戏页试玩贪吃蛇，或创建自己的网页游戏。</p>{item('打开游戏',BookOpen,'/game')}</div>}
      </>}{error && <p className="error" role="alert">{error}</p>}
    </dialog>}
  </div></>
}
