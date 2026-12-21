"""Mobile controller regressions. Run python3 tests/phone_controller.py with Playwright.

Emulates an iOS permission denial, a delayed microphone grant and room changes.
Only the screen and browser hardware are stubbed. No server or WebGL is needed.
"""

import os
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1] / 'web'
ROOM = """
window.sent = [];
window.Link = {link(code, role, msg, state) {
  window.recv = msg;
  window.connection = state;
  window.roomCode = code;
  return {send(m) { sent.push(m); return true; }, close() { state('closed'); }};
}};
"""
DEVICE = """
Object.defineProperty(window, 'localStorage', {get() { throw new Error('disabled'); }});
window.prompts = [];
for (const api of ['DeviceMotionEvent', 'DeviceOrientationEvent']) {
  window[api].requestPermission = async () => { prompts.push(api); return 'denied'; };
}
navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
  window.allowMic = () => {
    const ac = new AudioContext();
    const stream = ac.createMediaStreamDestination().stream;
    window.track = stream.getTracks()[0];
    resolve(stream);
  };
});
window.statusMsg = {t:'me', station:'forge', forge:'quench', rules:{},
  me:{pick:{name:'鐵鎬'}, stats:{power:1}, gold:40, frag:0, ore:[0,9,3,0,0]}};
"""


def serve(route):
    path = urlsplit(route.request.url).path
    if path == '/js/link.js':
        return route.fulfill(body=ROOM, content_type='application/javascript')
    route.fulfill(path=WEB / path[1:])


def run(page):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.route('https://localhost/**', serve)
    page.add_init_script(DEVICE)
    page.goto('https://localhost/phone.html?room=test')
    page.tap('#go')
    page.wait_for_selector('#motionWarn')
    assert page.evaluate("roomCode === 'TEST' && prompts.length === 2")
    page.evaluate("recv({t:'hello',peer:true})")
    page.tap('#tapDig')
    assert page.evaluate("sent.some(m => m.t === 'g')")
    page.tap('#leave')
    page.tap('#manual')
    page.wait_for_selector('#pad')
    page.evaluate("""recv({t:'hello', peer:true});
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha:0,beta:90,gamma:0}))""")
    assert page.evaluate('prompts.length === 2 && !__phone.q0')

    # The stick and buttons must fit in either orientation. Losing focus sends a stop.
    for w, h in [(320, 480), (568, 320), (390, 844)]:
        page.set_viewport_size(dict(width=w, height=h))
        for sel in ['#stick', '#home', '#tapDig', '#zero']:
            rect = page.locator(sel).bounding_box()
            assert 0 <= rect['x'] <= w - rect['width'] and 0 <= rect['y'] <= h - rect['height'], (w, h, sel, rect)
        rect = page.locator('#stick').bounding_box()
        page.mouse.move(rect['x'] + rect['width']/2, rect['y'] + 20)
        page.mouse.down()
        assert page.evaluate("sent.at(-1).t === 'move' && sent.at(-1).y > 0")
        page.evaluate("dispatchEvent(new Event('blur'))")
        page.mouse.up()
        assert page.evaluate('sent.at(-1).x === 0 && sent.at(-1).y === 0')

    # Text received from the room cannot inject markup or executable controls.
    page.evaluate("""const label = '<button class="bad">junk</button>';
      recv({...statusMsg,station:'sell',forge:null,region:label,rules:{names:[null,label]}})""")
    assert not page.locator('#panel .bad').count()
    assert '<button' in page.inner_text('#panel')
    page.evaluate("recv(statusMsg)")
    page.hover('#panel [data-hold]')
    page.mouse.down()
    assert page.evaluate("sent.at(-1).a === 'holdOn'")
    page.evaluate("connection('closed')")
    page.mouse.up()
    assert page.evaluate("sent.at(-1).a === 'holdOff' && !__phone.panel")
    assert not page.is_visible('#panel')

    # Opening the microphone needs a tap. Late permission grants cannot keep it on.
    page.evaluate("recv({t:'hello',peer:true});recv({t:'dust',id:1,ore:2})")
    assert page.evaluate("typeof allowMic === 'undefined'")
    page.tap('#micOn')
    page.evaluate("recv({t:'peer',role:'screen',on:false});allowMic()")
    page.wait_for_function("track.readyState === 'ended' && !Feel.micOn")
    page.evaluate("recv({t:'peer',role:'screen',on:true});recv({t:'dust',id:2,ore:2})")
    page.tap('#micOn')
    page.evaluate("allowMic()")
    page.wait_for_function("Feel.micOn")
    page.evaluate("connection('replaced')")
    assert page.evaluate("!__phone.net && track.readyState === 'ended' && !Feel.micOn")
    assert page.is_visible('#start')

    # Pairing after a replacement restores the original motion path once.
    page.evaluate("""DeviceMotionEvent.requestPermission = DeviceOrientationEvent.requestPermission =
        async () => 'granted'; sent.length = 0""")
    page.tap('#go')
    page.wait_for_selector('#pad')
    page.evaluate("""recv({t:'hello',peer:true});
        dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha:0,beta:90,gamma:0}));
        __phone.feed(Gesture.synth('swing-down'))""")
    assert page.evaluate("sent.some(m => m.t === 'q') && sent.filter(m => m.t === 'g').length === 1")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        binary = os.environ.get('CHROMIUM')
        if not binary and not Path(pw.chromium.executable_path).is_file():
            binary = shutil.which('chromium')
        browser = pw.chromium.launch(executable_path=binary)
        pad = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
        pad.set_default_timeout(5000)
        run(pad)
        browser.close()
        print('PASS mobile permissions, touch controls, pairing, panel and microphone lifetime')
