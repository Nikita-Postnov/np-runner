"""Local-only mobile game/settings regression; Playwright + Chromium required."""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import os
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
class H(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_GET(self):
        if self.path.startswith('/api/'):
            self.send_response(200); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(b'{}'); return
        return super().do_GET()
    def do_POST(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b'{}')
server = ThreadingHTTPServer(('127.0.0.1',0),partial(H,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        print('browser launched',flush=True)
        context = browser.new_context(viewport={'width':320,'height':480},is_mobile=True,has_touch=True,device_scale_factor=1)
        context.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base) else route.abort())
        context.add_init_script("window.hapticLog=[]; Object.defineProperty(navigator,'vibrate',{value(ms){hapticLog.push(ms);return true;},configurable:true});")
        page=context.new_page(); errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' and any(x in msg.text for x in ['GAME ERROR','animate:','Unhandled promise']) else None)
        page.goto(base,wait_until='domcontentloaded'); print('page ready',flush=True)
        page.locator('#settingsBtn').click(); panel=page.locator('#runner-settings')
        assert panel.evaluate('x=>x.open'); box=panel.bounding_box(); assert box['x']>=0 and box['y']>=0 and box['x']+box['width']<=320.1 and box['y']+box['height']<=480.1, box
        assert page.locator('#settingsSwipe').input_value()=='30'; assert page.locator('#settingsFps').input_value()=='60'; assert not page.locator('#settingsVibration').is_checked()
        page.locator('#settingsSwipe').select_option('18'); page.locator('#settingsVibration').check(); assert page.evaluate('hapticLog')==[20]
        # Set range controls with native input events; no direct preference-object manipulation.
        for selector,value in [('#settingsSound','0'),('#settingsMusic','35')]:
            page.locator(selector).evaluate('(el,value)=>{el.value=value;el.dispatchEvent(new Event("input",{bubbles:true}));}',value)
        page.locator('#settingsFps').select_option('30'); assert page.locator('#settingsMusicValue').inner_text()=='35%'; assert page.locator('#settingsSoundValue').inner_text()=='0%'
        page.keyboard.press('Escape'); assert not panel.evaluate('x=>x.open'); assert page.evaluate('document.activeElement.id')=='settingsBtn'; print('settings and keyboard close',flush=True)
        page.reload(wait_until='domcontentloaded'); page.locator('#settingsBtn').click(); assert page.locator('#settingsSwipe').input_value()=='18'; assert page.locator('#settingsFps').input_value()=='30'; assert page.locator('#settingsSound').input_value()=='0'; assert page.locator('#settingsMusic').input_value()=='35'; assert page.locator('#settingsVibration').is_checked()
        page.keyboard.press('p'); assert page.evaluate('gameState')=='menu'; page.locator('#settingsClose').click(); print('prefs persisted',flush=True)
        page.set_viewport_size({'width':640,'height':300}); page.locator('#settingsBtn').click(); box=panel.bounding_box(); assert box['x']>=0 and box['y']>=0 and box['x']+box['width']<=640.1 and box['y']+box['height']<=300.1; assert panel.evaluate('x=>x.scrollHeight>x.clientHeight'); page.locator('#settingsClose').click()
        page.set_viewport_size({'width':360,'height':720});print('short viewport scroll',flush=True)
        samples=page.evaluate('''() => {
          const originals={raf:window.requestAnimationFrame,step:simulateFrame,clock,renderer,camera,debt:simulationDebt,next:nextRenderAt,fps:runnerSettings.fps};
          const result=[];
          try {
            window.requestAnimationFrame=()=>0;camera={};clock={getDelta:()=>1/120};
            for(const fps of [30,60]) {
              let ticks=0,draws=0,elapsed=0; simulateFrame=dt=>{ticks++;elapsed+=dt;};renderer={render:()=>draws++};
              runnerSettings.fps=fps;simulationDebt=0;nextRenderAt=null;
              for(let i=0;i<120;i++) animate(i*1000/120);
              result.push({fps,ticks,draws,elapsed});
            }
          } finally { window.requestAnimationFrame=originals.raf;simulateFrame=originals.step;clock=originals.clock;renderer=originals.renderer;camera=originals.camera;simulationDebt=originals.debt;nextRenderAt=originals.next;runnerSettings.fps=originals.fps; }
          return result;
        }''')
        assert [(x['fps'],x['ticks'],x['draws']) for x in samples]==[(30,60,30),(60,60,60)],samples; assert all(abs(x['elapsed']-1)<1e-8 for x in samples),samples; print('deterministic FPS',samples,flush=True)
        page.locator('#pbtn').click(); page.wait_for_function('running && isGameInitialized && !!renderer',timeout=30000); print('game started',flush=True)
        lane=page.evaluate('''() => {const target=document.body; const fire=(type,x,y)=>{const t=new Touch({identifier:1,target,clientX:x,clientY:y});document.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:type==='touchstart'?[t]:[],changedTouches:[t]}));};const before=pLane;fire('touchstart',100,200);fire('touchend',121,200);return {before,after:pLane,haptics:hapticLog};}''')
        assert lane['before']!=lane['after'],lane;assert 10 in lane['haptics']; page.locator('#pauseBtn').click();assert page.evaluate('gameState')=='paused'; page.locator('#settingsBtn').click();page.locator('#settingsVibration').uncheck();page.locator('#settingsSwipe').select_option('50');page.locator('#settingsFps').select_option('60');page.locator('#settingsClose').click();page.locator('#pbtn').click();assert page.evaluate('gameState')=='playing';assert page.evaluate('runnerSettings.fps')==60;page.locator('#pauseBtn').click();print('real game swipe/haptics/pause/resume succeeded',flush=True)
        assert not errors,errors
        context.close();browser.close()
finally:
    server.shutdown()
