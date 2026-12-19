# 往岩壁裡挖隧道：挖出來的洞要能走進去（地面跟腳一樣平），一路往前挖
# 用法：node dev/server.mjs 8787 & ; python3 tests/tunnel.py [世界名]
import asyncio, sys, math, re
from playwright.async_api import async_playwright
WORLD = sys.argv[1] if len(sys.argv) > 1 else 'tun1'
SIM = re.search(r'SIM = r"""(.*?)"""', open('tests/human_sim.py').read(), re.S).group(1)   # 擬真手機（持續送姿態和動作）
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]); errs = []
        scr = await b.new_page(viewport={"width": 640, "height": 360}); scr.on("pageerror", lambda e: errs.append(str(e)[:160]))
        await scr.goto(f"http://localhost:8787/?art=moss&quality=lite&world={WORLD}"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(600)
        await ph.evaluate(SIM); await ph.wait_for_timeout(500); await ph.click('#zero'); await scr.wait_for_timeout(400)
        # 找最近的牆：轉一圈看水平方向哪裡最快碰到岩壁
        # 要「直立的岩壁」：腳邊 0.3 m 和頭上 2.4 m 的水平射線打到的距離差不多（不是緩坡）
        wall = await scr.evaluate("""(()=>{const g=__game,P=g.P,T=THREE; let best=null; for(let a=0;a<360;a+=5){const y=a*Math.PI/180, d=new T.Vector3(-Math.sin(y),0,-Math.cos(y)), lo=g.W.raycast(new T.Vector3(P.pos.x,P.pos.y+0.3,P.pos.z), d, 30), hi=g.W.raycast(new T.Vector3(P.pos.x,P.pos.y+2.4,P.pos.z), d, 30);
          if(lo&&hi&&Math.abs(lo.t-hi.t)<0.8&&(!best||lo.t<best.t)) best={t:lo.t,yaw:y,p:[lo.p.x,lo.p.z]};} return best;})()""")
        print('wall', wall)
        await scr.evaluate(f"__game.P.yaw = __game.aim.base = __game.aim.yawT = {wall['yaw']}")
        await ph.click('#zero'); await scr.wait_for_timeout(300)
        await scr.evaluate(f"__game.P.yaw = __game.aim.base = __game.aim.yawT = {wall['yaw']}")
        y0 = await scr.evaluate("__game.P.pos.y")
        start = await scr.evaluate("[__game.P.pos.x,__game.P.pos.z]")
        FWD = "(()=>{const g=__game,P=g.P,T=THREE,y=%f; const h=g.W.raycast(new T.Vector3(P.pos.x,P.pos.y+0.6,P.pos.z), new T.Vector3(-Math.sin(y),0,-Math.cos(y)), 30); return h?h.t:99;})()" % wall['yaw']
        for step in range(14):
            for k in range(10):   # VR：走到準星（劈下去鎬尖會碰到的地方）落在岩壁上、不是地面為止
                r = await scr.evaluate("__game.reach"); fy = await scr.evaluate("__game.P.pos.y")
                if r and r['p'][1] > fy + 0.5: break
                await ph.evaluate("__phone.net.send({t:'move',x:0,y:0.6})"); await scr.wait_for_timeout(300); await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})"); await scr.wait_for_timeout(150)
            for k in range(2):
                r = await scr.evaluate("__game.reach"); deg = max(70, min(150, (r['deg'] if r else 95) + 25))
                await ph.evaluate(f"__sim.chop(1, {deg})"); await ph.wait_for_function("!__sim.busy", timeout=5000); await scr.wait_for_timeout(200)
        await ph.evaluate("__phone.net.send({t:'move',x:0,y:1})"); await scr.wait_for_timeout(1500); await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
        pos = await scr.evaluate("[__game.P.pos.x,__game.P.pos.y,__game.P.pos.z]")
        into = (pos[0] - wall['p'][0]) * -math.sin(wall['yaw']) + (pos[2] - wall['p'][1]) * -math.cos(wall['yaw'])
        print('   last', await scr.evaluate('JSON.stringify(window.__lastStrike)'), 'hard?', await scr.evaluate("document.getElementById('toast').textContent"))
        print(f'牆在 {wall["t"]:.1f} m 外；劈了 28 下後，人走進牆裡 {into:.1f} m，腳的高度 {y0:.2f} -> {pos[1]:.2f}')
        await scr.screenshot(path=f'/tmp/tunnel_{WORLD}.png')
        print('errors', errs[:3]); print('RESULT', 'PASS' if into > 1.5 and abs(pos[1] - y0) < 1.0 else 'FAIL'); await b.close()
asyncio.run(main())
