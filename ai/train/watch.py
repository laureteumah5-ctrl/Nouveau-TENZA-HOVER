"""Makes the page that shows a training: its curve, its marks, its pilots riding in 3D.

    python ai/train/watch.py ai/runs/imit.stages [ai/runs/better.stages]

→ ai/.build/watch/ (index.html and its files; serve the folder to see it).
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
    ap.add_argument("stages", nargs="+", type=Path)
    ap.add_argument("--title", default="TENZA PILOT AI apprend à conduire")
    ap.add_argument("--lead", default="Choisis une étape de l'entraînement et regarde ce que l'IA sait faire à ce moment-là.")
    ap.add_argument("--note", default="")
    a = ap.parse_args()
    shutil.rmtree(OUT, ignore_errors=True)
    (OUT / "pilots").mkdir(parents=True)
    reference, stages, before = None, [], 0.0
    for run, d in enumerate(a.stages):
        end = 0.0
        for f in sorted(d.glob("*.json")):
            s = json.loads(f.read_text())
            if not s["pilot"]:
                reference = s["marks"]
                continue
            name = f"pilots/{run}-{f.stem}.json"
            (OUT / name).write_text(json.dumps(network(load(f.with_suffix(".pt"))[0])))
            end = 0.0 if s["step"] == "start" else s["seconds"]
            stages.append(dict(step=s["step"], moments=s["moments"], minutes=round((before + end) / 60, 2), marks=s["marks"], file=name))
        before += end
    (OUT / "training.json").write_text(json.dumps(dict(title=a.title, lead=a.lead, note=a.note, reference=reference, stages=stages), ensure_ascii=False))
    subprocess.run(["npx", "esbuild", "ai/lab/viewer.ts", "--bundle", "--format=esm", "--minify", f"--outfile={OUT}/viewer.js", "--log-level=warning"], cwd=ROOT, check=True)
    (OUT / "index.html").write_text((ROOT / "ai/lab/viewer.html").read_text().replace("./viewer.ts", "./viewer.js"))
    print(f"{len(stages)} steps → {OUT}")


if __name__ == "__main__":
    main()
