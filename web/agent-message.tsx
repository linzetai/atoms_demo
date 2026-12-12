import {Fragment,type ReactNode} from 'react'

function inline(text:string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part,index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2,-2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1,-1)}</code>
    return <Fragment key={index}>{part}</Fragment>
  })
}

export function AgentMessage({text}:{text:string}) {
  const blocks:ReactNode[]=[]
  const lines=text.split('\n')
  for(let i=0;i<lines.length;) {
    const line=lines[i++]
    if (!line.trim()) continue
    if (/^```/.test(line)) {
      const body=[]
      while(i<lines.length && !/^```/.test(lines[i])) body.push(lines[i++])
      i++
      blocks.push(<pre key={i}><code>{body.join('\n')}</code></pre>)
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(<h3 key={i}>{inline(line.replace(/^#{1,6}\s+/,''))}</h3>)
    } else if (/^\s*(?:[-*]|\d+\.)\s+/.test(line)) {
      const ordered=/^\s*\d/.test(line)
      const pattern=ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/
      const items=[line]
      while(i<lines.length && pattern.test(lines[i])) items.push(lines[i++])
      const List=ordered?'ol':'ul'
      blocks.push(<List key={i}>{items.map((x,j)=><li key={j}>{inline(x.replace(pattern,''))}</li>)}</List>)
    } else {
      blocks.push(<p key={i}>{inline(line)}</p>)
    }
  }
  return <div className="agent-copy">{blocks}</div>
}

export function DeliveryMessage({text}:{text:string}) {
  const split=text.indexOf('\n')
  if (text.length<360 || split<1) return <AgentMessage text={text}/>
  return <><AgentMessage text={text.slice(0,split)}/><details className="reply-details"><summary>查看交付详情</summary><AgentMessage text={text.slice(split+1)}/></details></>
}
