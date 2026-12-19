# 移動手感：搖桿往前推 2 秒、邊走邊轉 1.5 秒、放開；每一格量鏡頭位置，算速度抖動、加速度尖峰、停下要多久
# 用法：node dev/server.mjs 8787 & ; python3 tests/move_feel.py
import asyncio, math
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
        scr = await b.new_page(viewport={"width": 640, "height": 360})
        await scr.goto("http://localhost:8787/?art=moss&quality=lite&world=move1"); await scr.wait_for_function("window.__game && __game.W", timeout=120000)
        # 固定每格 16 ms 一步一步跑（不受測試機器慢的影響），只量遊戲本身的移動邏輯
        trk = await scr.evaluate("""(()=>{ const g=__game, out=[]; let t=0; const step=n=>{ for(let i=0;i<n;i++){ g.render(); t+=16; out.push([t, g.P.pos.x, g.P.pos.z, g.P.yaw]); } };
          step(10); g.msg({t:'move',x:0,y:1}); step(125); g.msg({t:'move',x:0.6,y:1}); step(94); g.msg({t:'move',x:0,y:0}); step(50); return out; })()""")
        sp = []; tv = []
        for i in range(1, len(trk)):
            dt = (trk[i][0] - trk[i-1][0]) / 1000
            if dt <= 0: continue
            sp.append((trk[i][0], math.hypot(trk[i][1]-trk[i-1][1], trk[i][2]-trk[i-1][2]) / dt)); tv.append((trk[i][0], (trk[i][3]-trk[i-1][3]) / dt))
        t0 = 160; steady = [v for t, v in sp if 800 < t - t0 < 1900]
        mean = sum(steady) / len(steady); jit = (sum((v - mean) ** 2 for v in steady) / len(steady)) ** 0.5
        acc = max(abs(sp[i][1] - sp[i-1][1]) / max(1e-3, (sp[i][0] - sp[i-1][0]) / 1000) for i in range(1, len(sp)))
        stopT = next((t - (t0 + 3500) for t, v in sp if t > t0 + 3500 and v < 0.05), None)
        tacc = max(abs(tv[i][1] - tv[i-1][1]) / max(1e-3, (tv[i][0] - tv[i-1][0]) / 1000) for i in range(1, len(tv)))
        print(f'走路速度 {mean:.2f} m/s、速度抖動 {jit:.3f}、最大加速度 {acc:.0f} m/s²、放開到停下 {stopT and round(stopT)} ms、轉向角加速度峰值 {tacc:.0f} rad/s²')
        await b.close()
asyncio.run(main())
