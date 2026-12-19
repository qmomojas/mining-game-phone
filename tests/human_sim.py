# 擬真玩家測試：模擬一支真的手機（姿態、陀螺儀、加速度彼此一致，有手抖、有網路延遲與塞車），
# 由「看螢幕的人」閉環操作：用搖桿走過去、轉手機把準星對到閃光、像影片那樣舉起來劈下去再收回。
# 量測：上下看的跟手程度（延遲、卡住次數）、挖到礦要劈幾下。
# 用法：node dev/server.mjs 8787 & ; python3 tests/human_sim.py 世界名 [網路抖動ms=60]
import asyncio, math, sys, random, json
from playwright.async_api import async_playwright
WORLD = sys.argv[1] if len(sys.argv) > 1 else 'h1'
JIT = float(sys.argv[2]) if len(sys.argv) > 2 else 60
SLOW = float(sys.argv[3]) if len(sys.argv) > 3 else 1
LAP = len(sys.argv) > 4 and sys.argv[4] == 'lap'   # 劈的速度倍率：2 = 慢一倍（比較輕的劈法）
random.seed(hash(WORLD) & 0xffff)

# 網路：手機送出的每包延遲 15ms + 指數分布（平均 JIT/2），偶爾塞車 250ms；保持順序（WebSocket 本來就有序）
NET = """(()=>{ const J=%f; const S=WebSocket.prototype.send; let tLast=0;
  WebSocket.prototype.send=function(d){ const now=performance.now(); let at=now+15-Math.log(1-Math.random())*J/2; if(Math.random()<0.005) at+=250; at=Math.max(at,tLast); tLast=at; setTimeout(()=>{ try{S.call(this,d)}catch(e){} }, at-now); }; })();""" % JIT

# 手機模擬器：在手機頁裡，每 16ms 依姿態產生 deviceorientation + devicemotion 事件，走真正的處理程式
SIM = r"""
window.__sim = (() => {
  const D = Math.PI / 180;
  const qmul = (a, b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
  const qax = (ax, t) => { const s = Math.sin(t/2); return [ax[0]*s, ax[1]*s, ax[2]*s, Math.cos(t/2)]; };
  const qof = (a, b, g) => qmul(qmul(qax([0,0,1], a*D), qax([1,0,0], b*D)), qax([0,1,0], g*D));   // W3C：Z-X'-Y''
  const inv = q => [-q[0], -q[1], -q[2], q[3]];
  const rot = (q, v) => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), inv(q)); return [p[0], p[1], p[2]]; };
  const st = {a:0, b:90, g:0, ta:0, tb:90, keys:null, t:performance.now(), qPrev:null, pPrev:null, vPrev:null, n:0, maxGyro:0};
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2*Math.log(u)) * Math.cos(2*Math.PI*v); };
  const ease = u => u < 0 ? 0 : u > 1 ? 1 : u*u*(3-2*u);
  function tick() {
    const now = performance.now(), dt = Math.max(0.004, (now - st.t) / 1000); st.t = now;
    if (st.keys) {   // 揮鎬關鍵格：[持續ms, 目標beta, 曲線]
      const k = st.keys[0]; k.u = (k.u || 0) + dt * 1000 / k.ms; if (k.b0 == null) k.b0 = st.b;
      const f = k.curve === 'in' ? Math.min(1, k.u) ** 2 : ease(k.u); st.b = k.b0 + (k.b - k.b0) * f;
      if (k.u >= 1) { st.keys.shift(); if (!st.keys.length) { st.keys = null; st.tb = st.b; st.vb = 0; } }
    } else {        // 人轉手機：朝目標轉，最快 160°/s，越接近越慢
      // 人轉手腕：有加速度上限（約 1500°/s²），最快 160°/s，接近目標放慢
      for (const [c, tc, vc] of [['a','ta','va'], ['b','tb','vb']]) { const e = st[tc] - st[c], want = Math.sign(e) * Math.min(160, Math.abs(e) * 6), v0 = st[vc] || 0;
        const v = v0 + Math.max(-1500*dt, Math.min(1500*dt, want - v0)); st[vc] = v; st[c] += Math.abs(v*dt) > Math.abs(e) && Math.sign(v) === Math.sign(e) ? e : v*dt; }
    }
    // 手抖：0.25° 高頻 + 0.6° 慢飄
    // 生理性手抖 ~9Hz 0.15° + 慢飄 0.6°（白雜訊會被微分放大成不真實的加速度，所以用平滑的抖動；感測器雜訊另外加）
    const tr = now / 1000, na = st.a + Math.sin(tr*57)*0.15 + Math.sin(tr*1.7)*0.6, nb = st.b + Math.sin(tr*61+2)*0.15 + Math.sin(tr*1.3+1)*0.6, ng = st.g + Math.sin(tr*53+4)*0.15;
    const q = qof(na, nb, ng);
    // 陀螺儀（手機座標，deg/s）＝ 2·log(qPrev⁻¹·q)/dt
    let w = [0,0,0];
    if (st.qPrev) { let d = qmul(inv(st.qPrev), q); if (d[3] < 0) d = d.map(x => -x); const s = Math.hypot(d[0],d[1],d[2]), ang = 2*Math.atan2(s, d[3]); if (s > 1e-9) w = [d[0]/s*ang/dt/D, d[1]/s*ang/dt/D, d[2]/s*ang/dt/D]; }
    // 手機在前臂末端（手肘到手機約 0.33m）：位置跟著轉，算出線性加速度，加上重力，轉到手機座標
    const p = rot(q, st.keys ? [0, -0.12, 0.3] : [0, -0.03, 0.08]);   // 劈：整條前臂繞手肘；看四周：手腕轉，力臂短
    let acc = [0,0,0];
    if (st.pPrev) { const v = p.map((x,i) => (x - st.pPrev[i]) / dt); if (st.vPrev) acc = v.map((x,i) => (x - st.vPrev[i]) / dt); st.vPrev = v; }
    st.pPrev = p; st.qPrev = q;
    const aig = rot(inv(q), [acc[0], acc[1], acc[2] + 9.81]).map(x => x + gauss()*0.15); const lacc = rot(inv(q), acc).map(x => x + gauss()*0.15);
    st.maxGyro = Math.max(st.maxGyro, Math.hypot(...w));
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha:((na+gauss()*0.1)%360+360)%360, beta:nb+gauss()*0.1, gamma:ng+gauss()*0.1, absolute:false}));
    window.dispatchEvent(new DeviceMotionEvent('devicemotion', {accelerationIncludingGravity:{x:aig[0], y:aig[1], z:aig[2]}, acceleration:{x:lacc[0], y:lacc[1], z:lacc[2]}, rotationRate:{alpha:w[2]+gauss()*2, beta:w[0]+gauss()*2, gamma:w[1]+gauss()*2}, interval:16}));
    st.n++;
  }
  setInterval(tick, 16);
  return {
    st,
    look(da, db) { st.ta += da; st.tb = Math.max(20, Math.min(160, st.tb + db)); },
    rest() { st.tb = 90; },
    // 影片裡的劈法：從頭旁邊（直立）稍微往後舉 → 往下劈到膝蓋 → 停一下 → 舉回來
    chop(k = 1, deg = 95) { if (window.__lapStyle) { // 從膝蓋開始：先放到膝蓋（慢）、快速舉到頭旁邊、馬上劈下去、再回到瞄準的姿勢
        st.keys = [{ms:500, b:st.b - 85}, {ms:260, b:st.b + 20}, {ms:230 * k, b:st.b - deg, curve:'in'}, {ms:250, b:st.b - deg}, {ms:600, b:st.b}]; return; }
      st.keys = [{ms:260, b:st.b + 28}, {ms:230 * k, b:st.b - deg, curve:'in'}, {ms:280, b:st.b - deg}, {ms:480, b:st.b}]; },
    get busy() { return !!st.keys; },
  };
})();
"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]); errs = []
        scr = await b.new_page(viewport={"width": 960, "height": 540}); scr.on("pageerror", lambda e: errs.append('S:' + str(e)[:200]))
        await scr.goto(f"http://localhost:8787/?art=moss&quality=lite&world={WORLD}"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
        code = await scr.evaluate("__game.code")
        ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True); ph.on("pageerror", lambda e: errs.append('P:' + str(e)[:200]))
        await ph.add_init_script(NET)
        await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(300)
        await ph.evaluate(SIM)
        if LAP: await ph.evaluate('window.__lapStyle = 1')
        await ph.wait_for_timeout(600); await ph.click('#zero'); await scr.wait_for_timeout(600)
        V = "[__game.P.yaw*180/Math.PI, __game.P.pitch*180/Math.PI]"

        # ---- 1) 上下看：手機往上抬 35° 再放回，量視角跟得多緊 ----
        samples = []
        t0 = await ph.evaluate("performance.now()")
        await ph.evaluate("__sim.look(0, 35)")
        for i in range(40):
            await scr.wait_for_timeout(25); samples.append((i * 25, await ph.evaluate("__sim.st.b - 90"), (await scr.evaluate(V))[1]))
        await ph.evaluate("__sim.look(0, -35)")
        for i in range(40):
            await scr.wait_for_timeout(25); samples.append((1000 + i * 25, await ph.evaluate("__sim.st.b - 90"), (await scr.evaluate(V))[1]))
        print('   look 期間手機判定：', await ph.evaluate("document.getElementById('last').textContent"))
        lagErr = max(abs(a - v) for _, a, v in samples[8:40] + samples[48:])
        stalls = 0; run = 0
        for k in range(1, len(samples)):
            moving = abs(samples[k][1] - samples[k-1][1]) > 0.8; still = abs(samples[k][2] - samples[k-1][2]) < 0.15
            run = run + 1 if moving and still else 0
            if run == 4: stalls += 1      # 手機在轉、畫面 100ms 以上沒動 = 卡
        end = await scr.evaluate(V)
        print(f'[look] 抬頭35°再放下：最大落後 {lagErr:.1f}°，卡住 {stalls} 次，最後視角 pitch {end[1]:.1f}°')

        # ---- 2) 去挖礦 ----
        trace = []; wobs = []; chops = 0; tStart = await scr.evaluate("performance.now()"); bag0 = 0; log = []
        for it in range(500):
            st = await scr.evaluate("""(()=>{const g=__game, n=g.nearest, P=g.P; if(!n) return null; const ex=P.pos.x, ey=P.pos.y+1.62, ez=P.pos.z, dx=n.p.x-ex, dz=n.p.z-ez, dy=n.p.y-ey;
              let dyaw=Math.atan2(-dx,-dz)-P.yaw; dyaw=Math.atan2(Math.sin(dyaw),Math.cos(dyaw)); const dp=Math.atan2(dy,Math.hypot(dx,dz))-P.pitch;
              return {dyaw:dyaw*180/Math.PI, dp:dp*180/Math.PI, dist:Math.hypot(dx,dz), bag:g.bag.reduce((a,b)=>a+b,0)};})()""")
            if st and st['bag'] > 0: break
            if it % 40 == 0: trace.append(await scr.evaluate("[__game.P.pos.x, __game.P.pos.y, __game.P.pos.z].map(v=>Math.round(v*10)/10).concat(__game.nearest ? [Math.round(__game.nearest.d*10)/10] : ['none'])"))
            if not st:
                await ph.evaluate("__phone.net.send({t:'move',x:0.4,y:0.7})"); await scr.wait_for_timeout(200); continue
            if st['dist'] > 1.9:   # VR：鎬尖要碰得到，站到一步內
                x = max(-1, min(1, -st['dyaw'] / 40)); y = 1 if abs(st['dyaw']) < 35 else 0
                await ph.evaluate(f"__phone.net.send({{t:'move',x:{x:.2f},y:{y}}})"); await ph.evaluate("__sim.rest()"); await scr.wait_for_timeout(150); continue
            await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})")
            if abs(st['dyaw']) > 30:      # 太偏：用搖桿轉身，比扭手腕自然
                await ph.evaluate(f"__phone.net.send({{t:'move',x:{max(-1,min(1,-st['dyaw']/40)):.2f},y:0}})"); await scr.wait_for_timeout(150); continue
            hot = await scr.evaluate("__game.hot")   # 準星（＝劈下去鎬尖會碰到的地方）變金色：人看到金色就會劈
            reach = await scr.evaluate("__game.reach")
            if not hot and reach is None and abs(st['dyaw']) < 8 and st['dist'] > 0.9:   # 準星變淡＝搆不到：往前走一小步
                await ph.evaluate("__phone.net.send({t:'move',x:0,y:0.5})"); await scr.wait_for_timeout(120); await ph.evaluate("__phone.net.send({t:'move',x:0,y:0})"); continue
            if not hot and reach is not None and st['dist'] < 1.9:
                # 人看著準星（鎬尖會碰到的點）把它移到閃光上：算準星和閃光在畫面上差幾度，轉手機修正
                d = await scr.evaluate("""(r=>{const g=__game,n=g.nearest,P=g.P,e=[P.pos.x,P.pos.y+1.62,P.pos.z]; const ang=p=>[Math.atan2(-(p[0]-e[0]),-(p[2]-e[2])), Math.atan2(p[1]-e[1], Math.hypot(p[0]-e[0],p[2]-e[2]))];
                  const a=ang(r), b=ang([n.p.x,n.p.y,n.p.z]); let dy=b[0]-a[0]; dy=Math.atan2(Math.sin(dy),Math.cos(dy)); return [dy*180/Math.PI,(b[1]-a[1])*180/Math.PI];})""", reach['p'])
                await ph.evaluate(f"__sim.look({d[0]*0.6*random.uniform(0.8,1.2):.1f}, {d[1]*0.6*random.uniform(0.8,1.2):.1f})"); await scr.wait_for_timeout(240); continue
            if not hot and (abs(st['dyaw']) > 5 or abs(st['dp']) > 5):
                # 人看螢幕修正：反應 ~200ms，修正量約 70%，有誤差
                await ph.evaluate(f"__sim.look({st['dyaw']*0.7*random.uniform(0.8,1.2):.1f}, {st['dp']*0.7*random.uniform(0.8,1.2):.1f})"); await scr.wait_for_timeout(220); continue
            deg = max(70, min(170, (reach['deg'] if reach else 95) + 25)); await ph.evaluate(f"__sim.chop({SLOW}, {deg})"); chops += 1   # 人會劈到碰得到的地方再多一點
            v0 = await scr.evaluate(V); wob = 0
            while await ph.evaluate("__sim.busy"):
                v = await scr.evaluate(V); wob = max(wob, abs(v[1] - v0[1]), abs((v[0] - v0[0] + 180) % 360 - 180))
            await scr.wait_for_timeout(250); wobs.append(round(wob, 1))
            last = await scr.evaluate("JSON.stringify(window.__lastStrike||null)")
            log.append(last)
            if chops >= 12: break
        el = (await scr.evaluate("performance.now()") - tStart) / 1000
        bag = await scr.evaluate("__game.bag.reduce((a,b)=>a+b,0)")
        evs = await ph.evaluate("document.getElementById('last').textContent")
        strikes = await scr.evaluate("window.__strikes||0")
        print(f'[dig] 劈的時候畫面最大晃動 {wobs}°')
        print(f'[dig] 世界 {WORLD}（劈速×{SLOW}）：螢幕挖了 {strikes} 次 / 人劈 {chops} 下，{el:.0f} 秒，背包 {bag} 顆 {"✓" if bag else "✗"}；手機最後一次判定：{evs}；最大角速度 {await ph.evaluate("Math.round(__sim.st.maxGyro)")}°/s')
        for l in log[-3:]: print('   ', l)
        if not bag: print('   位置軌跡 [x,y,z,最近閃光距離]：', trace); await scr.screenshot(path=f'/tmp/hs_{WORLD}.png')
        print('errors', errs[:4]); await b.close()
asyncio.run(main())
