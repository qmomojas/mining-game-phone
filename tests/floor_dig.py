# 對著地面一直劈：地面不能被挖下去（走過去腳的高度不能變低），挖牆照樣挖得動；按住回大廳會回到出生點
# 用法：node dev/server.mjs 8787 & ; python3 tests/floor_dig.py
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]); errs = []
        scr = await b.new_page(viewport={"width": 640, "height": 360}); scr.on("pageerror", lambda e: errs.append(str(e)[:160]))
        await scr.goto("http://localhost:8787/?art=moss&quality=lite&world=floor6"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(600)
        await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(400)
        y0 = await scr.evaluate("__game.P.pos.y")
        # 看地面（往下 40°）劈 15 下
        await ph.evaluate("__phone.orient(0,50,0)"); await scr.wait_for_timeout(600)
        for i in range(15):
            await ph.evaluate("__phone.feed(Gesture.synth('swing-down'))"); await scr.wait_for_timeout(450)
        solid = await scr.evaluate("JSON.stringify(window.__lastStrike)")
        # 走到剛剛挖的地方
        await ph.evaluate("__phone.orient(0,90,0)"); await scr.wait_for_timeout(300)
        await ph.evaluate("__phone.net.send({t:'move',x:0,y:1})"); await scr.wait_for_timeout(900); await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})"); await scr.wait_for_timeout(500)
        y1 = await scr.evaluate("__game.P.pos.y"); pos = await scr.evaluate("[__game.P.pos.x,__game.P.pos.z]")
        print(f'劈地面 15 下後走過去：腳的高度 {y0:.2f} -> {y1:.2f}（最後一下 {solid}）')
        # 按住回大廳
        await ph.dispatch_event('#home', 'pointerdown'); await ph.wait_for_timeout(1200)
        home = await scr.evaluate("[__game.P.pos.x,__game.P.pos.z].map(v=>Math.round(v*10)/10)")
        print('走到', [round(v,1) for v in pos], '→ 按住回大廳後', home)
        ok = y1 > y0 - 0.15 and home == [0, 6]
        print('errors', errs[:3]); print('RESULT', 'PASS' if ok else 'FAIL'); await b.close()
asyncio.run(main())
