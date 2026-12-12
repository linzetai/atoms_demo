// Geometry is expressed in percentages of a 16:9 slide. Font sizes are percentages of its width.
export function layoutSlide(deck, index) {
  const {theme,slides}=deck, slide=slides[index], items=[]
  function shape(x,y,w,h,fill,round=false) {items.push({type:'shape',x,y,w,h,fill,round})}
  function text(value,x,y,w,h,size,role='body',color=theme.ink) {
    if(value)items.push({type:'text',value,x,y,w,h,size,role,color})
  }
  const number=String(index+1).padStart(2,'0')
  const cover=!slide.points.length
  const bright=theme.accent
  text(slide.kicker||deck.title,5,4.4,77,4,1.45,'label')
  shape(5,11,90,.24,theme.ink)
  const portrait=['1:1','3:4','9:16'].includes(deck.ratio)
  if(portrait){
    text(slide.title,5,16,90,18,8.6,'title')
    text(slide.body,5,35,90,16,3.7)
    if(cover)shape(5,59,90,24,bright,theme.style==='orbit')
    else slide.points.forEach((v,j)=>{
      const h=35/slide.points.length,y=54+j*h
      shape(5,y,90,.25,bright)
      text(String(j+1).padStart(2,'0'),5,y+1,9,h-1,2.9,'label')
      text(v,16,y+1,78,h-1,3.6)
    })
  } else if(cover){
    shape(74,18,21,60,bright,theme.style==='orbit')
    shape(76,20,4,2,theme.ink)
    text(slide.title,5,22,66,36,6.9,'title')
    text(slide.body,5,62,66,21,2.2)
  }else{
    const grid=slide.layout==='grid'||(slide.points.length===4 && slide.layout!=='timeline')
    const agenda=slide.layout==='agenda' && !grid
    if(agenda){
      shape(5,19,2,58,bright)
      text(slide.title,10,20,35,31,5.3,'title')
      text(slide.body,10,55,32,26,1.85)
      const h=66/slide.points.length
      slide.points.forEach((v,j)=>{
        const y=19+j*h
        shape(47,y,47,.24,bright)
        text(String(j+1).padStart(2,'0'),47,y+2,5,h-3,1.7,'label')
        text(v,54,y+2,40,h-3,2.15)
      })
    }else{
      text(slide.title,5,15,90,17,4.9,'title')
      text(slide.body,5,34,89,15,1.95)
      const cols=grid?2:slide.points.length,w=(90-3*(cols-1))/cols,h=grid?16:29
      slide.points.forEach((v,j)=>{
        const x=5+(j%cols)*(w+3),y=53+(grid?Math.floor(j/cols)*18:0)
        shape(x,y,w,.45,bright)
        if(slide.layout==='timeline')shape(x,y-1.1,1.5,2.6,bright,true)
        text(String(j+1).padStart(2,'0'),x,y+2,5,6,1.55,'label')
        text(v,x+(grid?5:0),y+(grid?2:9),w-(grid?5:0),grid?12:h-9,2.05)
      })
    }
  }
  shape(5,91.5,90,.2,theme.ink)
  text(theme.label,5,93,72,4,1.2,'label')
  text(number+' / '+String(slides.length).padStart(2,'0'),84,93,11,4,1.2,'label')
  return items
}
