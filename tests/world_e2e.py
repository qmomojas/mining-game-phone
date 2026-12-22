# 需要 playwright。three.js 從 /tmp/t128 本機副本載入（沒有網路的環境用）；有網路可拿掉 route。
# 先跑 node dev/server.mjs 8787
import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def route(pg):
    await pg.route("**/three.min.js", lambda r: r.fulfill(path="/tmp/t128/package/build/three.min.js", content_type="application/javascript"))
    await pg.route("**/three@0.128.0/examples/js/**", lambda r: r.fulfill(path="/tmp/t128/package/examples/js/" + r.request.url.split("/examples/js/")[1], content_type="application/javascript"))
    await pg.route("**/qrcode-generator**", lambda r: r.fulfill(body="", content_type="application/javascript"))
PROBE = "(()=>{const W=__game.W; let s=0; for(let z=-2;z<=2;z+=0.5) for(let y=0.5;y<3;y+=0.5) s+=Math.max(0,W.sample(0,y,window.__wz+z)); return s.toFixed(3);})()"
async def open_screen(b, errs, tag):
    pg = await b.new_page(viewport={"width":800,"height":450}); await route(pg)
    pg.on("pageerror", lambda e: errs.append(tag+':'+str(e)[:300]))
    await pg.goto("http://localhost:8787/mine.html"); await pg.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]); errs=[]
        A = await open_screen(b, errs, 'A'); B = await open_screen(b, errs, 'B')
        print('seeds', await A.evaluate("__game.WI.seed"), await B.evaluate("__game.WI.seed"))
        # 兩邊同一個地點的礦脈要一樣
        same = "(()=>{const W=__game.W; let h=0; for(let x=-30;x<30;x+=3.7) for(let z=-30;z<30;z+=4.1) { const [d,t]=W.oreProx(x,-3,z); h=(h*31 + Math.round(d*100) + t*7)%1000000007; } return h;})()"
        print('ore layout hash A/B', await A.evaluate(same), await B.evaluate(same))
        # A 挖牆
        await A.evaluate("(()=>{let z=8; while(__game.W.sample(0,1.7,z)<=0 && z<40) z+=0.2; window.__wz=z; __game.P.pos.set(0,0.05,z-2.2);})()")
        wz = await A.evaluate("window.__wz"); await B.evaluate(f"window.__wz={wz}")
        a0, b0 = await A.evaluate(PROBE), await B.evaluate(PROBE)
        for i in range(4): await A.evaluate("__game.swing()"); await A.wait_for_timeout(700)
        await B.wait_for_timeout(800)
        a1, b1 = await A.evaluate(PROBE), await B.evaluate(PROBE)
        print('rock in front  A', a0, '->', a1, ' B', b0, '->', b1)
        print('A chip:', await A.inner_text('#world'))
        # B 重新整理：同一個種子、挖過的還在
        await B.reload(); await B.wait_for_function("window.__game && __game.W && __game.WI.online && __game.WI.applied>0", timeout=120000); await B.evaluate(f"window.__wz={wz}")
        print('B after reload seed', await B.evaluate("__game.WI.seed"), 'rock', await B.evaluate(PROBE), 'applied', await B.evaluate("__game.WI.applied"))
        seed_before = await A.evaluate("__game.WI.seed")
        await b.close()
        # 重開伺服器：種子和紀錄都要還在
        subprocess.run("pkill -f 'dev/server.mjs'", shell=True); time.sleep(0.8)
        subprocess.Popen("cd /home/claude/mining-game-phone && nohup node dev/server.mjs 8787 > /tmp/devsrv.log 2>&1 &", shell=True); time.sleep(1)
        b = await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        C = await open_screen(b, errs, 'C'); await C.wait_for_function("__game.WI.applied>0", timeout=60000); await C.evaluate(f"window.__wz={wz}")
        print('after server restart seed', await C.evaluate("__game.WI.seed"), '(was', seed_before, ') rock', await C.evaluate(PROBE))
        print("errors:", errs[:6]); await b.close()
asyncio.run(main())
