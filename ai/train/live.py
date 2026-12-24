"""The training of the moment, for the page of ai/train/watch.py ("En direct").

    python ai/train/live.py ai/runs/n6 --name "Contourner les piétons" --state training --minutes 40

→ ai/.build/live/: live.json (the state, the curve, the marks) and the pilots
saved so far, to put beside the page's own files. Run it again at each step;
`--known` lists the pilots already sent, so that only the new ones are written.
"""
from __future__ import annotations

import argparse
import datetime
import json
from pathlib import Path

from model import load
from tenza_lab import ROOT, Lab
from train import midterm, play
from watch import network

OUT = ROOT / "ai/.build/live"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("run", type=Path)
    ap.add_argument("--name", required=True)
    ap.add_argument("--state", choices=["training", "judging", "accepted", "refused"], default="training")
    ap.add_argument("--minutes", type=float, default=40)
    ap.add_argument("--text", default="")
    ap.add_argument("--known", type=Path)
    a = ap.parse_args()
    (OUT / "pilots").mkdir(parents=True, exist_ok=True)
    marks = ROOT / "ai/.build/reference-marks.json"
    if not marks.exists():
        lab = Lab(envs=64)
        marks.write_text(json.dumps(play(lab, midterm(lab), None, guard=True)))
        lab.close()
    known = set(a.known.read_text().split()) if a.known and a.known.exists() else set()
    stages = []
    for f in sorted((a.run / "candidate.stages").glob("*.json")):
        s = json.loads(f.read_text())
        if not s["pilot"]:
            continue
        name = f"pilots/{a.run.name}-{f.stem}.json"
        if name not in known:
            (OUT / name).write_text(json.dumps(network(load(f.with_suffix(".pt"))[0])))
        stages.append(dict(step=s["step"], run=0, label="Après", moments=s["moments"], minutes=round(s["seconds"] / 60, 2), marks=s["marks"], file=name, guard=True))
    live = dict(name=a.name, state=a.state, planned=a.minutes, done=stages[-1]["minutes"] if stages else 0, updated=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), text=a.text)
    (OUT / "live.json").write_text(json.dumps(dict(title=a.name, lead="", note="", reference=json.loads(marks.read_text()), stages=stages, live=live), ensure_ascii=False))
    print("\n".join(s["file"] for s in stages if s["file"] not in known))


if __name__ == "__main__":
    main()
