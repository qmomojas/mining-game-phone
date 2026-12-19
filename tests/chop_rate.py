# 劈的判定率：模擬手機連續劈 N 下（不同速度、從膝蓋或從頭旁邊開始），數手機送出幾次挖、幾次「再用力」
# 用法：node dev/server.mjs 8787 & ; python3 tests/chop_rate.py
import asyncio, sys, re
from playwright.async_api import async_playwright
sys.argv = [sys.argv[0]]
src = open('tests/human_sim.py').read(); SIM = re.search(r'SIM = r"""(.*?)"""', src, re.S).group(1)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); res = []
        for k, lap in [(1, 0), (1.5, 0), (2, 0), (2.5, 0), (1, 1), (1.5, 1), (2, 1)]:
            ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
            await ph.goto("http://localhost:8787/phone.html?room=RATE"); await ph.click('#go'); await ph.wait_for_timeout(300)
            await ph.evaluate("(()=>{window.__sent=[]; const n=__phone.net, s=n.send.bind(n); n.send=m=>{ if(m.t==='g'||m.t==='weak') __sent.push(m.t+':'+(m.dir||'')); return s(m); };})()")
            await ph.evaluate(SIM); await ph.evaluate(f"window.__lapStyle={lap}"); await ph.wait_for_timeout(500); await ph.click('#zero')
            for i in range(10):
                await ph.evaluate(f"__sim.chop({k})"); await ph.wait_for_function("!__sim.busy", timeout=8000); await ph.wait_for_timeout(350)
            sent = await ph.evaluate("__sent"); peak = await ph.evaluate("Math.round(__sim.st.maxGyro)")
            g = sum(1 for x in sent if x.startswith('g')); w = sum(1 for x in sent if x.startswith('weak'))
            res.append((k, lap, g, w)); print(f'劈速×{k} {"從膝蓋" if lap else "從頭旁"}：劈 10 下 → 判定挖 {g} 次、再用力 {w} 次（峰值 {peak}°/s）', sent if g != 10 else '')
            await ph.close()
        print('RESULT', 'PASS' if all(g == 10 for _, _, g, _ in res) else 'FAIL'); await b.close()
asyncio.run(main())
