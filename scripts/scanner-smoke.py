"""Run against a disposable, freshly started local demo only. Requires Playwright Python and a test photo."""
import json, os, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

HOST = "http://localhost:4317"
OUT = Path(os.getenv("SCANNER_OUTPUT", "/tmp/scanner-results"))
OUT.mkdir(parents=True, exist_ok=True)
PHOTO = Path(sys.argv[1]).resolve()
assert PHOTO.is_file()
reports = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width":390,"height":844}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(45000)
    page.on("pageerror",lambda error:print("Page error",error))
    page.on("response", lambda r: print(r.status,r.url.split('?')[0]) if "/api/scanner" in r.url else None)
    def btn(name):
        return page.get_by_role("button", name=name, exact=True)
    def field(name):
        return page.get_by_label(name,exact=True)
    def shot(name):
        page.wait_for_timeout(300)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),name
        page.screenshot(path=str(OUT/f"{name}.png"))
    try:
        page.goto(HOST+"/login")
        page.locator("[name=password]").fill("autopilot")
        btn("Unlock dashboard").click()
        page.wait_for_url(HOST+"/",timeout=60000)
        page.locator("main a[href='/scanner']").click()
        page.wait_for_url(HOST+"/scanner")
        page.get_by_text("Demo · example ring, no recognition").wait_for()
        page.evaluate("""Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:()=>Promise.reject(new DOMException('Denied','NotAllowedError'))},configurable:true})""")
        btn("Take Photo").click()
        page.get_by_text("Live camera unavailable",exact=False).wait_for()
        page.reload()
        page.get_by_text("Frame one item").wait_for()
        for width,height in [(375,812),(390,844),(430,932),(1366,850)]:
            page.set_viewport_size({"width":width,"height":height})
            page.evaluate("localStorage.setItem('theme',"+json.dumps("light" if width==430 else "dark")+")")
            page.reload()
            page.get_by_text("Frame one item").wait_for()
            page.wait_for_timeout(600)
            field("Gallery").set_input_files(PHOTO)
            btn("Analyze Product").wait_for()
            page.get_by_alt_text("Photo 1").wait_for()
            shot(f"capture-{width}")
            if width==375:
                context.set_offline(True)
                btn("Analyze Product").click()
                page.get_by_text("You’re offline",exact=False).wait_for()
                context.set_offline(False)
            start=time.monotonic()
            with page.expect_response("**/api/scanner/analyze") as submitted:
                btn("Analyze Product").click()
            result=submitted.value.json()
            print("Response",result.get("error"),result.get("scan",{}).get("status"))
            scan=result["scan"]
            assert scan["provider"]=="mock-template" and not result["cached"]
            page.get_by_text("Seller confirmation",exact=True).wait_for(state="attached")
            elapsed=round((time.monotonic()-start)*1000)
            metrics=page.evaluate("performance.getEntriesByName('scanner capture to response').at(-1)?.detail")
            reports.append(dict(width=width,elapsedMs=elapsed,browser=metrics,**scan["metrics"]))
            print(reports[-1])
            page.evaluate("scrollTo(0,0)")
            page.wait_for_function("document.querySelector('main img')?.naturalWidth>0")
            shot(f"review-{width}")
            field("Material").fill("Verified test material")
            field("Description").fill("Manual edit for test item")
            btn("Regenerate description").click()
            btn("Keep my edit").click()
            assert field("Description").input_value()=="Manual edit for test item"
            field("Purchase cost").fill("31.50")
            btn("Recalculate price").click()
            assert float(field("Selected price").input_value())>31.5
            field("Selected price").fill("64.95")
            page.get_by_text("Break-even",exact=False).first.evaluate("e=>e.scrollIntoView({block:'center'})")
            shot(f"price-{width}")
            with page.expect_response("**/draft") as saved:
                btn("Save Draft").click()
            reports[-1]["pricingMs"]=saved.value.json()["metrics"]["pricingMs"]
            btn("Draft saved").wait_for()
            page.get_by_role("link",name="History",exact=True).click()
            page.locator("main a[href='/scanner/"+scan["id"]+"']").click()
            page.wait_for_url(HOST+"/scanner/"+scan["id"])
            page.reload()
            btn("Draft saved").wait_for()
            assert field("Description").input_value()=="Manual edit for test item"
            assert field("Material").input_value()=="Verified test material"
            assert field("Selected price").input_value()=="64.95"
            page.once("dialog",lambda dialog:dialog.accept())
            btn("Delete scan").click()
            page.wait_for_url(HOST+"/scanner/history")
            assert context.request.get(HOST+"/api/scanner/"+scan["id"]).status==404
            page.goto(HOST+"/scanner")
        print("PASS",reports)
        (OUT/"metrics.json").write_text(json.dumps(reports,indent=2))
    except Exception:
        print("Browser check interrupted")
        page.screenshot(path=str(OUT/"failure.png"))
        raise
    finally:
        browser.close()
