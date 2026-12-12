import {extname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {failure,input} from './http.mjs'

const types={'.png':['image/png','图片'],'.jpg':['image/jpeg','图片'],'.jpeg':['image/jpeg','图片'],'.webp':['image/webp','图片'],
  '.txt':['text/plain','文档'],'.md':['text/plain','文档'],'.csv':['text/csv','文档'],'.pdf':['application/pdf','文档'],
  '.pptx':['application/vnd.openxmlformats-officedocument.presentationml.presentation','演示文稿']}
export function registerAssets(app,db,project){
  const base='/api/projects/:id/assets'
  app.get(base,async request=>{
    const p=project(request)
    return db.all('SELECT id,name,category,bytes,created FROM project_assets WHERE project=? ORDER BY created DESC,id',p.id)
  })
  app.post(base,{bodyLimit:3*1024*1024},async request=>{
    const p=project(request,'editor')
    const name=input(request.body?.name,120)
    const ext=extname(name).toLowerCase(), type=types[ext]
    if(!type||/[\\/\x00-\x1f]/.test(name))throw failure(400,'请选择图片、PDF、PPTX 或文本文档')
    const encoded=request.body?.content
    if(typeof encoded!=='string' || !/^[A-Za-z0-9+/]+=*$/.test(encoded)) throw failure(400,'文件内容无效')
    const bytes=Buffer.from(encoded,'base64')
    if(bytes.length>2*1024*1024)throw failure(413,'单份素材上限为 2 MB')
    const usage=db.get('SELECT COUNT(*) AS n,COALESCE(SUM(bytes),0) AS size FROM project_assets WHERE project=?',p.id)
    if(usage.n>=64||usage.size+bytes.length>16*1024*1024)throw failure(409,'项目素材空间已满')
    if(db.get('SELECT id FROM project_assets WHERE project=? AND name=?',p.id,name))throw failure(409,'已存在同名素材')
    const id=randomUUID()
    db.run('INSERT INTO project_assets VALUES(?,?,?,?,?,?,?,?)',id,p.id,name,type[0],type[1],bytes.length,bytes,Date.now())
    return {id}
  })
  app.get(base+'/:asset',async(request,reply)=>{
    const p=project(request)
    const file=db.get('SELECT name,mime,content FROM project_assets WHERE project=? AND id=?',p.id,request.params.asset)
    if(!file)throw failure(404,'素材不存在')
    return reply.header('X-Content-Type-Options','nosniff').header('Content-Security-Policy',"default-src 'none'; sandbox")
      .header('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(file.name))
      .type(file.mime).send(Buffer.from(file.content))
  })
}
