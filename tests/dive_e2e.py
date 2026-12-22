"""Play three Starfall floors in Chromium using only the visible board and inputs.

Run python3 tests/dive_e2e.py with Playwright. All runs start with empty browser
storage, a new random map and no upgrades. No seed, clock or resources are injected.
"""

import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from release_e2e import dev_server


def play(browser, url, mobile):
    mode = "touch" if mobile else "mouse"
    width, height = (390, 844) if mobile else (1280, 720)
    page = browser.new_page(
        viewport={"width": width, "height": height}, has_touch=mobile, is_mobile=mobile
    )
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    cdp = page.context.new_cdp_session(page) if mobile else None
    cells = page.locator("button[data-cell]")
    ready = page.locator("button[data-cell].ready")
    start = page.locator("#start")
    result = page.locator("#result")

    def press(button, perfect=False):
        expect(button).to_be_in_viewport(ratio=.95)
        if not mobile:
            button.click(delay=620 if perfect else 0)
        elif not perfect:
            button.tap()
        else:
            # Locator.tap releases immediately. Keep a genuine Chromium touch
            # contact down through the charge window without faking game time.
            button.tap(trial=True)
            box = button.bounding_box()
            point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
            try:
                page.wait_for_timeout(620)
            finally:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    def board():
        ready.first.wait_for()
        return cells.evaluate_all(
            "els => els.sort((a,b) => a.dataset.cell - b.dataset.cell).map(el => el.dataset.kind)"
        )

    def dig(index, perfect=False):
        press(page.locator(f'button[data-cell="{index}"].ready'), perfect)

    def snapshot():
        return {
            "tiles": board(), "score": int(page.locator("#score").inner_text()),
            "fuel": int(page.locator("#fuel").inner_text()),
            "charge": int(page.locator("#charge").inner_text()),
        }

    try:
        page.goto(url)
        expect(page.locator("#sand")).to_have_text("0")
        press(start)
        expect(cells).to_have_count(49)
        expect(ready).to_have_count(7)
        expect(page.locator("#score")).to_have_text("0")
        expect(page.locator("#fuel")).to_have_text("12")
        expect(page.locator("#charge")).to_have_text("0")
        tiles = board()
        # The first floor guarantees an exposed L-shaped vein. Its chain and
        # the perfect charge should both survive closing and reopening the page.
        i = next(
            i for i in range(6)
            if tiles[i] in {"jade", "amber", "violet"} and tiles[i] == tiles[i + 1] == tiles[i + 7]
        )
        if mobile:
            # Start over a different tile and slide across the face. The player
            # can cancel by sliding off the board or retarget without losing charge.
            def drag_release(end):
                box = cells.nth(6 if i < 3 else 0).bounding_box()
                point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [end]})
                page.wait_for_timeout(580)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            drag_release({"x": 8, "y": 8})
            expect(page.locator("#fuel")).to_have_text("12")
            box = cells.nth(i).bounding_box()
            drag_release({"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2})
        else:
            dig(i, perfect=True)
        expect(page.locator("#charge")).to_have_text("1")
        expect(page.locator("#fuel")).to_have_text("11")
        saved = snapshot()
        assert all(saved["tiles"][j] == "empty" for j in (i, i + 1, i + 7)), saved
        assert saved["score"] >= 90, saved
        page.reload()
        expect(start).to_contain_text("繼續遠征")
        press(start)
        assert snapshot() == saved, "Board or counters changed across reload"

        for floor in range(1, 4):
            expect(page.locator("body")).to_have_attribute("data-floor", str(floor))
            expect(page.locator("#keys .on")).to_have_count(floor - 1)
            core = board().index("core")
            assert 42 <= core <= 48
            # Even the last floor starts with enough fuel for a direct column.
            # A perfect hit breaks hard rock at once and may clear cells ahead.
            for index in range(core % 7, core, 7):
                kind = board()[index]
                if kind == "empty":
                    continue
                dig(index, perfect=kind == "hard")
                tile = page.locator(f'button[data-cell="{index}"]')
                expect(tile).to_have_attribute("data-kind", "empty")
            dig(core)
            # Using the last fuel on the core advances automatically.
            expect(page.locator("#keys .on")).to_have_count(floor)
            page.locator("#leave:visible, [data-choose]:visible, #result:visible").first.wait_for()
            if page.locator("#leave").is_visible():
                press(page.locator("#leave"))
            if floor < 3:
                expect(page.locator("button[data-choose]:visible")).to_have_count(3)
                press(page.locator(f'button[data-choose="{floor - 1}"]'))
                expect(ready).to_have_count(7)

        expect(result).to_be_visible()
        expect(result).to_contain_text("遠征成功")
        earned = int(page.locator("#score").text_content()) // 100
        assert earned > 0
        expect(page.locator("#sand")).to_have_text(str(earned))
        press(page.locator("#again"))
        expect(result).to_be_hidden()
        expect(ready).to_have_count(7)
        assert "empty" not in board()
        expect(page.locator("#score")).to_have_text("0")
        expect(page.locator("#fuel")).to_have_text("12")
        expect(page.locator("#charge")).to_have_text("0")
        expect(page.locator("#sand")).to_have_text(str(earned))
        assert not errors, errors
        print(f"PASS Starfall {mode}: perfect chain, restore, three cores, victory and replay", flush=True)
    finally:
        page.close()


def pairing(browser, url):
    """Two independent clients, using the real room relay and a fresh game."""
    screen = browser.new_page()
    pad = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    try:
        screen.goto(url)
        screen.locator("#pair").click()
        expect(screen.locator(".qr svg")).to_be_visible()
        code = screen.locator("#room").inner_text()
        pad.goto(f"{url}/dive-pad.html?room={code}")
        expect(screen.locator("#pair.connected")).to_be_visible()
        pad.locator("#start").tap()
        expect(pad.locator(".cell.live")).to_have_count(7)
        pad.locator('.cell.live:is([data-kind="jade"],[data-kind="amber"],[data-kind="violet"])').first.tap()
        expect(pad.locator("#fuel")).to_have_text("11/12")
        expect(screen.locator("#fuel")).to_have_text("11")
        score = screen.locator("#score").inner_text()

        screen.locator("#pause").click()
        expect(pad.locator("#waiting")).to_contain_text("暫停")
        expect(pad.locator("#pit")).to_be_hidden()
        screen.locator("#resume").click()
        expect(pad.locator("#pit")).to_be_visible()
        pad.context.set_offline(True)
        expect(screen.locator("#pair.connected")).to_have_count(0)
        pad.context.set_offline(False)
        expect(pad.locator("#pit")).to_be_visible()
        expect(pad.locator("#score")).to_have_text(score)

        # Avoid refills and the core. Retry on the first visible frame of the
        # result, so an early phone update can't hide a dropped retry command.
        tile = pad.locator('.cell.live:not([data-kind="barrel"],[data-kind="fuel"],[data-kind="core"])').first
        for fuel in range(11, 0, -1):
            expect(pad.locator("#fuel")).to_have_text(f"{fuel}/12")
            tile.tap()
        pad.locator("#retry").tap()
        expect(pad.locator("#pit")).to_be_visible()
        expect(screen.locator("#fuel")).to_have_text("12")
        expect(screen.locator("#score")).to_have_text("0")
        print("PASS Starfall pairing, controls, pause, reconnect and replay", flush=True)
    finally:
        pad.close()
        screen.close()


if __name__ == "__main__":
    with dev_server() as origin, sync_playwright() as playwright:
        binary = os.environ.get("CHROMIUM")
        if not binary and not Path(playwright.chromium.executable_path).is_file():
            binary = shutil.which("chromium")
        chromium = playwright.chromium.launch(executable_path=binary)
        try:
            for mobile in (True, False):
                play(chromium, origin + "/", mobile)
            pairing(chromium, origin)
        finally:
            chromium.close()
