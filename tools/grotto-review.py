"""Record live WebGL proposals and measure their cost against isolated, disposable worlds."""

import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
POSES = {
    "hall": [-1, 0.08, -0.4, -0.86, -0.09],
    "tunnel": [5.406, 0.05, -8.008, -1.04, -0.09],
    "ore": [6.877, 0.32, -10.27, -0.577, -0.29],
}
# Move the player, not the camera or terrain. Gravity stays on.
POSE = """([x,y,z,yaw,pitch])=>{
  const p=__game.P;
  p.pos.set(x,y,z); p.vel.set(0,0,0); p.yaw=yaw; p.pitch=pitch;
}"""
NETWORK = """()=>{
  const req = ['navigation','resource'].flatMap(t=>performance.getEntriesByType(t));
  const sum = key => req.reduce((s,r)=>s+r[key],0);
  const gl = document.getElementById('c').getContext('webgl2') || document.getElementById('c').getContext('webgl');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {requests:req.length, body:sum('encodedBodySize'), transfer:sum('transferSize'),
    renderer:debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)};
}"""
# Record CPU time separately from frame intervals. Preserve arguments and return values.
PROBE = """()=>{
  window.trace={stream:[],carve:[]};
  for(const key of Object.keys(trace)){
    const w=__game.W, original=w[key];
    w[key]=(...args)=>{
      const t=performance.now(), result=original(...args), dt=performance.now()-t;
      if(result) trace[key].push({ms:+dt.toFixed(2),result});
      return result;
    }
  }
}"""
TRAVEL = """async ()=>{
  const tick=()=>new Promise(requestAnimationFrame);
  let t=await tick(), worst=0, calls=0, triangles=0;
  for(let i=1;i<=30;i++){
    const u=Math.min(1,i/22);
    __game.P.pos.set(-1+6.406*u,.08,-.4-7.608*u);
    const next=await tick();
    worst=Math.max(worst,next-t); t=next;
    calls=Math.max(calls,__game.stats.calls);
    triangles=Math.max(triangles,__game.stats.triangles);
  }
  return {worstMs:+worst.toFixed(1), calls, triangles,
    builds:trace.stream.length, peakStreamMs:Math.max(0,...trace.stream.map(f=>f.ms))};
}"""
SWINGS = """async ()=>{
  const tick=()=>new Promise(requestAnimationFrame);
  let t=await tick(), worst=0, calls=0, triangles=0;
  for(let i=0;i<2;i++){
    if(!__game.swing('swing','down',.86)) throw Error('swing refused');
    // The game caps simulation dt at 50 ms, including on software renderers.
    let elapsed=0;
    while(elapsed<540){
      const next=await tick();
      elapsed+=Math.min(50,next-t); worst=Math.max(worst,next-t); t=next;
      calls=Math.max(calls,__game.stats.calls);
      triangles=Math.max(triangles,__game.stats.triangles);
    }
  }
  return {worstMs:+worst.toFixed(1), calls, triangles, carves:trace.carve, bag:__game.bag};
}"""


def prepare(folder, modes):
    for source in ["dev/server.mjs", "worker/worldlog.js"]:
        (folder / source).parent.mkdir(exist_ok=True)
        shutil.copy(ROOT / source, folder / source)
    (folder / "web").symlink_to(ROOT / "web", target_is_directory=True)
    data = folder / "dev/.data"
    data.mkdir()
    for mode in modes:
        meta = dict(id=mode, seed=10, created=1, n=0, mined=[0] * 5)
        (data / f"world-{mode}.json").write_text(json.dumps(dict(meta=meta, log=[])))


def record(browser, args, mode):
    page = browser.new_page(
        viewport=dict(width=args.width, height=args.width * 9 // 16)
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None
    )
    page.goto(f"http://localhost:{args.port}/?world={mode}&art={mode}")
    page.wait_for_function("window.__game && __game.W && __game.WI.online")
    assert page.evaluate("__game.WI.seed===10 && !__game.WI.n")
    page.keyboard.press("p")
    page.evaluate(PROBE)
    net = page.evaluate(NETWORK)
    print(mode, "cold load", net, flush=True)
    for name, pose in POSES.items():
        if name == "tunnel":
            print(mode, "travel", page.evaluate(TRAVEL), flush=True)
        page.evaluate(POSE, pose)
        if name == "ore":
            page.evaluate(
                "() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))"
            )
            strikes = page.evaluate(SWINGS)
            print(mode, "strikes", strikes, flush=True)
            assert len(strikes["carves"]) == 2 and any(strikes["bag"])
            page.evaluate("__game.P.yaw=-.74")  # Keep the blade clear of the exposed vein.
        stats = page.evaluate("ms=>__game.benchmark(ms)", args.ms)
        print(mode, name, stats, flush=True)
        page.screenshot(path=args.out / f"{mode}-{name}.png")
        assert stats["peakCalls"] <= 60 and stats["peakTriangles"] <= 80000
        assert not errors, errors
    assert page.evaluate(NETWORK) == net, "additional downloads during play"
    # Step just the optional motion proof at 16 ms. Never time these frames.
    if args.motion:
        # Turn back to the exposed ore. Drain the queued real-time frame before stepping.
        page.evaluate("__game.P.yaw=-.50")
        page.evaluate("async()=>{__game.render();await new Promise(requestAnimationFrame)}")
        assert page.evaluate("__game.swing()")
        last = 0
        for n in [1, 9, 19, 31]:
            page.evaluate("count=>{for(let i=0;i<count;i++)__game.render()}", n - last)
            page.screenshot(path=args.out / f"{mode}-hit-{n}.png")
            last = n
    assert not errors, errors
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8798)
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--ms", type=int, default=10000)
    parser.add_argument("--swiftshader", action="store_true")
    parser.add_argument("--motion", action="store_true")
    parser.add_argument(
        "--modes", nargs="+", choices=["moss", "dusk"], default=["moss", "dusk"]
    )
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
        prepare(Path(folder), args.modes)
        proc = subprocess.Popen(
            ["node", "dev/server.mjs", str(args.port)],
            cwd=folder,
            stdout=subprocess.PIPE,
        )
        try:
            if not proc.stdout.readline().startswith(b"dev server"):
                raise RuntimeError("isolated server did not start")
            flags = (
                ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]
                if args.swiftshader
                else []
            )
            browser = p.chromium.launch(
                executable_path=shutil.which("chromium"), args=flags
            )
            print("Chromium", browser.version, flush=True)
            for mode in args.modes:
                record(browser, args, mode)
            browser.close()
        finally:
            proc.terminate()
            proc.wait()


if __name__ == "__main__":
    main()
