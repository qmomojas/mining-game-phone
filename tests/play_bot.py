# 機器人只用手機輸入從出生點挖到礦（用法：python3 tests/play_bot.py 世界名 瞄準誤差度數）；需先跑 node dev/server.mjs 8787 和 playwright
# 機器人只用手機的輸入（搖桿、手機方向、揮鎬手勢）從出生點去挖到礦，量測要多久、揮幾下
import asyncio, math, sys
from playwright.async_api import async_playwright
SEED_WORLD = sys.argv[1] if len(sys.argv) > 1 else 'bot1'
NOISE = float(sys.argv[2]) if len(sys.argv) > 2 else 0
import random; random.seed(7)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]); errs=[]
        scr = await b.new_page(viewport={"width":960,"height":540}); scr.on("pageerror", lambda e: errs.append('S:'+str(e)[:200]))
        await scr.goto(f"http://localhost:8787/?art=moss&world={SEED_WORLD}"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width":390,"height":800}, has_touch=True, is_mobile=True); ph.on("pageerror", lambda e: errs.append('P:'+str(e)[:200]))
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(800)
        await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(500)
        swings = 0; t0 = asyncio.get_event_loop().time(); log=[]
        for it in range(400):
            st = await scr.evaluate("""(()=>{const g=__game, n=g.nearest, P=g.P; if(!n) return null; const dx=n.p.x-P.pos.x, dz=n.p.z-P.pos.z, dy=n.p.y-(P.pos.y+1.62);
              const want=Math.atan2(-dx,-dz); let diff=want-P.yaw; diff=Math.atan2(Math.sin(diff),Math.cos(diff)); return {diff, dist:Math.hypot(dx,dz), pitch:Math.atan2(dy,Math.hypot(dx,dz)), bag:g.bag.reduce((a,b)=>a+b,0)};})()""")
            if st and st['bag'] > 0: break
            if not st:
                await ph.evaluate("__phone.net.send({t:'move',x:0.5,y:0.6})"); await scr.wait_for_timeout(250); continue
            if st['dist'] > (3.4 if NOISE else 2.4):
                x = max(-1, min(1, -st['diff'] * 1.5)); y = 1 if abs(st['diff']) < 0.6 else 0
                await ph.evaluate(f"__phone.net.send({{t:'move',x:{x:.2f},y:{y}}})"); await scr.wait_for_timeout(150); continue
            await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
            if abs(st['diff']) > 0.5:
                await ph.evaluate(f"__phone.net.send({{t:'move',x:{max(-1,min(1,-st['diff']*1.5)):.2f},y:0}})"); await scr.wait_for_timeout(150); continue
            # 用手機方向把視線對準閃光（左右也微調），再劈
            yawdeg = math.degrees(st['diff']) + random.uniform(-NOISE, NOISE); pitchdeg = math.degrees(st['pitch']) + random.uniform(-NOISE, NOISE)
            await ph.evaluate(f"__phone.orient({yawdeg:.1f},{90+pitchdeg:.1f},0)"); await scr.wait_for_timeout(700)
            await ph.evaluate("__phone.feed(Gesture.synth('swing-down'))"); swings += 1; await scr.wait_for_timeout(500)
            await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(300)
            if swings >= 40: break
        el = asyncio.get_event_loop().time() - t0
        bag = await scr.evaluate("JSON.stringify(__game.bag)")
        print(f'world {SEED_WORLD}: swings {swings}, sim time {el:.0f}s, bag {bag}, steps', await scr.evaluate("[...document.querySelectorAll('#steps li')].map(l=>l.className||'-').join(',')"))
        await scr.screenshot(path=f"/tmp/bot_{SEED_WORLD}.png")
        print('errors', errs[:4]); await b.close()
asyncio.run(main())
