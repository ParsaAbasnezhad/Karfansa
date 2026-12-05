import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const artifactDir = path.resolve('artifacts/header-review')
const tempRoot = path.resolve(os.tmpdir())
const port = 9223
const widths = [320, 360, 375, 390, 414, 480, 768, 820, 1024, 1280, 1440, 1920, 2560]
await mkdir(artifactDir, { recursive: true })
const chromeProfile = await mkdtemp(path.join(tempRoot, 'karfansa-header-chrome-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  `--remote-debugging-port=${port}`, `--user-data-dir=${chromeProfile}`,
  'about:blank',
], { stdio: 'ignore', windowsHide: true })

async function waitForEndpoint() {
  for (let i = 0; i < 100; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const page = pages.find((entry) => entry.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch { /* Chrome is starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Chrome CDP did not start')
}

const ws = new WebSocket(await waitForEndpoint())
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
let nextId = 0
const pending = new Map()
ws.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data)
  if (!message.id) return
  const item = pending.get(message.id)
  if (!item) return
  pending.delete(message.id)
  if (message.error) item.reject(new Error(message.error.message))
  else item.resolve(message.result)
})
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
  return result.result.value
}
async function settle() { await new Promise((resolve) => setTimeout(resolve, 500)) }
async function waitForHeader() {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(`Boolean(document.querySelector('.site-header-shell'))`)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Header did not render')
}

try {
  await send('Page.enable')
  await send('Runtime.enable')
  const results = []
  for (const width of widths) {
    const mobile = width < 768
    await send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile,
      screenWidth: width, screenHeight: 900,
    })
    await send('Page.navigate', { url: 'http://127.0.0.1:5183/' })
    await waitForHeader()
    await settle()
    const metrics = await evaluate(`(() => {
      const selectors = ['.topbar','.site-header-shell','.masthead','.masthead-inner','.logo','.logo img','.search','.mast-tools','.pwa-header-install','.burger','.navbar','.mainnav','.drawer','.scrim'];
      const box = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),display:s.display,visibility:s.visibility,opacity:s.opacity}; };
      const items = Object.fromEntries(selectors.map((s) => [s, [...document.querySelectorAll(s)].map(box)]));
      const header = document.querySelector('.site-header-shell');
      const hr = header?.getBoundingClientRect();
      const visibleHeaderOverflow = [...document.querySelectorAll('.topbar *, .site-header-shell *')].filter((el) => {
        const s=getComputedStyle(el), r=el.getBoundingClientRect();
        return s.display!=='none' && s.visibility!=='hidden' && r.width>0 && r.height>0 &&
          (r.left < -1 || r.right > innerWidth+1) && !el.closest('.drawer');
      }).slice(0,15).map((el) => ({tag:el.tagName,cls:el.className?.baseVal ?? el.className,text:el.textContent?.trim().slice(0,25),...box(el)}));
      return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,
        overflow:document.documentElement.scrollWidth>innerWidth+1,items,visibleHeaderOverflow,
        headerBottom:hr?.bottom,scrollY,errors:[],title:document.title};
    })()`)
    results.push(metrics)
    if ([320,390,820,1440,2560].includes(width)) {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      await writeFile(path.join(artifactDir, `header-${width}.png`), Buffer.from(shot.data, 'base64'))
    }
    if ([320,820].includes(width)) {
      await evaluate(`document.querySelector('.burger')?.click()`)
      await new Promise((resolve) => setTimeout(resolve, 400))
      const drawerMetrics = await evaluate(`(() => {const d=document.querySelector('.drawer');const r=d?.getBoundingClientRect();return {open:d?.classList.contains('open'),inert:d?.inert,x:r?.x,right:r?.right,width:r?.width,bodyOverflow:document.body.style.overflow,activeTag:document.activeElement?.tagName,activeClass:document.activeElement?.className,activeLabel:document.activeElement?.getAttribute('aria-label')}})()`)
      metrics.drawerOpen = drawerMetrics
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      await writeFile(path.join(artifactDir, `drawer-${width}.png`), Buffer.from(shot.data, 'base64'))
      metrics.drawerFocusTrap = await evaluate(`(() => {
        const controls=[...document.querySelector('.drawer').querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el)=>el.getClientRects().length>0);
        const first=controls[0],last=controls.at(-1);
        first.focus();
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
        const backwardWrap=document.activeElement===last;
        last.focus();
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
        return {backwardWrap,forwardWrap:document.activeElement===first,controlCount:controls.length};
      })()`)
      await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 })
      await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 })
      await settle()
      metrics.drawerEscape = await evaluate(`({closed:!document.querySelector('.drawer')?.classList.contains('open'),bodyOverflow:document.body.style.overflow})`)
      await evaluate(`document.querySelector('.burger')?.click()`)
      await settle()
      await evaluate(`document.querySelector('.scrim')?.click()`)
      await settle()
      metrics.drawerBackdrop = await evaluate(`({closed:!document.querySelector('.drawer')?.classList.contains('open'),bodyOverflow:document.body.style.overflow})`)
      await evaluate(`document.querySelector('.burger')?.click()`)
      await settle()
      const targetHref = await evaluate(`document.querySelector('.dnav a[href^="/"]:not([href="/"])')?.getAttribute('href')`)
      await evaluate(`document.querySelector('.dnav a[href^="/"]:not([href="/"])')?.click()`)
      await settle()
      metrics.drawerNavigate = await evaluate(`({path:location.pathname,drawerClosed:!document.querySelector('.drawer')?.classList.contains('open'),bodyOverflow:document.body.style.overflow})`)
      metrics.drawerNavigate.targetHref = targetHref
    }
    if ([390,1440].includes(width)) {
      await evaluate(`window.scrollTo(0, 600)`)
      await settle()
      metrics.sticky = await evaluate(`(() => {
        const t=document.querySelector('.topbar'),h=document.querySelector('.site-header-shell');
        return {scrollY,topbarDisplay:t&&getComputedStyle(t).display,topbarHeight:t?.getBoundingClientRect().height,shellTop:h?.getBoundingClientRect().top,shellBottom:h?.getBoundingClientRect().bottom,shellClass:h?.className};
      })()`)
    }
    if (width === 390) {
      metrics.searchShortcut = await evaluate(`(() => {document.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true})); return document.activeElement?.id})()`)
      await evaluate(`document.querySelector('#q')?.focus()`)
      await send('Input.insertText', {text:'test search'})
      metrics.searchInput = await evaluate(`({value:document.querySelector('#q')?.value,activeTag:document.activeElement?.tagName,activeId:document.activeElement?.id})`)
      await send('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await send('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await settle()
      metrics.search = await evaluate(`({path:location.pathname,query:location.search,value:document.querySelector('#q')?.value,toast:document.querySelector('[role="alert"]')?.textContent})`)
      if (metrics.search.path === '/') {
        await evaluate(`document.querySelector('.search')?.requestSubmit()`)
        await settle()
        metrics.searchAfterRequestSubmit = await evaluate(`({path:location.pathname,query:location.search,value:document.querySelector('#q')?.value,toast:document.querySelector('[role="alert"]')?.textContent})`)
      }
    }
  }
  await writeFile(path.join(artifactDir, 'metrics.json'), JSON.stringify(results, null, 2))
  for (const entry of results) {
    const present = Object.entries(entry.items).filter(([,v])=>v.some((b)=>b.display!=='none'&&b.w>0)).map(([k])=>k).join(',')
    console.log(`${entry.width}px: doc=${entry.documentWidth}, overflow=${entry.overflow}, headerOverflow=${entry.visibleHeaderOverflow.length}, visible=${present}`)
    if (entry.visibleHeaderOverflow.length) console.log('  ' + JSON.stringify(entry.visibleHeaderOverflow))
    if (entry.drawerOpen) console.log('  drawer=' + JSON.stringify(entry.drawerOpen))
    if (entry.drawerFocusTrap) console.log('  drawerFocusTrap=' + JSON.stringify(entry.drawerFocusTrap))
    if (entry.drawerEscape) console.log('  drawerEscape=' + JSON.stringify(entry.drawerEscape))
    if (entry.drawerBackdrop) console.log('  drawerBackdrop=' + JSON.stringify(entry.drawerBackdrop))
    if (entry.drawerNavigate) console.log('  drawerNavigate=' + JSON.stringify(entry.drawerNavigate))
    if (entry.sticky) console.log('  sticky=' + JSON.stringify(entry.sticky))
    if (entry.search) console.log('  search=' + JSON.stringify(entry.search))
    if (entry.searchInput) console.log('  searchInput=' + JSON.stringify(entry.searchInput))
    if (entry.searchShortcut) console.log('  searchShortcut=' + JSON.stringify(entry.searchShortcut))
    if (entry.searchAfterRequestSubmit) console.log('  searchAfterRequestSubmit=' + JSON.stringify(entry.searchAfterRequestSubmit))
  }
} finally {
  ws.close()
  chrome.kill()
  await new Promise((resolve) => setTimeout(resolve, 500))
  if (!path.resolve(chromeProfile).toLowerCase().startsWith((tempRoot + path.sep).toLowerCase())) {
    throw new Error(`Refusing to remove profile outside temp directory: ${chromeProfile}`)
  }
  await rm(chromeProfile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
