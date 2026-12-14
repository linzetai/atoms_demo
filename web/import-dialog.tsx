import {useEffect, useRef, useState} from 'react'
import {FileArchive, FolderOpen, LoaderCircle, Upload, X} from 'lucide-react'
import {api} from './api'
import {readProject, type ProjectUpload} from './import-project'
import './import-dialog.css'

export function ImportDialog({folder, target, onClose}: {folder?:string; target?:{id:string; base:string; draft:string|null; label:string}; onClose:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const directory = useRef<HTMLInputElement>(null)
  const [project, setProject] = useState<ProjectUpload>()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const requestId = useRef('')

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function choose(selection: FileList | null) {
    if (!selection?.length || busy) return
    const selected = Array.from(selection)
    setBusy('正在检查项目文件…')
    setError('')
    setProject(undefined)
    try {
      const upload = await readProject(selected)
      if (target && upload.origin && (target.id !== upload.origin.project || target.base !== upload.origin.version)) {
        throw new Error('该导出包与所选版本不一致。请从原项目对应版本回传，或在首页单独导入。')
      }
      requestId.current = crypto.randomUUID()
      setTitle(target?.label ?? upload.title)
      setProject(upload)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function submit() {
    if (!title.trim() || !project || busy) return
    setBusy('正在上传、安装依赖并构建项目…')
    setError('')
    try {
      const result = await api<{id:string}>(target ? '/projects/'+target.id+'/import' : '/projects/import', {
        base:target?.base, draft:target?.draft,
        title:title.trim(), folder, files:project.files
      }, requestId.current)
      location.assign('/projects/' + result.id)
    } catch (error) {
      setError((error as Error).message)
      setBusy('')
    }
  }

  return <dialog ref={dialog} className="project-import" aria-labelledby="import-title"
    onCancel={event => {event.preventDefault(); if (!busy) onClose()}}>
    <form onSubmit={event => {event.preventDefault(); void submit()}}>
      <header>
        <h2 id="import-title">{target ? '回传为新草稿' : '导入项目'}</h2>
        <button type="button" className="icon-button" aria-label="关闭" disabled={!!busy} onClick={onClose}><X size={18}/></button>
      </header>
      <p>{target ? '基于 '+target.label+' 上传完整源码。新版本将成为当前草稿，保留历史版本和线上版本。' : '导入已有项目，保留初始版本，再与智能体一起修改。'}</p>
      <input hidden ref={picker} type="file" aria-label="ZIP 或 HTML 文件" accept=".zip,.html,.htm"
        onChange={e => {void choose(e.currentTarget.files); e.currentTarget.value=''}}/>
      <input hidden ref={directory} type="file" aria-label="项目文件夹" multiple {...{webkitdirectory:''}}
        onChange={e => {void choose(e.currentTarget.files); e.currentTarget.value=''}}/>
      {project ? <>
        <div className="import-summary">
          <FileArchive size={24}/>
          <div><strong>{project.backend ? '前端和托管后端' : 'Web 项目'}</strong>
            <small>{project.files.length} 个文件 · {Math.ceil(project.size/1024)} KB</small></div>
          <button type="button" className="quiet" disabled={!!busy}
            onClick={() => {setProject(undefined); setError('')}}>重新选择</button>
        </div>
        <details><summary>查看导入文件{project.skipped > 0 && ' · 已跳过 ' + project.skipped + ' 个文件'}</summary>
          <ul>{project.files.map(item => <li key={item.path}>{item.path}</li>)}</ul>
        </details>
        {!target && <label>项目名称<input required maxLength={80} value={title} disabled={!!busy}
          onChange={event => {setTitle(event.target.value); requestId.current = crypto.randomUUID()}}/></label>}
      </> : <div className={'import-drop' + (dragging ? ' dragging' : '')}
        onDragOver={event => {event.preventDefault();setDragging(true)}}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {event.preventDefault();setDragging(false);void choose(event.dataTransfer.files)}}>
        <Upload size={26}/>
        <strong>拖入 ZIP 或 HTML 文件</strong>
        <div>
          <button type="button" className="primary" disabled={!!busy} onClick={() => picker.current?.click()}>选择文件</button>
          <button type="button" className="quiet" disabled={!!busy} onClick={() => directory.current?.click()}><FolderOpen size={16}/>选择文件夹</button>
        </div>
      </div>}
      <p className="import-help">支持静态网页、Vite、Node.js API 和 Forma 导出包。index.html 放根目录、frontend 或 client，后端放 backend 或 server。自动安装 npm 公共依赖，跳过 .env、node_modules、自定义配置和安装脚本。最多 200 个文件，合计 8 MB。</p>
      {error && <p className="error" role="alert">{error}</p>}
      {busy && <div role="status"><LoaderCircle size={16}/>{busy}</div>}
      {project && <footer><button type="button" className="quiet" onClick={onClose} disabled={!!busy}>取消</button>
        <button className="primary" disabled={!!busy || !title.trim()}>{target ? '上传为新版本' : '导入并打开'}</button></footer>}
    </form>
  </dialog>
}
