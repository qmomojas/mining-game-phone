# 三種玩法都要能從頭玩到尾、每個畫面都要出得去：
#   A 只有鍵盤滑鼠（沒手機）　B 手機沒有陀螺儀（只能用搖桿和按鈕）　C 手機有陀螺儀（擬真手機）
# 檢查：賣礦、開始鍛造、鍛造中途暫停離開（Esc／✕／手機按鈕）、走開、回來繼續、四步驟做完、換上新鎬、面板開關
# 用法：node dev/server.mjs 8787 & ; python3 tests/controls_e2e.py   （用本機伺服器的 dev-give 補材料）
import asyncio, random, re
from playwright.async_api import async_playwright
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
SIM = re.search(r'SIM = r"""(.*?)"""', open('tests/human_sim.py').read(), re.S).group(1)
R = {}
def check(name, ok, info=''):
    R[name] = ok; print(('PASS ' if ok else 'FAIL ') + name + (f'　{info}' if info else ''))

async def screen(b, tag):
    ctx = await b.new_context(); s = await ctx.new_page(); await s.set_viewport_size({"width": 1100, "height": 620}); errs = []
    s.on("pageerror", lambda e: errs.append(str(e)[:160]))
    await s.goto(f"http://localhost:8787/?art=moss&quality=lite&world=ctl{tag}{random.randint(100,999)}"); await s.wait_for_function("window.__game && __game.W && __game.me", timeout=120000)
    return ctx, s, errs
async def goto(s, kind):
    x = -4 if kind == 'sell' else 4
    await s.evaluate(f"(()=>{{const P=__game.P; P.pos.set({x}, P.pos.y, 9.2);}})()"); await s.wait_for_function(f"__game.station === '{kind}'", timeout=4000)
async def forge_steps(s, drive):
    # drive(step) 負責那一步的操作；回傳每步有沒有完成
    for step in ['cut', 'edge']:
        await s.wait_for_function(f"__game.forgeStep === '{step}'", timeout=8000)
        await drive(step)
    await s.wait_for_function("__game.forgeStep === 'hammer'", timeout=30000)
    await drive('hammer')
    await s.wait_for_function("!__game.forgeStep || __game.forgeStep === 'quench'", timeout=8000)
    if await s.evaluate("__game.forgeStep") == 'quench': await drive('quench')
    await s.wait_for_function("!__game.forgeStep", timeout=15000)

async def mode_a(b):
    ctx, s, errs = await screen(b, 'a'); await s.click('#kb', force=True); await s.wait_for_timeout(300)
    await s.evaluate("__game.devGive(12, 3000)"); await s.wait_for_timeout(500)
    await s.keyboard.press('KeyH'); await s.wait_for_timeout(300)
    await goto(s, 'sell'); await s.wait_for_selector('#pcPanel:not(.hidden)')
    await s.evaluate("document.getElementById('c').requestPointerLock && 0"); await s.keyboard.press('KeyE'); await s.wait_for_timeout(200)   # 鍵盤玩家：按 E 放開滑鼠再點
    g0 = await s.evaluate("__game.me.gold"); await s.click('#pcPanel button[data-a=sell][data-ore="1"][data-n=all]', force=True); await s.wait_for_timeout(500)
    check('A 鍵盤：收購站面板賣礦', await s.evaluate("__game.me.gold") > g0)
    await s.keyboard.press('KeyE'); await s.wait_for_timeout(150); hid = await s.is_hidden('#pcPanel'); await s.keyboard.press('KeyE'); await s.wait_for_timeout(150)
    hid = hid and await s.is_visible('#pcPanel')
    await s.keyboard.press('Escape'); await s.wait_for_timeout(150)
    check('A 鍵盤：E 開關、Esc 關面板', hid and await s.is_hidden('#pcPanel'))
    await goto(s, 'forge'); await s.wait_for_selector('#pcPanel button[data-a=forgeStart][data-mat="2"]:not([disabled])', timeout=4000)
    await s.click('#pcPanel button[data-a=forgeStart][data-mat="2"]', force=True); await s.wait_for_function("__game.forgeStep === 'cut'", timeout=4000)
    check('A 鍵盤：鍛造畫面有 ✕ 可以離開', await s.is_visible('#forgeX'))
    await s.keyboard.press('Escape'); await s.wait_for_timeout(300)
    check('A 鍵盤：Esc 暫停離開鍛造', not await s.evaluate("__game.forgeStep") and await s.evaluate("!!__game.me.forge"))
    p0 = await s.evaluate("__game.P.pos.z"); await s.keyboard.down('KeyS'); await s.wait_for_timeout(700); await s.keyboard.up('KeyS'); p1 = await s.evaluate("__game.P.pos.z")
    check('A 鍵盤：暫停後走得開', abs(p1 - p0) > 0.5, f'{p0:.1f}→{p1:.1f}')
    await goto(s, 'forge'); await s.wait_for_selector('#pcPanel button[data-a=forgeResume]', timeout=4000); await s.click('#pcPanel button[data-a=forgeResume]', force=True)
    await s.wait_for_function("__game.forgeStep === 'cut'", timeout=4000)
    p0 = await s.evaluate("__game.P.pos.z"); await s.keyboard.down('KeyW'); await s.wait_for_timeout(500); await s.keyboard.up('KeyW')
    check('A 鍵盤：鍛造中按 W 人不會走掉', abs(await s.evaluate("__game.P.pos.z") - p0) < 0.05)
    async def drive(step):
        if step == 'cut':
            for i in range(30): await s.keyboard.down('KeyD' if i % 6 < 3 else 'KeyA'); await s.wait_for_timeout(200); await s.keyboard.up('KeyD'); await s.keyboard.up('KeyA'); await s.wait_for_timeout(180)
        elif step == 'edge':
            box = {'x': 0, 'w': 1100}
            for i in range(60):
                if await s.evaluate("__game.forgeStep") != 'edge': break
                x = 200 + (i * 37) % 600; await s.mouse.move(x, 300); await s.mouse.down(); await s.wait_for_timeout(220); await s.mouse.up(); await s.wait_for_timeout(80)
                if await s.evaluate("__game.forgeStep") != 'edge': break
        elif step == 'hammer':
            await s.wait_for_function("__game.fuiPhase != null && (__game.fuiPhase > 0.93 || __game.fuiPhase < 0.03)", timeout=5000, polling=10); await s.keyboard.press('Space'); await s.wait_for_timeout(900)
            if await s.evaluate("__game.forgeStep") == 'hammer': await s.click('#pcPanel button[data-a=quench]', force=True)
        elif step == 'quench':
            await s.keyboard.down('Space'); await s.wait_for_timeout(1600); await s.keyboard.up('Space')
    try:
        await forge_steps(s, drive); check('A 鍵盤：四步驟做完換新鎬（或錘爆）', await s.evaluate("__game.me.pick.tier") == 2 or await s.evaluate("__game.me.exploded") > 0, await s.evaluate("[__game.me.pick.name, '爆炸次數', __game.me.exploded]"))
    except Exception as e: check('A 鍵盤：四步驟做完換新鎬', False, str(e)[:80] + ' 停在 ' + str(await s.evaluate('[__game.forgeStep, __game.me.forge && __game.me.forge.step, document.getElementById("toast").textContent]')))
    check('A 沒有錯誤', not errs, str(errs[:2])); await ctx.close()

async def mode_b(b):
    ctx, s, errs = await screen(b, 'b'); code = await s.evaluate("__game.code")
    ph = await ctx.new_page(); await ph.set_viewport_size({"width": 390, "height": 844}); perr = []; ph.on("pageerror", lambda e: perr.append(str(e)[:160]))
    await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await s.wait_for_function('__game.padOn', timeout=8000); await ph.wait_for_timeout(500)   # 沒有姿態事件＝沒陀螺儀
    await s.evaluate("__game.devGive(12, 3000)"); await s.wait_for_timeout(500)
    z0 = await s.evaluate("__game.P.pos.z"); await ph.evaluate("__phone.net.send({t:'move',x:0,y:1})"); await s.wait_for_timeout(700); await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
    check('B 沒陀螺儀：搖桿走得動', abs(await s.evaluate("__game.P.pos.z") - z0) > 0.5)
    n0 = await s.evaluate("window.__strikes || 0"); await ph.click('#tapDig'); await s.wait_for_timeout(1200)
    check('B 沒陀螺儀：按鈕揮鎬有動作', (await s.evaluate("window.__strikes || 0")) > n0 or await s.evaluate("document.getElementById('toast').textContent") != '')
    await goto(s, 'sell'); await ph.wait_for_selector('#panel button[data-a=sell][data-ore="1"][data-n=all]', timeout=4000)
    g0 = await s.evaluate("__game.me.gold"); await ph.click('#panel button[data-a=sell][data-ore="1"][data-n=all]'); await s.wait_for_timeout(500)
    check('B 手機面板賣礦', await s.evaluate("__game.me.gold") > g0)
    await ph.click('#panel button[data-a=close]'); await ph.wait_for_timeout(400); closed = await ph.is_hidden('#panel')
    await s.evaluate("(()=>{const P=__game.P; P.pos.set(0, P.pos.y, 6);})()"); await s.wait_for_timeout(500)
    check('B 手機面板「離開」收得起來', closed)
    await goto(s, 'forge'); await ph.wait_for_selector('#panel button[data-a=forgeStart][data-mat="2"]:not([disabled])', timeout=4000)
    # 手機面板是底部抽屜：內容可以捲、可以收起來；收起來搖桿露出來、推得動、走得開（使用者回報：面板蓋住搖桿、不能捲、走不開）
    await ph.screenshot(path='/tmp/phone_forge.png')
    sb = await ph.evaluate("(()=>{const b=document.querySelector('#panel .sheetBody'); return [b.scrollHeight > b.clientHeight, getComputedStyle(b).overflowY]})()")
    if sb[0]:
        await ph.evaluate("document.querySelector('#panel .sheetBody').scrollTop = 0"); bb = await ph.locator('#panel .sheetBody').bounding_box()
        await ph.mouse.move(bb['x'] + 30, bb['y'] + bb['height'] - 20); await ph.mouse.wheel(0, 300); await ph.wait_for_timeout(300)
        check('B 手機面板內容捲得動', await ph.evaluate("document.querySelector('#panel .sheetBody').scrollTop") > 0)
    await ph.click('#panel button[data-sheet]'); await ph.wait_for_timeout(200)
    st = await ph.evaluate("(()=>{const r=document.getElementById('stick').getBoundingClientRect(), e=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2); return [Math.round(r.height), !!(e && e.closest('#stick'))]})()")
    check('B 收起面板後搖桿露出來', st[0] > 150 and st[1], str(st))
    p0 = await s.evaluate("[__game.P.pos.x, __game.P.pos.z]"); bb = await ph.locator('#stick').bounding_box(); cx, cy = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
    await ph.mouse.move(cx, cy); await ph.mouse.down(); await ph.mouse.move(cx, cy + bb['height'] * 0.45, steps=4); await s.wait_for_function('__game.station === null', timeout=8000); await ph.mouse.up()
    p1 = await s.evaluate("[__game.P.pos.x, __game.P.pos.z]")
    check('B 收起後用搖桿走得開', ((p1[0]-p0[0])**2 + (p1[1]-p0[1])**2) ** 0.5 > 0.5 and await s.evaluate("__game.station") is None, f'{p0} → {p1}')
    await goto(s, 'forge');     await ph.wait_for_selector('#panel:not(.min) button[data-a=forgeStart][data-mat="2"]:not([disabled])', timeout=4000); await ph.click('#panel button[data-a=forgeStart][data-mat="2"]')
    await s.wait_for_function("__game.forgeStep === 'cut'", timeout=4000)
    txt = await ph.text_content('#panel'); check('B 手機說明改成用搖桿', '搖桿' in txt, txt[:40])
    await ph.click('#panel button[data-a=pause]'); await s.wait_for_timeout(300)
    check('B 手機「暫停離開」關掉鍛造畫面', not await s.evaluate("__game.forgeStep"))
    await ph.wait_for_selector('#panel button[data-a=forgeResume]', timeout=4000); await ph.click('#panel button[data-a=forgeResume]')
    async def drive(step):
        if step == 'cut':
            for i in range(28): await ph.evaluate(f"__phone.net.send({{t:'move',x:{0.4 if i % 6 < 3 else -0.4},y:0}})"); await s.wait_for_timeout(400)
            await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
        elif step == 'edge':
            for i in range(80):
                if await s.evaluate("__game.forgeStep") != 'edge': break
                x = ((i * 0.27) % 2) - 1; await ph.evaluate(f"__phone.net.send({{t:'move',x:{x:.2f},y:{0.9 if i % 4 != 3 else 0}}})"); await s.wait_for_timeout(250)
            await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
        elif step == 'hammer':
            await ph.wait_for_selector('#panel button[data-a=hammer]', timeout=4000)
            await s.wait_for_function("__game.fuiPhase != null && (__game.fuiPhase > 0.93 || __game.fuiPhase < 0.03)", timeout=5000, polling=10); await ph.click('#panel button[data-a=hammer]'); await s.wait_for_timeout(900)
            if await s.evaluate("__game.forgeStep") == 'hammer': await ph.click('#panel button[data-a=quench]')
        elif step == 'quench':
            btn = ph.locator('#panel button[data-hold]'); await btn.wait_for(timeout=4000); bb = await btn.bounding_box()
            await ph.mouse.move(bb['x'] + 20, bb['y'] + 10); await ph.mouse.down(); await ph.wait_for_timeout(1600); await ph.mouse.up()
    try:
        await forge_steps(s, drive); check('B 沒陀螺儀：四步驟做完換新鎬（或錘爆）', await s.evaluate("__game.me.pick.tier") == 2 or await s.evaluate("__game.me.exploded") > 0, await s.evaluate("[__game.me.pick.name, '爆炸次數', __game.me.exploded]"))
    except Exception as e: check('B 沒陀螺儀：四步驟做完換新鎬', False, str(e)[:120])
    check('B 沒有錯誤', not errs and not perr, str((errs + perr)[:2])); await ctx.close()

async def mode_c(b):
    ctx, s, errs = await screen(b, 'c'); code = await s.evaluate("__game.code")
    ph = await ctx.new_page(); await ph.set_viewport_size({"width": 390, "height": 844}); perr = []; ph.on("pageerror", lambda e: perr.append(str(e)[:160]))
    await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(400); await ph.evaluate(SIM); await ph.wait_for_timeout(600); await ph.click('#zero')
    await s.evaluate("__game.devGive(12, 3000)"); await s.wait_for_timeout(500)
    await goto(s, 'forge'); await ph.wait_for_selector('#panel button[data-a=forgeStart][data-mat="2"]:not([disabled])', timeout=4000); await ph.click('#panel button[data-a=forgeStart][data-mat="2"]')
    await s.wait_for_function("__game.forgeStep === 'cut'", timeout=4000)
    txt = await ph.text_content('#panel'); check('C 有陀螺儀：說明是轉手機', '方向盤' in txt, txt[:30])
    await s.click('#forgeX', force=True); await s.wait_for_timeout(300); check('C 電腦上的 ✕ 關掉鍛造畫面', not await s.evaluate("__game.forgeStep"))
    await goto(s, 'sell'); await s.wait_for_timeout(300); check('C 走到收購站，手機面板換成收購站', 'data-a="sell"' in (await ph.inner_html('#panel')))
    check('C 沒有錯誤', not errs and not perr, str((errs + perr)[:2])); await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS)
        for f in ([globals()[x] for x in __import__('sys').argv[1:]] or (mode_a, mode_b, mode_c)):
            try: await f(b)
            except Exception as e: check(f.__name__ + ' 跑完', False, str(e)[:200])
        await b.close()
    bad = [k for k, v in R.items() if not v]
    print('RESULT', 'PASS' if not bad else 'FAIL ' + '、'.join(bad))
asyncio.run(main())
