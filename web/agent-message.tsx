import {Fragment} from 'react'

function inline(text:string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part,index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2,-2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1,-1)}</code>
    return <Fragment key={index}>{part}</Fragment>
  })
}

export function AgentMessage({text}:{text:string}) {
  return <div className="agent-copy">{text.split(/^```[^\n]*\n/gm).map((block,index) =>
    index % 2 ? <pre key={index}>{block.trimEnd()}</pre> : <Fragment key={index}>{block.trim().split(/\n/).map((line,i) => {
      if (!line.trim()) return null
      if (/^#{1,6}\s/.test(line)) return <h3 key={i}>{inline(line.replace(/^#{1,6}\s+/,''))}</h3>
      return <p key={i}>{inline(line.replace(/^\s*[-*]\s+/,'• '))}</p>
    })}</Fragment>)}</div>
}
