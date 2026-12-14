import {test,expect} from '@playwright/test'

test('公开应用跟随浏览器可见高度和折叠屏变化，缩放时保留布局',async({page})=>{
  await page.route('**/apps/abcdef/**',route=>route.fulfill({contentType:'text/html',body:'<input>'}))
  await page.setViewportSize({width:382,height:580})
  await page.goto('/app-view?scope=apps&key=abcdef')
  const frame=page.locator('iframe.public-app')
  await expect(frame).toHaveCSS('height','580px')
  for(const [width,height] of [[382,618],[951,585],[669,867],[385,571],[594,368]]) {
    await page.setViewportSize({width,height})
    await expect(frame).toHaveCSS('width',width+'px')
    await expect(frame).toHaveCSS('height',height+'px')
  }
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{value:248,configurable:true})
    visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect(frame).toHaveCSS('height','248px')
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{value:124})
    Object.defineProperty(visualViewport,'scale',{value:2})
    visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect(frame).toHaveCSS('height','248px')
})
