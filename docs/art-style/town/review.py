"""Reproduce the town art review against two disposable seed-10 dev worlds.

Requires Playwright, Chromium and Node. No persistent player saves are touched.
Use --before for the original build, --bench for live 1080p measurements.
"""

import argparse
import json
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
BASELINE = "e9d77d1c601e480d84dbcabd65d60c632c564935"
SHOTS = ("village", "sell", "forge", "pick", "miner", "smithy")
POSES = {
    # x, z, yaw, pitch. Both stalls face the player spawn at (0, 6).
    "village": (0.42, 5.14, math.pi - 0.012, -0.026),
    "sell": (-1.55, 7.74, math.pi - 0.727 - 0.255, -0.041),
    "forge": (1.55, 7.74, math.pi + 0.727 - 0.225, -0.041),
    "pick": (0, 5.1, -0.80, -0.085),
    "miner": (0, 6, math.pi, -0.21),
}

# Record the screen's existing receivers. Inject only display fixtures, never
# submit crafts, inventory changes or digs to any server.
HOOKS = """
window.review = {
  pose([x,z,yaw,pitch]) {
    const p=__game.P;
    p.pos.set(x,.05,z); p.vel.set(0,0,0);
    p.yaw=yaw; p.pitch=pitch;
  },
  pick(tier) {
    this.packet({t:'me',me:{...__game.me,...review.picks[tier]}});
  },
  miner(sw=0) {
    this.packet({t:'pos',id:'visitor',name:'阿嶺',x:.70,y:0,z:8.30,yaw:-.51,sw,tier:3});
  },
  async ready() {
    if(Grotto.ready) await Grotto.ready();
  },
  begin(step,info) {
    // Same neutral reference as when openForge() captures the phone pose.
    __game.aim.tq.identity();
    window.fq0=__game.aim.tq.clone();
    this.ui.begin(step,info);
  }
};
for (const [name,method] of [['ForgeUI','make'],['ForgeScene','make'],['Link','world']]) {
  Object.defineProperty(window, name, {configurable:true,set(api) {
    const original=api[method];
    api[method]=(...args)=>{
      if(name==='Link') review.packet=args[1];
      const value=original(...args);
      if(name==='Link'){
        // Ignore automatic completion events from the isolated motion fixtures.
        const send=value.send;
        value.send=m=>m.t==='forge'?true:send.call(value,m);
      } else if(name==='ForgeScene'||!window.ForgeScene) review.ui=value;
      return value;
    };
    Object.defineProperty(window,name,{value:api, writable:true,configurable:true});
  }});
}
"""

# Tick the real input and scoring state, then use the normal game render for
# the selected frame. No forge event is submitted. The two outcomes are fixtures.
FORGE = """
name=>{
  const ui=review.ui;
  const info={tier:3,q:3,fail:.32,cost:{gold:90}};
  review.begin(name==='boom'?'hammer':name,info);
  function advance(seconds, controls=()=>[0,0,0]){
    const n=Math.ceil(seconds/.05);
    for(let i=0;i<n;i++){
      const [yaw,pitch,roll]=controls(i/n);
      ui.input({rel:{yaw,pitch,roll}});
      ui.frame(seconds/n);
    }
  }
  let pose=[0,0,0];
  if(name==='cut') advance(4.45,t=>[0,0,.055*Math.sin(t*11)]);
  if(name==='edge'){
    const push=t=>[.34-.52*t,-.5,0];
    advance(3.35,push); pose=push(1);
  }
  if(name==='hammer'||name==='boom'){
    advance(1.2);
    ui.input({gesture:{s:.65}});
    ui.result(name==='boom'?{boom:true}:{ok:true,q:4,next:.4,cost:{gold:108},attrName:'鋒利'});
    advance(name==='boom'?.34:.2);
  }
  if(name==='quench'){
    advance(.30,t=>[0,-1.3*t,0]);
    pose=[0,-1.3,0]; advance(.65,()=>pose);
  }
  __game.aim.tq.setFromEuler(new THREE.Euler(pose[1],pose[0],pose[2],'YXZ'));
  __game.render();
}
"""


# Motion card time marks. These are shots during the actual step, without
# speeding up the 11 s cut or the 24 s grind to fit the length of a storyboard.
MOTION = {
    "cut": [0, 800, 2400, 3200],
    "edge": [0, 500, 2500, 3000],
    "hammer": [0, 180, 600, 900],
    "boom": [0, 180, 600, 900],
    "quench": [0, 300, 600, 1600],
}

SAMPLE = """
([name,ms])=>{
  const ui=review.ui, hit=name==='hammer'||name==='boom';
  if(!ms){
    review.begin(hit?'hammer':name,{tier:3,q:3,fail:.32});
    if(hit) ui.input({gesture:{s:.65}});
  }
  // __game.render advances the clock by 16 ms. Stop direct simulation one
  // frame early and carry the final input through the game's normal path.
  const from=ui.state.t, target=Math.max(.016,ms/1000);
  const span=Math.max(0,target-.016-from), n=Math.ceil(span/.04);
  function controls(t) {
    let yaw=0, pitch=0, roll=0;
    if(name==='cut') roll=.08*Math.sin(t*4);
    if(name==='edge'){
      yaw=.4-.8*Math.min(t/2.5,1);
      pitch=-.5*Math.min(1,t*2,Math.max(0,6-2*t));
    }
    if(name==='quench') pitch=-1.4*Math.min(1,Math.max(0,t-.24)/.36);
    return {yaw,pitch,roll};
  }
  for(let i=1;i<=n;i++){
    ui.input({rel:controls(from+span*i/n)});
    ui.frame(span/n);
  }
  if(hit && ms===180) ui.result(name==='boom'?{boom:true}:{ok:true,q:4,next:.4,attrName:'鋒利'});
  const {yaw,pitch,roll}=controls(target);
  __game.aim.tq.setFromEuler(new THREE.Euler(pitch,yaw,roll,'YXZ'));
  __game.render();
}
"""


def prepare(tmp, args):
    if args.before:
        archive = subprocess.check_output(
            ["git", "archive", BASELINE, "web", "worker", "dev/server.mjs"], cwd=ROOT
        )
        subprocess.run(["tar", "-xf", "-"], input=archive, cwd=tmp, check=True)
    else:
        (tmp / "dev").mkdir()
        shutil.copy(ROOT / "dev/server.mjs", tmp / "dev")
        shutil.copytree(ROOT / "worker", tmp / "worker")
        (tmp / "web").symlink_to(ROOT / "web", target_is_directory=True)
    # Derive HUD values from the very same rules as this checkout's server.
    script = """
      import { MATERIAL, START_PICK, pickStats } from './worker/game.js';
      console.log(JSON.stringify(MATERIAL.map(({tier,name})=>{
        const pick={...START_PICK,tier,q:tier,name:name+(tier?' +'+tier:'')};
        return {pick,stats:pickStats(pick)};
      })));
    """
    args.picks = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=tmp)
    )
    data = tmp / "dev/.data"
    data.mkdir()
    for mode in args.modes:
        meta = dict(id=mode, seed=10, n=0, mined=[0] * 5, created=1)
        (data / f"world-{mode}.json").write_text(json.dumps(dict(meta=meta, log=[])))


def measure(page):
    page.evaluate(
        "pose=>{review.pose(pose); review.pick(4); review.miner()}", POSES["village"]
    )
    page.evaluate("()=>review.ready()")
    # Include a detailed cut and all ornaments on builds that support them.
    page.evaluate("""()=>{
      __game.forge.finish?.({back:new Float32Array(41).fill(.01),
                            edge:new Float32Array(31).fill(-.01)}, false);
    }""")
    page.evaluate("window.peerTimer=setInterval(()=>review.miner(),1000)")
    village = page.evaluate("__game.benchmark(5000)")
    assert page.evaluate("__game.others===1"), "peer disappeared during measurement"
    page.evaluate("""()=>{
      clearInterval(peerTimer);
      review.packet({t:'gone',id:'visitor'});
      review.begin('hammer',{tier:3,q:3,fail:.32});
    }""")
    hammer = page.evaluate("__game.benchmark(5000)")
    assert page.evaluate("__game.forgeStep==='hammer'"), "hammer overlay is closed"
    return {"village": village, "hammer": hammer}


def record(page, folder, args):
    counts = {}

    def capture(name):
        counts[name] = page.evaluate("__game.stats")
        page.screenshot(path=folder / f"{name}.png")
        print(
            folder.name,
            name,
            counts[name]["triangles"],
            counts[name]["calls"],
            flush=True,
        )

    # Switch to 16 ms steps and drain the previously requested animation frame.
    page.evaluate("async()=>{__game.render();await new Promise(requestAnimationFrame)}")
    for name, pose in POSES.items():
        if name not in args.only:
            continue
        page.evaluate("pose=>review.pose(pose)", pose)
        if name == "pick":
            for tier in range(5):
                page.evaluate(
                    "async tier=>{review.pick(tier); await review.ready(); __game.render()}",
                    tier,
                )
                capture(f"pick-{tier}")
            page.evaluate("review.pick(0)")
        elif name == "miner":
            page.evaluate("review.miner()")
            page.evaluate("()=>review.ready()")
            # Let the normal interpolation turn the remote player towards us.
            page.evaluate(
                "()=>{for(let i=0;i<18;i++){review.miner(); __game.render()}}"
            )
            # Remote swing is the existing 1/3 s shoulder animation.
            previous = 0
            for index, n in enumerate([0, 5, 10, 21]):
                page.evaluate(
                    """([start,count])=>{
                  review.miner(start);
                  for(let i=0;i<count;i++) __game.render();
                }""",
                    [int(index == 1), max(1, n - previous)],
                )
                capture(f"miner-{index}")
                previous = n
            page.evaluate("review.packet({t:'gone',id:'visitor'})")
        else:
            page.evaluate("__game.render()")
            capture(name)
    if "smithy" in args.only or "motion" in args.only:
        page.evaluate("pose=>{review.pose(pose); __game.render()}", POSES["forge"])
    if "smithy" in args.only:
        for name in ["cut", "edge", "hammer", "boom", "quench"]:
            page.evaluate(FORGE, name)
            capture(name)
    if "motion" in args.only:
        for name, marks in MOTION.items():
            for ms in marks:
                page.evaluate(SAMPLE, [name, ms])
                capture(f"{name}-{ms}")
    return counts


def run(browser, args, mode, bench):
    folder = args.out / mode
    folder.mkdir(parents=True, exist_ok=True)
    width = 1920 if bench else (768 if args.only == ["motion"] else 1280)
    page = browser.new_page(viewport=dict(width=width, height=width * 9 // 16))
    page.add_init_script(HOOKS)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def check_console(message):
        if message.type == "error" or message.text.startswith(
            "Could not load town asset"
        ):
            errors.append(message.text[:500])

    page.on("console", check_console)
    page.goto(f"http://localhost:{args.port}/?world={mode}&art={mode}")
    page.wait_for_function(
        "window.__game && __game.W && __game.WI.online && __game.me", timeout=90000
    )
    assert page.evaluate("__game.WI.seed===10 && !__game.WI.n")
    page.keyboard.press("p")
    page.evaluate("picks=>{review.picks=picks}", args.picks)
    page.add_style_tag(
        content="#sound,#arrow,#guide,#news,#homeArrow,#hint {display:none!important}"
    )
    page.evaluate("()=>review.ready()")
    gpu = page.evaluate("""()=>{
      const canvas=document.getElementById('c');
      const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    }""")
    result = dict(chromium=browser.version, renderer=gpu, seed=10)
    if bench:
        result["benchmark"] = measure(page)
        print(mode, result, flush=True)
        filename = "bench.json"
    else:
        result["frames"] = record(page, folder, args)
        filename = "stats.json"
    (folder / filename).write_text(json.dumps(result, indent=2) + "\n")
    page.close()
    assert not errors, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8830)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument(
        "--modes", nargs="+", choices=["moss", "dusk"], default=["moss", "dusk"]
    )
    parser.add_argument("--only", nargs="+", choices=SHOTS + ("motion",), default=SHOTS)
    parser.add_argument("--before", action="store_true")
    parser.add_argument("--bench", action="store_true")
    parser.add_argument("--bench-only", action="store_true")
    parser.add_argument("--swiftshader", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out) as temp, sync_playwright() as p:
        prepare(Path(temp), args)
        server = subprocess.Popen(
            ["node", "dev/server.mjs", str(args.port)], cwd=temp, stdout=subprocess.PIPE
        )
        try:
            if not server.stdout.readline().startswith(b"dev server"):
                raise RuntimeError("isolated server did not start")
            flags = (
                ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]
                if args.swiftshader
                else []
            )
            browser = p.chromium.launch(
                executable_path=shutil.which("chromium"), args=flags
            )
            if not args.bench_only:
                for mode in args.modes:
                    run(browser, args, mode, False)
            if args.bench or args.bench_only:
                for mode in args.modes:
                    run(browser, args, mode, True)
            browser.close()
        finally:
            server.terminate()
            server.wait()


if __name__ == "__main__":
    main()
