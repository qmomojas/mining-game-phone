# 完整一輪：挖礦 → 收購站賣掉 → 鍛造坊（切割、開刃、錘擊、淬火）→ 換上新鎬；另一位玩家進來看得到彼此
# 用法：node dev/server.mjs 8787 & ; python3 tests/economy_e2e.py   （用本機伺服器的 dev-give 補材料，正式伺服器沒有）
import asyncio, math, json, random
from playwright.async_api import async_playwright
WORLD = 'eco' + str(random.randint(100, 999))
ARGS = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
def q(axis, deg):   # 手機相對歸零的轉動（手機座標）
    h = math.radians(deg) / 2; v = [0, 0, 0]; v['xyz'.index(axis)] = math.sin(h); return v + [math.cos(h)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS); errs = []; out = {}
        ctx = await b.new_context(); scr = await ctx.new_page(); await scr.set_viewport_size({"width": 960, "height": 540}); scr.on("pageerror", lambda e: errs.append('S:' + str(e)[:160]))
        await scr.goto(f"http://localhost:8787/?art=moss&quality=lite&world={WORLD}"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online && __game.me", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await ctx.new_page(); await ph.set_viewport_size({"width": 390, "height": 800}); ph.on("pageerror", lambda e: errs.append('P:' + str(e)[:160]))
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(700)
        await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(400)
        out['開始'] = await scr.evaluate("[__game.me.gold, __game.me.ore, __game.me.pick.name]")
        # 1) 挖礦：走到閃光前劈（用力劈 s=1）
        for it in range(300):
            st = await scr.evaluate("""(()=>{const g=__game,n=g.nearest,P=g.P; if(!n) return null; const dx=n.p.x-P.pos.x,dz=n.p.z-P.pos.z,dy=n.p.y-(P.pos.y+1.62); let d=Math.atan2(-dx,-dz)-P.yaw; d=Math.atan2(Math.sin(d),Math.cos(d)); return {d, dist:Math.hypot(dx,dz), pitch:Math.atan2(dy,Math.hypot(dx,dz)), ore:g.me.ore.reduce((a,b)=>a+b,0)};})()""")
            if st and st['ore'] >= 3: break
            if not st: await ph.evaluate("__phone.net.send({t:'move',x:0.4,y:0.7})"); await scr.wait_for_timeout(200); continue
            if st['dist'] > 2.6 or abs(st['d']) > 0.4:
                await ph.evaluate(f"__phone.net.send({{t:'move',x:{max(-1,min(1,-st['d']*1.5)):.2f},y:{1 if abs(st['d'])<0.5 and st['dist']>2.6 else 0}}})"); await scr.wait_for_timeout(120); continue
            await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
            await ph.evaluate(f"__phone.orient({math.degrees(st['d']):.1f},{90+math.degrees(st['pitch']):.1f},0)"); await scr.wait_for_timeout(500)
            await ph.evaluate("__phone.net.send({t:'g',type:'swing',dir:'down',s:1})"); await scr.wait_for_timeout(700)
            await ph.evaluate("__phone.orient(0,90,0)"); await ph.click('#zero'); await scr.wait_for_timeout(300)
        out['挖完（伺服器記的背包）'] = await scr.evaluate("__game.me.ore")
        # 2) 回大廳 → 走到收購站 → 手機按全賣
        await ph.dispatch_event('#home', 'pointerdown'); await ph.wait_for_timeout(1300)
        await scr.evaluate("(()=>{const P=__game.P; P.pos.set(3.4, P.pos.y, 3.6);})()"); await scr.wait_for_timeout(800)
        out['站點'] = await scr.evaluate("__game.station")
        await ph.wait_for_selector('#panel button[data-a=sell]', timeout=4000)
        g0 = await scr.evaluate("__game.me.gold")
        for t in range(1, 5):
            btn = ph.locator(f'#panel button[data-a=sell][data-ore="{t}"][data-n=all]')
            if await btn.count() and await btn.is_enabled(): await btn.click(); await scr.wait_for_timeout(400)
        out['賣礦'] = f"{g0} → {await scr.evaluate('__game.me.gold')} 金幣，背包 {await scr.evaluate('__game.me.ore')}"
        # 3) 鍛造：補材料（只有本機伺服器能補）→ 鍛造坊 → 選翠晶
        await scr.evaluate("__game.W && 0"); await scr.evaluate("window.__wn = true")
        await scr.evaluate("(()=>{ })()")
        await scr.evaluate("__game.devGive && __game.devGive(20, 2000)")
        await scr.wait_for_timeout(500)
        await scr.evaluate("(()=>{const P=__game.P; P.pos.set(-3.4, P.pos.y, 3.6);})()"); await scr.wait_for_timeout(800)
        out['站點2'] = await scr.evaluate("__game.station")
        await ph.wait_for_selector('#panel button[data-a=forgeStart][data-mat="2"]:not([disabled])', timeout=4000); await ph.click('#panel button[data-a=forgeStart][data-mat="2"]')
        await scr.wait_for_function("__game.forgeStep === 'cut'", timeout=4000)
        # 切割：手機大致拿穩（小幅晃動），11 秒
        for i in range(48):
            await scr.evaluate(f"__game.msg({{t:'q', q:{json.dumps(q('z', math.sin(i/3)*4))}}})"); await scr.wait_for_timeout(240)
        await scr.wait_for_function("__game.forgeStep === 'edge'", timeout=6000); out['切割'] = await scr.evaluate("__game.me.forge && __game.me.forge.cut")
        # 開刃：左右轉掃過整條刀刃，頂端往前壓 30°，太燙就抬起來
        t0 = 0
        for i in range(120):
            yaw = math.sin(i / 9) * 32; pitch = -28 if (i // 14) % 3 != 2 else 0
            qq = q('y', yaw); qp = q('x', pitch)
            # 先 yaw 再 pitch：q = qy * qx
            x1, y1, z1, w1 = qq; x2, y2, z2, w2 = qp
            comb = [w1*x2 + x1*w2 + y1*z2 - z1*y2, w1*y2 - x1*z2 + y1*w2 + z1*x2, w1*z2 + x1*y2 - y1*x2 + z1*w2, w1*w2 - x1*x2 - y1*y2 - z1*z2]
            await scr.evaluate(f"__game.msg({{t:'q', q:{json.dumps(comb)}}})"); await scr.wait_for_timeout(180)
            if await scr.evaluate("__game.forgeStep") == 'hammer': break
        await scr.wait_for_function("__game.forgeStep === 'hammer'", timeout=20000); out['開刃'] = await scr.evaluate("__game.me.forge && [__game.me.forge.edge]")
        await scr.screenshot(path='/tmp/eco_hammer.png')
        # 錘擊：敲 2 錘（每次等光圈到中間附近）
        hits = []
        for k in range(2):
            await scr.wait_for_function("__game.fuiPhase != null && (__game.fuiPhase > 0.93 || __game.fuiPhase < 0.03)", timeout=5000, polling=10)
            await scr.evaluate("__game.msg({t:'g', type:'swing', dir:'down', s:0.65})"); await scr.wait_for_timeout(900)
            hits.append(await scr.evaluate("__game.me.forge ? '+' + __game.me.forge.q : '爆了'"))
            if hits[-1] == '爆了': break
        out['錘擊'] = hits
        if hits[-1] != '爆了':
            await ph.wait_for_selector('#panel button[data-a=quench]', timeout=4000); await ph.click('#panel button[data-a=quench]')
            await scr.wait_for_function("__game.forgeStep === 'quench'", timeout=4000)
            for i in range(10): await scr.evaluate(f"__game.msg({{t:'q', q:{json.dumps(q('x', -80))}}})"); await scr.wait_for_timeout(200)
            await scr.wait_for_function("!__game.forgeStep", timeout=10000)
        out['新鎬'] = await scr.evaluate("[__game.me.pick.name, __game.me.stats.power, __game.me.frag]")
        # 4) 第二位玩家進來（另一台電腦＝另一個瀏覽器設定檔）
        ctx2 = await b.new_context(); s2 = await ctx2.new_page(); await s2.set_viewport_size({"width": 640, "height": 360}); s2.on("pageerror", lambda e: errs.append('S2:' + str(e)[:160]))
        await s2.goto(f"http://localhost:8787/?art=moss&quality=lite&world={WORLD}"); await s2.wait_for_function("window.__game && __game.W && __game.me", timeout=120000)
        await s2.evaluate("(()=>{const P=__game.P; P.pos.set(-1, P.pos.y, 5);})()"); await scr.wait_for_timeout(1500)
        out['看得到別人'] = [await scr.evaluate("__game.others"), await s2.evaluate("__game.others")]
        out['兩人不同帳本'] = await s2.evaluate("__game.me.pid") != await scr.evaluate("__game.me.pid")
        await scr.screenshot(path='/tmp/eco_end.png')
        for k, v in out.items(): print(f'{k}: {v}')
        print('errors', errs[:4]); await b.close()
asyncio.run(main())
