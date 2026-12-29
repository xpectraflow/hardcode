import hashlib
import json
import os
import pathlib as p
import shutil
import subprocess as sp
import sys
import time

root = p.Path("runs")
root.mkdir(exist_ok=True)
output = p.Path(".tools/baseline")
output.mkdir(exist_ok=True, parents=True)


def snap():
    return {
        str(x): hashlib.sha256(x.read_bytes()).hexdigest()
        for x in root.rglob("*")
        if x.is_file()
    }


old = snap()


def run(name, args, expect=0):
    t = time.monotonic()
    result = sp.run(args, capture_output=True, check=False)
    (output / (name + ".out")).write_bytes(result.stdout)
    (output / (name + ".err")).write_bytes(result.stderr)
    print(
        json.dumps(
            {
                "command": sp.list2cmdline(args),
                "exit": result.returncode,
                "seconds": round(time.monotonic() - t, 2),
                "log": name,
            }
        ),
        flush=True,
    )
    assert result.returncode == expect, (name, result.stderr[-500:])
    return result.stdout


for c in (
    ["git", "rev-parse", "HEAD"],
    ["node", "-v"],
    ["uv", "--version"],
    [sys.executable, "-V"],
    ["uv", "pip", "freeze"],
    [os.environ["FREECAD_CMD"], "--version"],
):
    print(run("version" + str(c[1]).replace("-", ""), c)[:200])
cli = ["node", "src/main.ts"]
os.environ.pop("HARDCODE_RUNS", None)
for d in list(root.iterdir()):
    if (d / "state.json").exists():
        s = json.loads(run(d.name, cli + ["inspect", d.name]))
        print(d.name, s["status"], s["changed"])
os.environ["HARDCODE_RUNS"] = str(output.resolve() / "runs")
for name in ["freecad", "build123d"]:
    a = json.loads(run(name, cli + ["run", "examples/shelf.json", "--cad", name]))
    s = json.loads(run(name + "check", cli + ["inspect", a["id"]]))
    print(a["id"], s["status"], s["attempts"][-1])
    assert (
        not s["changed"]
        and s["status"] == "awaiting_review"
        and len(s["attempts"]) == 4
    )
    folder = output / "runs" / a["id"] / "rev-4"
    path = folder / "plate.step"
    original = path.read_bytes()
    shutil.copyfile(folder.parent / "rev-1" / "plate.step", path)
    assert (
        json.loads(run(name + "swap", cli + ["inspect", a["id"], "--strict"], 2))[
            "status"
        ]
        == "stale"
    )
    run(name + "denied", cli + ["review", a["id"], "accepted", "test"], 1)
    path.write_bytes(original)
    run(name + "restored", cli + ["inspect", a["id"], "--strict"])
run("bad", cli + ["inspect", "../bad"], 1)
assert old == snap()
print("untouched", len(old))
