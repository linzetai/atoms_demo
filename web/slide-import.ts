import {unzipSync,strFromU8} from 'fflate'
import type {SlideTheme} from './slide-gallery'

export async function importSlideStyle(file:File):Promise<SlideTheme>{
  if(file.size>12*1024*1024)throw Error('请选择 12 MB 以内的模板')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const colors={bg:'F5F3EC',ink:'202724',accent:'859B7D'}
  if(/\.pptx$/i.test(file.name)){
    const path='ppt/theme/theme1.xml'
    const files=unzipSync(bytes,{filter:f=>[path,'ppt/presentation.xml'].includes(f.name)&&f.originalSize<1024*1024})
    if(!files['ppt/presentation.xml']||!files[path])throw Error('无法读取 PowerPoint 模板主题')
    const xml=new DOMParser().parseFromString(strFromU8(files[path]),'application/xml')
    function color(tag:string,fallback:string){
      const el=xml.getElementsByTagNameNS('*',tag)[0]?.firstElementChild
      const val=el?.getAttribute('lastClr')||el?.getAttribute('val')||''
      return /^[\da-f]{6}$/i.test(val)?val:fallback
    }
    colors.bg=color('lt1',colors.bg);colors.ink=color('dk1',colors.ink);colors.accent=color('accent1',colors.accent)
  }else if(/\.pdf$/i.test(file.name)){
    const pdf=await import('pdfjs-dist')
    const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdf.GlobalWorkerOptions.workerSrc=worker.default
    const doc=await pdf.getDocument({data:bytes,isEvalSupported:false}).promise
    try {
      const page=await doc.getPage(1), base=page.getViewport({scale:1})
      const vp=page.getViewport({scale:200/Math.max(base.width,base.height)})
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height)
      await page.render({canvas,viewport:vp}).promise
      const rgba=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data
      const counts=new Map<string,number>()
      for(let i=0;i<rgba.length;i+=16){
        const color=Array.from(rgba.slice(i,i+3),v=>(Math.round(v/17)*17).toString(16).padStart(2,'0')).join('')
        counts.set(color,(counts.get(color)||0)+1)
      }
      const palette=[...counts.keys()].sort((a,b)=>counts.get(b)!-counts.get(a)!)
      colors.bg=palette[0]||colors.bg
      const lum=(c:string)=>[0,2,4].reduce((v,j,i)=>v+parseInt(c.slice(j,j+2),16)*[.299,.587,.114][i],0)
      colors.ink=lum(colors.bg)>136?'202124':'F6F6EF'
      colors.accent=palette.find(v=>Math.abs(lum(v)-lum(colors.bg))>48)||colors.accent
    }finally{await doc.destroy()}
  }else throw Error('请选择 .pptx 或 .pdf 文件')
  const name=file.name.replace(/\.(pptx|pdf)$/i,'').slice(0,64)||'导入模板'
  return {id:'custom-'+crypto.randomUUID(),name,label:name,category:'我的模板',style:'editorial',...colors}
}
