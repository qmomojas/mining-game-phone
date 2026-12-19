# 伺服器重開（或網路斷一下）：螢幕和手機要自己連回來，帳本、礦坑都在
# 用法：python3 tests/reconnect.py（會自己開關本機伺服器）
import asyncio, subprocess, time
from playwright.async_api import async_playwright
def start(): return subprocess.Popen(['node', 'dev/server.mjs', '8787'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
async def main():
    srv = start(); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]); errs = []
        scr = await b.new_page(viewport={"width": 640, "height": 360}); scr.on("pageerror", lambda e: errs.append(str(e)[:160]))
        await scr.goto("http://localhost:8787/?art=moss&quality=lite&world=recon1"); await scr.wait_for_function("window.__game && __game.W && __game.me", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True); ph.on("pageerror", lambda e: errs.append('P:' + str(e)[:160]))
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(800)
        await scr.evaluate("__game.devGive(2, 50)"); await scr.wait_for_timeout(500)
        before = await scr.evaluate("[__game.me.gold, __game.padOn]")
        srv.kill(); srv.wait(); await scr.wait_for_timeout(1500)
        down = await scr.evaluate("[__game.WI.online, __game.padOn]")
        srv = start(); await scr.wait_for_timeout(6000)
        after = await scr.evaluate("[__game.me && __game.me.gold, __game.padOn, document.getElementById('world').textContent]")
        await ph.evaluate("__phone.net.send({t:'move',x:0,y:1})"); await scr.wait_for_timeout(600); moved = await scr.evaluate("__game.P.move")
        print('斷線前 [金幣, 手機連著]', before, '| 斷線時', down, '| 伺服器回來 6 秒後', after, '| 手機搖桿還能用', moved)
        print('errors', errs[:3]); print('RESULT', 'PASS' if after[0] == before[0] and after[1] and moved == 1 else 'FAIL')
        await b.close()
    srv.kill()
asyncio.run(main())
