import {useEffect,useRef,useSyncExternalStore,type ReactNode} from 'react'
import {X} from 'lucide-react'

const compact = matchMedia('(max-width:767px)')
const subscribe = (listener:()=>void) => {
  compact.addEventListener('change',listener)
  return () => compact.removeEventListener('change',listener)
}
export const useCompact = () => useSyncExternalStore(subscribe,()=>compact.matches)

const trimmed = matchMedia('(min-width:768px) and (max-width:1099px)')
function watchTrimmed(listener:()=>void) {
  trimmed.addEventListener('change',listener)
  return ()=>trimmed.removeEventListener('change',listener)
}
export const useCompactToolbar = ()=>useSyncExternalStore(watchTrimmed,()=>trimmed.matches)

export function Drawer({onClose,children}:{onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close()},[])
  return <dialog ref={ref} className="mobile-drawer" aria-label="菜单" onCancel={onClose}
    onClick={e=>{if(e.target === ref.current) onClose()}}>
    <aside className="sidebar"><button className="icon-button drawer-close" aria-label="关闭菜单" onClick={onClose}><X size={18}/></button>{children}</aside>
  </dialog>
}
