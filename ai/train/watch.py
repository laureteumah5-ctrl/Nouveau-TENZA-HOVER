"""Makes the page that shows a training: its curve, its marks, its pilots riding in 3D.

    python ai/train/watch.py ai/runs/imit.stages ["Name=ai/runs/better.stages" …]

→ ai/.build/watch/ (index.html and its files; serve the folder to see it).
The first run is the imitation; the others all start from its end, the last one
being the one that counts (the others are drawn in grey).
Can be run while a training goes on: it shows the steps already saved.
"""
from __future__ import annotations

import argparse
import base64
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np

from model import load
from tenza_lab import ROOT

OUT = ROOT / "ai/.build/watch"


def network(pilot) -> dict:
    """The file read by network() in ai/lab/viewer.ts."""
    layers = [m for m in pilot.net if hasattr(m, "weight")]
    data = np.concatenate([p.detach().numpy().astype("<f4").ravel() for m in layers for p in (m.weight, m.bias)])
    return dict(sizes=[layers[0].in_features] + [m.out_features for m in layers], data=base64.b64encode(data.tobytes()).decode())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("stages", nargs="+")
    ap.add_argument("--title", default="TENZA PILOT AI apprend à conduire")
    ap.add_argument("--lead", default="Choisis une étape de l'entraînement et regarde ce que l'IA sait faire à ce moment-là.")
    ap.add_argument("--note", default="")
    a = ap.parse_args()
    shutil.rmtree(OUT, ignore_errors=True)
    (OUT / "pilots").mkdir(parents=True)
    reference, stages, before = None, [], 0.0
    for run, arg in enumerate(a.stages):
        label, d = arg.split("=", 1) if "=" in arg else ("Imitation", arg)
        for f in sorted(Path(d).glob("*.json")):
            s = json.loads(f.read_text())
            if not s["pilot"]:
                reference = s["marks"]
                continue
            name = f"pilots/{run}-{f.stem}.json"
            (OUT / name).write_text(json.dumps(network(load(f.with_suffix(".pt"))[0])))
            seconds = 0.0 if s["step"] == "start" else before + s["seconds"]
            stages.append(dict(step=s["step"], run=run, label=label, moments=s["moments"], minutes=round(seconds / 60, 2), marks=s["marks"], file=name, guard="garde-fou" in label))
        if run == 0:
            before = 60 * stages[-1]["minutes"]
    # (the pilot kept in ai/brain: marked, and shown first)
    book = ROOT / "ai/brain/versions.json"
    if book.exists():
        b = json.loads(book.read_text())
        now = next(v for v in b["versions"] if v["id"] == b["current"])
        kept = json.loads((ROOT / "ai/brain" / now["file"]).with_suffix(".json").read_text())["data"]
        for s in stages:
            if json.loads((OUT / s["file"]).read_text())["data"] == kept:
                s["version"] = now["id"]
    (OUT / "training.json").write_text(json.dumps(dict(title=a.title, lead=a.lead, note=a.note, reference=reference, stages=stages), ensure_ascii=False))
    subprocess.run(["npx", "esbuild", "ai/lab/viewer.ts", "--bundle", "--format=esm", "--minify", f"--outfile={OUT}/viewer.js", "--log-level=warning"], cwd=ROOT, check=True)
    (OUT / "index.html").write_text((ROOT / "ai/lab/viewer.html").read_text().replace("./viewer.ts", "./viewer.js"))
    print(f"{len(stages)} steps → {OUT}")


if __name__ == "__main__":
    main()
