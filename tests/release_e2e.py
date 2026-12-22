"""Release smoke test. Run python3 tests/release_e2e.py with Playwright + Chromium.

Starts an isolated local world. The station coordinates and starting materials are
fixtures. Input, WebSockets, crafting events, renderer and ledger are the game's.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]

# Slow software WebGL must not turn the grind into minutes. Run extra
# 50 ms controller ticks per displayed frame only while a key is held for that
# step. The original controller decides when to finish and what score to send.
STEP_CLOCK = """
Object.defineProperty(window, 'ForgeScene', {
  configurable: true,
  set(api) {
    const make = api.make;
    api.make = (...args) => {
      const ui = make(...args), tick = ui.frame;
      ui.frame = dt => {
        const fast = window.stepClock && window.stepClock === ui.step;
        for (let i = 0; i < (fast ? 30 : 1); i++) {
          const event = tick(fast ? .05 : dt);
          if (event) {
            if (event.step === 'quench') window.quenchedByInput = !event.late;
            window.stepClock = null;
            return event;
          }
        }
      };
      return ui;
    };
    Object.defineProperty(window, 'ForgeScene', {value:api, configurable:true});
  }
});
"""


@contextmanager
def dev_server():
    with tempfile.TemporaryDirectory(prefix="mining-smoke-") as data:
        # Keep the finite starting layout reproducible, with no pre-mined cells.
        meta = {"id": "beginner", "seed": 11, "created": 1000, "mined": [0]*5, "n": 0}
        (Path(data) / "world-beginner.json").write_text(json.dumps({"meta": meta, "log": []}))
        with subprocess.Popen(
            ["node", "dev/server.mjs", "0"],
            cwd=ROOT,
            env={**os.environ, "DEV_DATA_DIR": data},
            stdout=subprocess.PIPE,
            text=True,
        ) as process:
            try:
                line = process.stdout.readline().strip()
                ready = re.fullmatch(r"dev server (http://localhost:[1-9]\d*)", line)
                if not ready:
                    raise RuntimeError(f"Local server failed to start: {line}")
                yield ready[1]
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()


def station(screen, kind):
    screen.evaluate(
        """x => {
          const p = __game.P;
          p.pos.set(x, .05, 9.2);
          p.vel.set(0, 0, 0);
          p.hv?.set(0, 0, 0);
        }""",
        -4 if kind == "sell" else 4,
    )
    screen.wait_for_function("kind => __game.station === kind", arg=kind)


def forge(screen):
    panel = screen.locator("#pcPanel")
    start = panel.locator('button[data-a="forgeStart"][data-mat="2"]')
    resume = panel.locator('[data-a="forgeResume"]')
    panel.locator('.imprints input[value="rift"] + span').click()
    start.click()
    expect(screen.locator("#forgeCv")).to_be_visible()
    assert screen.evaluate("__game.me.forge.sigil === 'rift'")
    expect(panel.locator("h3")).to_be_in_viewport()
    screen.locator("#forgeX").click()
    resume.click()
    expect(screen.locator("#forgeCv")).to_be_visible()
    screen.keyboard.press("Escape")
    expect(resume).to_be_visible()
    resume.click()

    for step, key, following in (("cut", "KeyD", "edge"), ("edge", "KeyW", "hammer")):
        screen.wait_for_function("s => __game.forgeStep === s", arg=step)
        screen.keyboard.down(key)
        try:
            screen.evaluate("s => window.stepClock = s", step)
            screen.wait_for_function(
                "s => __game.forgeStep === s", arg=following, timeout=60000
            )
        finally:
            screen.keyboard.up(key)
    assert screen.evaluate("__game.station === 'forge'"), "forge keys moved player"

    # Banking the blank without gambling on a hammer roll guarantees that every
    # CI run exercises the final quench, even on unlucky seeds.
    hammer = panel.locator('[data-a="hammer"]')
    quench = panel.locator('[data-a="quench"]')
    expect(hammer).to_be_visible()
    expect(hammer).to_be_in_viewport(ratio=0.95)
    expect(quench).to_be_in_viewport(ratio=0.95)
    rail = panel.bounding_box()
    for canvas in ("#c", "#forgeCv"):
        area = screen.locator(canvas).bounding_box()
        assert area["x"] + area["width"] <= rail["x"] + 1, f"{canvas} under panel"
    hammer.click(trial=True)
    quench.click()
    screen.wait_for_function("__game.forgeStep === 'quench'")
    screen.keyboard.down("Space")
    try:
        screen.wait_for_function("!__game.forgeStep && __game.me.pick.tier === 2")
    finally:
        screen.keyboard.up("Space")
    assert screen.evaluate("window.quenchedByInput"), "quench fell back to timeout"
    expect(screen.locator("#forgeCv")).to_be_hidden()
    expect(screen.locator("#pickName")).to_contain_text("翠晶")
    expect(screen.locator("#pickName")).to_contain_text("裂地")
    assert screen.evaluate("__game.me.pick.trace.back.length === 41 && __game.me.pick.trace.edge.length === 31")
    screen.wait_for_function("__game.stats.triangles > 0")
    print("PASS desktop controls, pause, resume, workshop panel and quench", flush=True)


def controller(screen, phone, url):
    code = screen.evaluate("__game.code")
    phone.goto(f"{url}/p/{code}")
    expect(phone.locator("#code")).to_have_value(code)
    phone.locator("#pname").fill("測試礦工")
    phone.locator("#manual").tap()
    screen.wait_for_function("__game.padOn && __game.me.name === '測試礦工'")

    station(screen, "sell")
    sell = phone.locator('#panel button[data-a="sell"][data-ore="1"][data-n="all"]')
    previous = screen.evaluate("__game.me.gold")
    sell.tap()
    screen.wait_for_function(
        "before => __game.me.ore[1] === 0 && __game.me.gold > before", arg=previous
    )
    expect(phone.locator("#pGold")).to_have_text(str(screen.evaluate("__game.me.gold")))
    phone.locator("#panel [data-sheet]").tap()
    stick = phone.locator("#stick")
    stick.tap(trial=True)
    box = stick.bounding_box()
    touch = {"x": box["x"] + box["width"] * 0.65, "y": box["y"] + box["height"] * 0.8}
    # Playwright's tap releases immediately. Hold a real Chromium touch point
    # long enough to observe movement on the other end of the relay.
    cdp = phone.context.new_cdp_session(phone)

    def hold_stick():
        cdp.send(
            "Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [touch]}
        )
        screen.wait_for_function("__game.P.move < -.5 && __game.P.turn > .2")

    hold_stick()
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    screen.wait_for_function("__game.P.move === 0 && __game.P.turn === 0")

    # Drop the socket before any touchEnd or pagehide can send a neutral input.
    hold_stick()
    phone.evaluate("__phone.net.close()")
    screen.wait_for_function(
        "!__game.padOn && __game.P.move === 0 && __game.P.turn === 0"
    )
    phone.close()
    print(
        "PASS pairing, player name, sale, wallet sync, drawer, joystick and disconnect",
        flush=True,
    )


def wait_for_world(screen, art):
    expect(screen.locator(f"#{art}")).to_have_attribute(
        "aria-current", "true", timeout=90000
    )
    screen.wait_for_function(
        "window.__game && __game.W && __game.WI.online && __game.me && __game.stats.triangles > 0",
        timeout=90000,
    )
    screen.evaluate("async () => { await Grotto.ready() }")
    expect(screen.locator("#qr svg")).to_be_visible()


def offline_dig(screen):
    # Find a real, reachable wall with a solid floor. The hall's exits vary by
    # seed. Pick a stance two metres back, then let the normal swing hit it.
    screen.keyboard.press("Escape")
    screen.evaluate("""() => {
          const {W, P} = __game, eye = new THREE.Vector3(0, 1.62, 0);
          for (let i = 0; i < 48; ++i) {
            const a = i * Math.PI / 24;
            const dir = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
            const hit = W.raycast(eye, dir, 21);
            if (!hit || hit.t < 5) continue;
            const {x, z} = hit.p.clone().addScaledVector(dir, -2);
            if (W.sample(x, -.2, z) <= 0 || W.sample(x, .4, z) > 0) continue;
            if (![1.4, 1.8].every(y => W.raycast(new THREE.Vector3(x,y,z), dir, 3.5))) continue;
            P.pos.set(x, .1, z);
            P.yaw = a;
            P.pitch = 0;
            return;
          }
          throw Error('No reachable wall for seed ' + W.seed);
        }""")
    screen.wait_for_function("__game.P.ground && __game.WI.conn")
    seed, count = screen.evaluate("[__game.WI.seed, __game.WI.n]")
    url = screen.url
    sample = "points => points.map(({x,y,z}) => __game.W.sample(x,y,z))"
    screen.context.set_offline(True)
    try:
        screen.wait_for_function("!__game.WI.conn")
        started = screen.evaluate("__game.swing()")
        assert started, "pick was not ready to swing"
        screen.wait_for_function("__game.pending > 0")
        assert screen.evaluate("__lastStrike.solid > 0")
        records = screen.evaluate("""() => {
          const key = Object.keys(sessionStorage).find(k => k.startsWith('digs:'));
          return JSON.parse(sessionStorage.getItem(key));
        }""")
        assert len(records) == screen.evaluate("__game.pending")
        assert screen.evaluate("__game.WI.n") == count
        density = screen.evaluate(sample, records)
        # Unload first. Otherwise the reconnect could send and acknowledge the
        # dig before the browser gets a chance to exercise sessionStorage.
        screen.goto("about:blank")
    finally:
        screen.context.set_offline(False)

    expected = count + len(records)
    screen.goto(url)
    for attempt in range(2):
        if attempt:
            screen.reload()  # this time replay only the server's saved log
        wait_for_world(screen, "dusk")
        screen.wait_for_function("__game.WI.conn && __game.pending === 0")
        assert screen.evaluate("[__game.WI.seed, __game.WI.n, __game.WI.applied]") == [
            seed,
            expected,
            expected,
        ]
        assert screen.evaluate(sample, records) == density, "wall changed on replay"
    print("PASS offline mining, tab restore and server replay", flush=True)


def interrupted_start(browser, origin):
    # Deliver a seed but drop the socket before ready/me. Even after reconnect
    # attempts, the user must have a playable local scene and a way to retry.
    page = browser.new_page(viewport={"width": 740, "height": 480}, device_scale_factor=.4)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    page.add_init_script("""{
      const WS = window.WebSocket;
      window.WebSocket = class {
        constructor(url) {
          if (!url.includes('/world?')) return new WS(url);
          this.readyState = 0;
          setTimeout(() => {
            this.readyState = 1;
            this.onopen();
            this.onmessage({data:JSON.stringify({t:'world',seed:10,n:0})});
            this.readyState = 3;
            this.onclose({code:1011});
          }, 30);
        }
        send() {}
        close() { this.readyState = 3; }
      };
    }""")
    page.goto(origin + "/mine.html?world=partial")
    page.locator("#kb").click()
    page.wait_for_function(
        "window.__game && __game.W && !__game.WI.online && __game.stats.triangles > 0",
        timeout=45000,
    )
    expect(page.locator("#world")).to_contain_text("單機試玩")
    assert not errors, errors
    page.close()
    print("PASS interrupted initial world handshake", flush=True)


def first_pick(browser, origin):
    """One phone, empty bag. No position injection, forced results or dev grants."""
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        device_scale_factor=.4, has_touch=True, is_mobile=True,
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    session = page.context.new_cdp_session(page)

    @contextmanager
    def press(selector):
        rect = page.locator(selector).bounding_box()
        point = {"x": rect["x"] + rect["width"] / 2, "y": rect["y"] + rect["height"] / 2}
        session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
        try:
            yield
        finally:
            session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    try:
        page.goto(origin + "/mine.html?world=beginner")
        page.wait_for_function("window.__game?.WI.conn && __game.me")
        assert page.evaluate("__game.me.gold === 0 && !__game.me.ore.some(Boolean)")
        page.tap("#depart")
        for _ in range(4):
            page.wait_for_function("!__game.guiding")
            if page.evaluate("__game.focused"):
                with press("#soloMine"):
                    page.wait_for_function("!__game.mining && !__game.pending")
            if page.evaluate("__game.goal.canSell"):
                break
            page.tap("#soloGuide")
        assert page.evaluate("__game.goal.canSell && __game.me.ore[1] >= 13")
        page.tap("#soloGuide")
        page.tap("#pcPanel [data-suggest]")
        page.wait_for_function("__game.goal.ready")
        assert page.evaluate("__game.me.ore[1] >= 8 && __game.me.gold === 30")
        page.tap("#soloGuide")
        page.tap('#pcPanel [data-a="forgeStart"][data-mat="1"]')
        page.wait_for_function("__game.forgeStep === 'cut'")
        with press("#forgeCv"):
            page.wait_for_function("__game.forgeStep === 'edge'")
        page.tap("#pcPanel [data-a=quench]")
        page.wait_for_function("__game.forgeStep === 'quench'")
        with press("#forgeCv"):
            page.wait_for_function("!__game.forgeStep && __game.me.pick.tier === 1")
        assert page.evaluate("__game.goal.tier === 2 && __game.me.gold === 0")
        assert not errors, errors
        print("PASS one-phone journey from empty bag to copper pick", flush=True)
    finally:
        page.close()


def run(browser, url):
    errors = []

    def check_console(message):
        # During the deliberate outage the application retries both sockets.
        # Chromium logs each failed retry as an error, even on a healthy client.
        if message.text.startswith(
            "WebSocket connection to 'ws://localhost:"
        ) and message.text.endswith("net::ERR_INTERNET_DISCONNECTED"):
            return
        if message.type == "error" or "Could not load town asset" in message.text:
            errors.append(message.text)

    def watch(page):
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", check_console)
        page.on(
            "response",
            lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None,
        )

    # Real desktop layout, fewer GPU pixels on headless software renderers.
    screen = browser.new_page(
        viewport={"width": 1024, "height": 640}, device_scale_factor=0.4
    )
    watch(screen)
    screen.add_init_script(STEP_CLOCK)
    try:
        screen.goto(f"{url}/mine.html?art=moss&quality=lite&world=smoke")
        wait_for_world(screen, "moss")
        screen.locator("#kb").click()
        screen.evaluate(
            "() => { if (document.pointerLockElement) document.exitPointerLock() }"
        )
        screen.evaluate("__game.devGive(12, 500)")
        screen.wait_for_function("__game.me.ore[1] === 12 && __game.me.gold === 500")
        station(screen, "forge")
        forge(screen)
        phone = browser.new_page(
            viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True
        )
        watch(phone)
        controller(screen, phone, url)
        ledger = "() => { const {name, gold, ore, pick} = __game.me; return {name, gold, ore, pick} }"
        before = screen.evaluate(ledger)
        screen.keyboard.press("KeyP")
        screen.locator("#dusk").click()
        wait_for_world(screen, "dusk")
        assert screen.evaluate("new URL(location).searchParams.get('world')") == "smoke"
        assert screen.evaluate(ledger) == before, "ledger changed across a page load"
        print("PASS moss and dusk boots, player progress restored", flush=True)
        offline_dig(screen)
    finally:
        if errors:
            print("Browser errors:", *errors, sep="\n")
    assert not errors, "Unexpected browser or resource errors"


if __name__ == "__main__":
    with dev_server() as origin, sync_playwright() as playwright:
        binary = os.environ.get("CHROMIUM")
        if not binary and not Path(playwright.chromium.executable_path).is_file():
            binary = shutil.which("chromium")
        chromium = playwright.chromium.launch(
            executable_path=binary,
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        try:
            interrupted_start(chromium, origin)
            first_pick(chromium, origin)
            run(chromium, origin)
        finally:
            chromium.close()
