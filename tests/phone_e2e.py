# 需要 playwright。three.js 從 /tmp/t128 本機副本載入（沒有網路的環境用）；有網路可拿掉 route。
# 先跑 node dev/server.mjs 8787
import asyncio, json, sys
from playwright.async_api import async_playwright
async def route(pg):
    await pg.route("**/three.min.js", lambda r: r.fulfill(path="/tmp/t128/package/build/three.min.js", content_type="application/javascript"))
    await pg.route("**/three@0.128.0/examples/js/**", lambda r: r.fulfill(path="/tmp/t128/package/examples/js/" + r.request.url.split("/examples/js/")[1], content_type="application/javascript"))
    await pg.route("**/qrcode-generator**", lambda r: r.fulfill(body="", content_type="application/javascript"))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        scr = await b.new_page(viewport={"width":1280,"height":720}); errs=[]
        await route(scr); scr.on("pageerror", lambda e: errs.append('S:'+str(e)[:300])); scr.on("console", lambda m: m.type=="error" and errs.append('SC:'+m.text[:200]))
        t0 = asyncio.get_event_loop().time()
        await scr.goto("http://localhost:8787/mine.html"); await scr.wait_for_function("window.__game && __game.W", timeout=300000)
        print('screen ready s', round(asyncio.get_event_loop().time()-t0,1), await scr.evaluate("'code '+__game.code+' chunks '+__game.W.loaded+' meshes '+__game.W.meshes.length"))
        await scr.wait_for_timeout(3000); await scr.screenshot(path="/tmp/pc_pair.png")
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width":390,"height":780}, has_touch=True, is_mobile=True)
        ph.on("pageerror", lambda e: errs.append('P:'+str(e)[:300]))
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.wait_for_timeout(500)
        print('phone url', ph.url, 'code field', await ph.input_value('#code'))
        await ph.click('#go'); await ph.wait_for_timeout(1500)
        print('phone net:', await ph.evaluate("(()=>{const n=__phone.net; return n? 'alive '+n.alive : 'no net';})()"), 'start hidden', await ph.evaluate("document.getElementById('start').className"), await ph.inner_text('#why'))
        print('phone conn:', await ph.inner_text('#conn'), '| screen chip:', await scr.inner_text('#link'))
        await ph.screenshot(path="/tmp/phone_pad.png")
        # 揮鎬：餵合成波形
        before = await scr.evaluate("__game.W.sample(__game.P.pos.x, 1.6, __game.P.pos.z-2)")
        await scr.evaluate("(()=>{let z=8; while(__game.W.sample(0,1.7,z)<=0 && z<40) z+=0.2; window.__wz=z; __game.P.pos.set(0,0.05,z-2.2);})()")   # 面向大廳北牆
        await scr.wait_for_timeout(800)
        pre = await scr.evaluate("(()=>{const c=__game.P.pos; let n=0; for(let z=window.__wz;z<window.__wz+3;z+=0.3) if(__game.W.sample(0,1.6,z)>0) n++; return n;})()")
        for i in range(6):
            await ph.evaluate("__phone.feed(Gesture.synth('swing-down'))"); await scr.wait_for_timeout(700)
        post = await scr.evaluate("(()=>{let n=0; for(let z=window.__wz;z<window.__wz+3;z+=0.3) if(__game.W.sample(0,1.6,z)>0) n++; return n;})()")
        print('solid samples ahead before/after', pre, post)
        print('dbg', await scr.evaluate("(()=>{const g=__game, P=g.P; const o=new THREE.Vector3(P.pos.x,P.pos.y+1.62,P.pos.z); const d=new THREE.Vector3(-Math.sin(P.yaw)*Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw)*Math.cos(P.pitch)); const h=g.W.raycast(o,d,3.6); const r=g.swing(); return 'yaw '+P.yaw.toFixed(2)+' pitch '+P.pitch.toFixed(2)+' hit '+(h?h.t.toFixed(2):'none')+' swingStarted '+r;})()"))
        await scr.wait_for_timeout(800)
        print('after direct swing', await scr.evaluate("(()=>{let n=0; for(let z=window.__wz;z<window.__wz+3;z+=0.3) if(__game.W.sample(0,1.6,z)>0) n++; return n;})()"))
        print('phone flash:', await ph.inner_text('#flash'))
        print('screen pos', await scr.evaluate("JSON.stringify(__game.P.pos)"), 'bag', await scr.evaluate("JSON.stringify(__game.bag)"))
        await scr.wait_for_timeout(500); await scr.screenshot(path="/tmp/pc_dig.png")
        print("errors:", errs[:8]); await b.close()
asyncio.run(main())
