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
  return <dialog ref={ref} className="mobile-drawer" aria-label="菜单" onCancel={e=>{if(e.target===e.currentTarget)onClose()}}
    onClick={e=>{if(e.target === ref.current) onClose()}}>
    <aside className="sidebar"><button className="icon-button drawer-close" aria-label="关闭菜单" onClick={onClose}><X size={18}/></button>{children}</aside>
  </dialog>
}

// A touch keyboard can shrink and pan the visual viewport while the layout viewport stays full height.
export function useComposerViewport() {
  useEffect(()=>{
    const viewport = window.visualViewport
    if (!viewport || !matchMedia('(pointer:coarse)').matches) return
    let raf = 0
    let shell:HTMLElement|null = null
    let restoredFrom:number|undefined
    let managedScroll:number|undefined
    function reset() {
      if (shell) {
        shell.style.removeProperty('--visible-top')
        shell.style.removeProperty('--visible-height')
        delete shell.dataset.keyboard
        shell = null
      }
      if (restoredFrom !== undefined && managedScroll !== undefined && Math.abs(scrollY-managedScroll)<2) {
        window.scrollTo(0,restoredFrom)
      }
      restoredFrom = managedScroll = undefined
    }
    function update() {
      if (!viewport || viewport.scale !== 1 || innerHeight-viewport.height < 2) {reset();return}
      const composer = document.activeElement?.closest<HTMLElement>('form.composer,.pending-message form')
      if (!composer) return
      shell = composer.closest<HTMLElement>('.editor-shell')
      if (shell) {
        shell.style.setProperty('--visible-top',viewport.offsetTop+'px')
        shell.style.setProperty('--visible-height',viewport.height+'px')
        shell.dataset.keyboard = 'open'
      } else {
        const rect = composer.getBoundingClientRect()
        const bottom = viewport.offsetTop + viewport.height
        if (rect.height+8 <= viewport.height && rect.bottom+8 > bottom) {
          restoredFrom ??= scrollY
          window.scrollBy(0,Math.ceil(rect.bottom+8-bottom))
          managedScroll = scrollY
        }
      }
    }
    function schedule() {cancelAnimationFrame(raf);raf=requestAnimationFrame(update)}
    viewport.addEventListener('resize',schedule)
    viewport.addEventListener('scroll',schedule)
    window.addEventListener('resize',schedule)
    document.addEventListener('focusin',schedule)
    return ()=>{
      viewport.removeEventListener('resize',schedule)
      viewport.removeEventListener('scroll',schedule)
      window.removeEventListener('resize',schedule)
      document.removeEventListener('focusin',schedule)
      cancelAnimationFrame(raf)
      reset()
    }
  },[])
}
