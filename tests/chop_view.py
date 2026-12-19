# 需先跑 node dev/server.mjs 8787；用法 python3 tests/chop_view.py
# 模擬使用者實拍：直立 → 0.25 秒劈到朝下（beta 90→-10）→ 底部停 0.4 秒 → 0.3 秒舉回直立。視角 pitch 全程要維持≈0
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]); errs=[]
        scr = await b.new_page(viewport={"width":640,"height":360}); scr.on("pageerror", lambda e: errs.append(str(e)[:200]))
        await scr.goto("http://localhost:8787/?art=moss&quality=lite"); await scr.wait_for_function("window.__game && __game.W", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width":390,"height":800}, has_touch=True, is_mobile=True)
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(800)
        await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(800)
        P = "Math.round(__game.P.pitch*180/Math.PI)"
        worst = 0
        seq = [(90 - 100*i/7, 36) for i in range(8)] + [(-10, 400)] + [(-10 + 100*i/9, 33) for i in range(10)] + [(90, 600)]
        for i, (beta, ms) in enumerate(seq):
            await ph.evaluate(f"__phone.orient(0,{beta},0)")
            if i == 7: await ph.evaluate("__phone.feed(Gesture.synth('swing-down'))"); await scr.wait_for_timeout(150); print('after gesture: armed', await scr.evaluate("[__game.aim.armed, !!__game.aim.preQ, __game.aim.frozen]"))   # 劈到底附近手勢觸發
            for _ in range(max(1, ms // 100)):
                await scr.wait_for_timeout(min(ms, 100)); v = await scr.evaluate(P); worst = max(worst, abs(v))
        print('worst view pitch during chop', worst, '° | after', await scr.evaluate(P), '°')
        await ph.evaluate("__phone.orient(0,60,0)"); await scr.wait_for_timeout(900); print('slow look down 30° ->', await scr.evaluate(P), '°')
        print('errors', errs[:3]); await b.close()
asyncio.run(main())
