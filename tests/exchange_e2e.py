"""Two players trade through the visible exchange using a real local world.

Run python3 tests/exchange_e2e.py with Playwright and Chromium. Only starting
inventories are granted by the local fixture. Prices and orders go through the UI.
"""

import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from release_e2e import dev_server


def exchange(browser, origin):
    url = origin + "/mine.html?enter=world&quality=lite"
    errors = []
    # Separate contexts keep independent browser identities across reconnects.
    seller = browser.new_page(viewport={"width": 1200, "height": 720}, device_scale_factor=.4)
    buyer = browser.new_page(
        viewport={"width": 390, "height": 844}, device_scale_factor=.6,
        has_touch=True, is_mobile=True,
    )
    for page in (seller, buyer):
        page.set_default_timeout(45000)
        page.on("pageerror", lambda e: errors.append(str(e)))

    def balance(page, ore, gold):
        page.wait_for_function(
            "([n, g]) => __game.me.ore[2] === n && __game.me.gold === g", arg=[ore, gold]
        )

    def enter(page, ore, gold, grant=False):
        press = page.tap if page is buyer else page.click
        if grant:
            page.goto(origin + "/")
            press("a#world")
            page.wait_for_url("**/mine.html?enter=world")
        else:
            page.goto(url)
        page.wait_for_function("window.__game?.WI.conn && __game.me")
        expect(page.locator("#pair")).to_be_hidden()
        expect(page.locator("#arrival")).to_be_hidden(timeout=30000)
        if grant:
            page.evaluate("([ore, gold]) => __game.devGive(ore, gold)", [ore, gold])
        balance(page, ore, gold)
        press("#town")
        expect(page.locator("#village [data-town=ore]")).to_have_count(4)
        expect(page.locator('#village [data-ore="4"]')).to_be_disabled()
        press('[data-town="market"]')
        expect(page.locator("#exchange[open]")).to_be_visible()
        expect(page.locator("#marketRefresh")).to_be_enabled(timeout=15000)

    buy = buyer.locator("#exchange [data-buy]")
    cancel = seller.locator("#exchange [data-cancel]")

    def post(stock, gold):
        seller.click("#marketPost")
        seller.select_option("#marketTier", "2")
        seller.fill("#marketQty", "3")
        seller.fill("#marketUnit", "23")
        seller.click("#marketReview")
        expect(seller.locator("#marketCost")).to_contain_text("69")
        seller.click("#marketConfirm")
        balance(seller, stock - 3, gold)
        expect(cancel).to_be_visible(timeout=15000)
        # The buyer is already browsing. New orders must appear without reloading.
        expect(buy).to_be_visible(timeout=15000)

    def purchase(stock, gold):
        buy.tap()
        expect(buyer.locator("#marketCost")).to_contain_text("69")
        buyer.tap("#marketConfirm")
        balance(buyer, stock + 3, gold - 69)
        expect(buy).to_have_count(0)

    try:
        enter(seller, 6, 0, grant=True)
        enter(buyer, 0, 150, grant=True)
        assert seller.evaluate("__game.me.pid") != buyer.evaluate("__game.me.pid")
        post(6, 0)
        # A withdrawal while a buyer is checking the price must invalidate the
        # confirmation, not charge the buyer for a stale or replacement lot.
        buy.tap()
        expect(buyer.locator("#marketConfirm")).to_be_enabled()
        cancel.click()
        balance(seller, 6, 0)
        expect(buyer.locator("#marketTerms")).to_contain_text("掛單已變更", timeout=15000)
        expect(buyer.locator("#marketConfirm")).to_be_disabled()
        balance(buyer, 0, 150)
        buyer.tap("#marketBack")
        expect(buy).to_have_count(0, timeout=15000)

        post(6, 0)
        purchase(0, 150)
        balance(seller, 3, 69)
        expect(cancel).to_have_count(0, timeout=15000)

        post(3, 69)
        seller.goto("about:blank")
        buyer.wait_for_function("__game.WI.players === 1")
        buyer.goto("about:blank")
        enter(buyer, 3, 81)
        purchase(3, 81)
        buyer.goto("about:blank")

        # Rejoin with the original identities. No order or escrow should survive
        # the purchase, and the offline seller must have received exactly 69 gold.
        enter(seller, 0, 138)
        seller.click("#marketMine")
        expect(cancel).to_have_count(0)
        enter(buyer, 6, 12)
        expect(buy).to_have_count(0)
        assert not errors, errors
        print("PASS exchange escrow, cancellation, live and offline sales, restored balances")
    finally:
        buyer.close()
        seller.close()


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
            exchange(chromium, origin)
        finally:
            chromium.close()
