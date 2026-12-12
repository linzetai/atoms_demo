import React, {useEffect,useReducer,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import './style.css'

const cols = 24, rows = 14
const steps = {ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowRight:[1,0]}
const keys = {ArrowUp:'向上',ArrowLeft:'向左',ArrowDown:'向下',ArrowRight:'向右'}
const arrows = {ArrowUp:'↑',ArrowLeft:'←',ArrowDown:'↓',ArrowRight:'→'}
const initial = () => ({body:[124,123,122],food:132,heading:'ArrowRight',next:'ArrowRight',score:0,state:'准备'})
function update(game,action) {
  if (action.key === 'restart') return {...initial(),state:'运行'}
  if (action.key === 'toggle') {
    if (['游戏结束','通关'].includes(game.state)) return {...initial(),state:'运行'}
    return {...game,state:game.state === '运行' ? '已暂停' : '运行'}
  }
  if (action.key in steps) {
    const [dx,dy] = steps[action.key]
    const [lastX,lastY] = steps[game.heading]
    return dx === -lastX && dy === -lastY ? game : {...game,next:action.key}
  }
  if (action.key !== 'tick' || game.state !== '运行') return game
  const [dx,dy] = steps[game.next]
  const x = game.body[0]%cols + dx, y = Math.floor(game.body[0]/cols) + dy
  const head = cols*y+x
  const eating = head === game.food
  const tail = eating ? game.body : game.body.slice(0,-1)
  if (x<0 || x>=cols || y<0 || y>=rows || tail.includes(head)) return {...game,state:'游戏结束'}
  const body = [head,...tail]
  if (!eating) return {...game,body,heading:game.next}
  const free = Array.from({length:cols*rows},(_,i)=>i).filter(i=>!body.includes(i))
  return {...game,body,heading:game.next,food:free[Math.floor(action.random*free.length)] ?? -1,score:game.score+10,state:free.length ? '运行' : '通关'}
}
function Game() {
  const [game,dispatch] = useReducer(update,undefined,initial)
  const touch = useRef(null)
  const mini = location.hash === '#/mini'
  useEffect(() => {
    if (game.state !== '运行') return
    const timer = setInterval(() => dispatch({key:'tick',random:Math.random()}),170)
    return () => clearInterval(timer)
  },[game.state])
  useEffect(() => {
    function keydown(e) {
      if (!(e.key in steps) && e.key !== ' ') return
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      if (!e.repeat) dispatch({key:e.key === ' ' ? 'toggle' : e.key})
    }
    addEventListener('keydown',keydown)
    return () => removeEventListener('keydown',keydown)
  },[])
  const button = game.state === '运行' ? '暂停' : game.state === '已暂停' ? '继续' : game.state === '准备' ? '开始游戏' : '重新开始'
  return <main className={mini ? 'mini' : ''}>
    <header><strong>{mini ? '贪吃蛇' : '方格贪吃蛇'}</strong><span>分数 <b>{game.score}</b></span></header>
    <section aria-label="贪吃蛇棋盘" className="board" onPointerDown={e=>{if(e.target.closest('button'))return;touch.current=[e.clientX,e.clientY];e.currentTarget.setPointerCapture(e.pointerId)}}
      onPointerUp={e=>{if(!touch.current)return;const x=e.clientX-touch.current[0],y=e.clientY-touch.current[1];touch.current=null
        if(Math.max(Math.abs(x),Math.abs(y))>10) dispatch({key:Math.abs(x)>Math.abs(y) ? x>0?'ArrowRight':'ArrowLeft' : y>0?'ArrowDown':'ArrowUp'})
      }}>
      {[...game.body,game.food].filter(i=>i>=0).map(cell=><i key={cell} className={cell===game.food?'food':cell===game.body[0]?'head':''} style={{left:(cell%cols/cols*100)+'%',top:(Math.floor(cell/cols)/rows*100)+'%'}}/>)}
      {game.state !== '运行' && <div className="overlay"><strong role="status">{game.state}</strong><button onClick={()=>dispatch({key:'toggle'})}>{button}</button></div>}
    </section>
    <footer>{game.state==='运行' && <button onClick={()=>dispatch({key:'toggle'})}>暂停</button>}
      {!mini && <div aria-label="方向控制">{Object.keys(steps).map(key=><button key={key} aria-label={keys[key]} onClick={()=>dispatch({key})}>{arrows[key]}</button>)}</div>}
      {!mini && game.state !== '准备' && game.state !== '游戏结束' && <button onClick={()=>dispatch({key:'restart'})}>重新开始</button>}
    </footer>
  </main>
}
createRoot(document.getElementById('root')).render(<Game/>)
