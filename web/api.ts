export type Credits = {plan:'guest'|'free'|'pro'; available:number; development?:number; free:number; pro:number; reserved:number; expires:number|null;
  costs:{plan:number;revise:number;build:number;race:number};allowances:{guest:number;free:number;pro:number}}
export type Workspace = {id:string; name:string; role:'owner'|'editor'|'viewer'; personal:number;description?:string;avatar?:string|null}
export type Run = {id: string; created:number; prompt:string; paused:number; input_message:number|null; kind: 'build' | 'plan'; after_run:string|null; state: string; result: string | null; error: string | null; race: string | null; lane: string | null}
export type Activity = {id: number; created:number; kind: string; text: string}
export type Version = {presentation?:boolean; presentationTitle?:string; id: string; parent: string | null; label: string; previewUrl: string | null; privateData:boolean; ticket:string; race: string | null; routes: {label: string; path: string}[]}
export type ProjectSummary = {id: string; title: string; draft: string | null; published: string | null; created: number; archived:number; favorite?:number;folder?:string|null}
export type Project = ProjectSummary & {
  deck_style?:string|null;
  questions?:{run:string;question:string;options:string[];answer:string|null;continuation:string|null}[];
  role: Workspace['role']; credits:Credits; canRace:boolean; versions: Version[]; runs: Run[]; publicUrl: string | null;
  messages: {id: number; created:number; role: string; text: string}[];
  plans: {id: string; text: string; approved: string | null}[];
}
type Example = {id:string; saved:boolean;label:string;category:string;description:string;url:string}
export type Home = {sdkAdmin?:boolean;accountCredits?:Credits;folders:{id:string;name:string}[];credits:Credits;account: {id:string; email:string; display:string; avatar:string|null; public_profile:number; show_balance:number; completion_sound:'first'|'all'|'off'; theme:string; mode:'build'|'plan'} | null; workspace: Workspace | null; claimable:number; projects: ProjectSummary[]; mode: 'fixture' | 'live' | 'browse'; model: string; race: boolean; examples:Example[]; example:Example}
export type Selection = {path: string; selector: string; tag: string; text: string}
export type RecordItem = {id: number; environment: string; collection: string; value: Record<string, string | boolean | number>}
export const inProgress = (run: Run) => run.state === 'queued' || run.state === 'running'

// A random change notification synchronizes tabs without sharing session tokens or profile data.
const accountChange = 'forma:session-change'
export function syncSessionTabs() {
  let revision: string|null
  try {revision=localStorage.getItem(accountChange)} catch {return}
  addEventListener('storage',e=>{if(e.key===accountChange)location.reload()})
  addEventListener('pageshow',e=>{
    if (e.persisted && localStorage.getItem(accountChange)!==revision) location.reload()
  })
}

export async function api<T = unknown>(path: string, body?: object, requestId?: string): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST', headers: {'Content-Type': 'application/json', 'Idempotency-Key': requestId ?? crypto.randomUUID()}, body: JSON.stringify(body)
  })
  const data = await response.json()
  if (response.status===412 && body && 'sessionScope' in body) location.reload()
  if (!response.ok) throw new Error(data.error ?? '请求失败')
  if (['/session/login','/session/register','/session/reset','/session/logout'].includes(path)) {
    try {localStorage.setItem(accountChange,crypto.randomUUID())} catch { /* Storage may be disabled. */ }
  }
  return data as T
}

export function previewViewport(frame?:HTMLIFrameElement|null) {
  const rect = frame?.getBoundingClientRect()
  const compact = innerWidth < 768
  const input = matchMedia('(pointer:coarse)').matches ? 'touch' : 'pointer'
  const from = compact ? 'compact' : 'wide'
  if (frame && rect && rect.width > 0 && rect.height > 0) return {width:frame.clientWidth,height:frame.clientHeight,input,from}
  return {width:compact ? innerWidth : innerWidth-510,height:innerHeight-(compact ? 66 : 54),input,from}
}
