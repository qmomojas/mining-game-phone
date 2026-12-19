# 手機手感端對端：揮的時候有破風聲、鎬尖碰到岩面時（電腦回 hit）手機才響、才震；靠近礦會滴滴；挖到稀有礦時吹氣（假麥克風播吹氣聲）→ 多拿一顆；
# 哼歌不算吹；不開麥克風也能用手指擦。
# 用法：node dev/server.mjs 8787 & ; python3 tests/feel_e2e.py（用本機伺服器的 dev-dust 產生岩灰）   （會自己產生 /tmp/blow.wav 等測試音檔）
import asyncio, wave, struct, random, math
from playwright.async_api import async_playwright

def wav(path, gen, sec=4, sr=48000):
    w = wave.open(path, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
    w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, gen(i / sr))) * 32000)) for i in range(int(sec * sr)))); w.close()
random.seed(1); lp = [0.0]
def blow(t): lp[0] += (random.uniform(-1, 1) - lp[0]) * 0.5; return lp[0] * 0.8
wav('/tmp/blow.wav', blow); wav('/tmp/hum.wav', lambda t: 0.3 * (math.sin(2 * math.pi * 180 * t) + 0.5 * math.sin(2 * math.pi * 360 * t)))

STUB = "window.__vib=[]; navigator.vibrate = p => { window.__vib.push(p); return true; };"

async def session(p, audio, label, use_mic=True, rub=False):
    b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--use-fake-ui-for-media-stream",
                                      "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={audio}", "--autoplay-policy=no-user-gesture-required"])
    errs = []
    scr = await b.new_page(viewport={"width": 960, "height": 540}); scr.on("pageerror", lambda e: errs.append('S:' + str(e)[:160]))
    await scr.goto("http://localhost:8787/?art=moss&quality=lite&world=feel1"); await scr.wait_for_function("window.__game && __game.W && __game.WI.online", timeout=120000)
    code = await scr.evaluate("__game.code")
    ph = await b.new_page(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True); ph.on("pageerror", lambda e: errs.append('P:' + str(e)[:160]))
    await ph.add_init_script(STUB)
    await ph.goto(f"http://localhost:8787/p/{code}"); await ph.click('#go'); await ph.wait_for_timeout(800)
    await ph.evaluate("__phone.orient(0,90,0)"); await ph.wait_for_timeout(300)
    out = {}
    # 劈一下：手機當下就有聲音＋震動
    await ph.evaluate("__phone.feed(Gesture.synth('swing-down'))"); await ph.wait_for_timeout(600)
    await scr.evaluate("__game.testHit()"); await ph.wait_for_timeout(300)   # VR：鎬尖碰到岩面時電腦才回 hit，手機那時才響、才震
    out['揮鎬聲音'] = await ph.evaluate("Feel.log.slice()"); out['喇叭'] = await ph.evaluate("Feel.audio"); out['震動'] = await ph.evaluate("JSON.stringify(__vib)")
    out['手機收到的距離'] = await ph.evaluate("__phone.prox")
    # 吹灰
    await scr.wait_for_function("__game.me", timeout=10000); bag0 = await scr.evaluate("__game.me.ore[2]")
    await scr.evaluate("__game.devDust(2)"); await ph.wait_for_selector('#dust:not(.hidden)', timeout=3000)
    if use_mic: await ph.click('#micOn')
    if rub:
        box = await ph.locator('#rub').bounding_box(); x0, y0 = box['x'] + 30, box['y'] + box['height'] / 2
        await ph.mouse.move(x0, y0)
        for i in range(60): await ph.mouse.move(x0 + (250 if i % 2 == 0 else 0), y0, steps=4)
    bars = []
    for i in range(12):
        await ph.wait_for_timeout(500); bars.append(await scr.evaluate("document.getElementById('dustBar').style.width"))
        if await ph.evaluate("!__phone.dust"): break
    await scr.wait_for_timeout(300)
    out['大螢幕進度'] = bars; out['多拿到'] = (await scr.evaluate("__game.me.ore[2]")) - bag0
    out['錯誤'] = errs[:3]
    print(f'[{label}]', out); await b.close()
    return out

async def main():
    async with async_playwright() as p:
        a = await session(p, '/tmp/blow.wav', '吹氣')
        h = await session(p, '/tmp/hum.wav', '哼歌（不該算）')
        r = await session(p, '/tmp/hum.wav', '不開麥克風、手指擦', use_mic=False, rub=True)
        ok = a['多拿到'] == 1 and h['多拿到'] == 0 and r['多拿到'] == 1 and 'whoosh' in a['揮鎬聲音'] and 'swing' in a['揮鎬聲音'] and a['喇叭'] == 'running' and a['震動'] != '[]'
        print('RESULT', 'PASS' if ok else 'FAIL')
asyncio.run(main())
