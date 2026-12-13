import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import deck from './deck.json'
import {layoutSlide} from './layout.js'
import './slides.css'
function Slide({index,thumbnail=false}) {
  return <div className="canvas" aria-hidden={thumbnail||undefined}>{layoutSlide(deck,index).map((v,i)=>{
    const position={left:v.x+'%',top:v.y+'%',width:v.w+'%',height:v.h+'%'}
    if(v.type==='shape')return <i key={i} style={{...position,background:'#'+v.fill,borderRadius:v.round?'50%':0}}/>
    const Tag=v.role==='title'&&!thumbnail?'h1':'span'
    return <Tag key={i} className={v.role} style={{...position,fontSize:v.size+'cqw',color:'#'+v.color}}>{v.value}</Tag>
  })}</div>
}

const {slides,theme}=deck
const [width,height]=(deck.ratio||'16:9').split(':').map(Number)
const ratio=width/height
const pageIndex=()=>Math.max(0,Math.min(slides.length-1,Number(location.hash.match(/^#\/slide\/(\d+)$/)?.[1]||1)-1))
function Deck(){
  const [i,setIndex]=useState(pageIndex)
  const [external,setExternal]=useState(()=>window.parent!==window && new URLSearchParams(location.search).get('controls')==='editor')
  const [rail,setRail]=useState(()=>innerWidth>720)
  const move=n=>{location.hash='/slide/'+(Math.max(0,Math.min(slides.length-1,n))+1)}
  useEffect(()=>{
    document.title=deck.title
    const sync=()=>setIndex(pageIndex())
    const keys=e=>{
      if(['ArrowRight','PageDown','ArrowLeft','PageUp','Home','End'].includes(e.key)){
        e.preventDefault()
        move(e.key==='Home'?0:e.key==='End'?slides.length-1:pageIndex()+(['ArrowRight','PageDown'].includes(e.key)?1:-1))
      }
    }
    const parentControls=e=>{if(e.source===parent && e.data?.type==='atoms:deck-controls')setExternal(true)}
    window.addEventListener('message',parentControls)
    window.addEventListener('hashchange',sync);window.addEventListener('keydown',keys)
    return ()=>{window.removeEventListener('message',parentControls);window.removeEventListener('hashchange',sync);window.removeEventListener('keydown',keys)}
  },[])
  const s=slides[i]
  return <div className={'deck '+theme.style} style={{'--ratio':ratio,'--bg':'#'+theme.bg,'--ink':'#'+theme.ink,'--accent':'#'+theme.accent}}>
    <style>{'@page {size:'+13.333+'in '+(13.333/ratio)+'in;} @media print{.print section{width:13.333in;height:'+(13.333/ratio)+'in}}'}</style>
    <header><button aria-label="缩略图" aria-expanded={rail} onClick={()=>setRail(!rail)}>☷</button><b>{deck.title}</b>{window.parent===window && <button onClick={()=>window.print()}>打印 / PDF</button>}</header>
    <div className="workspace">{rail && <nav aria-label="幻灯片缩略图">{slides.map((p,n)=><button key={n} aria-current={i===n?'page':undefined} onClick={()=>move(n)}><Slide index={n} thumbnail/><span className="sr">{p.title}</span></button>)}</nav>}
        <main><article className="page" aria-label={s.title}><Slide index={i}/></article></main></div>
    {!external && <aside><button disabled={!i} onClick={()=>move(i-1)}>上一页</button><span>{i+1} / {slides.length}</span><button disabled={i===slides.length-1} onClick={()=>move(i+1)}>下一页</button></aside>}
    <div className="print">{slides.map((p,n)=><section key={n}><Slide index={n}/></section>)}</div>
  </div>
}
createRoot(document.getElementById('root')).render(<Deck/>)
