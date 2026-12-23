"""TENZA AI BRAIN: the pilots kept, with the marks they really got.

    python ai/train/brain.py add ai/runs/b.pt --note "first model"   # takes both exams, then files it
    python ai/train/brain.py list

A new pilot becomes the current one only if it does at least as well as the
current one on the same trips, at both exams; otherwise it is filed as refused.
From version 2 on, the exams are taken with the game's guard (src/ai/guard.ts), as the players get it.
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
from pathlib import Path

from model import load
from tenza_lab import ROOT, Lab
from train import exams, play, show
from watch import network

BRAIN = ROOT / "ai/brain"
BOOK = BRAIN / "versions.json"


def book() -> dict:
    return json.loads(BOOK.read_text()) if BOOK.exists() else dict(current=None, versions=[])


def write(b: dict) -> None:
    BRAIN.mkdir(parents=True, exist_ok=True)
    BOOK.write_text(json.dumps(b, indent=1, ensure_ascii=False) + "\n")


def verdict(new: dict, old: dict | None) -> tuple[bool, str]:
    """May `new` replace `old`? Successes at both exams, and nobody hit more often."""
    if old is None:
        return True, "first pilot"
    hits = lambda r: sum(r["all"]["failures"].get(k, 0) for k in ("hitPerson", "hitVehicle"))
    for ex in ("normal", "hard"):
        a, b = new[ex]["all"], old[ex]["all"]
        if a["success"] < b["success"]:
            return False, f"{ex} exam: {100 * a['success']:.1f} % against {100 * b['success']:.1f} %"
        if hits(new[ex]) > hits(old[ex]):
            return False, f"{ex} exam: {hits(new[ex])} people or vehicles hit against {hits(old[ex])}"
    return True, "at least as good at both exams"


def add(a) -> None:
    b = book()
    pilot, _, info = load(a.pilot)
    lab = Lab(envs=64)
    results = {ex: play(lab, trips, pilot, guard=True) for ex, trips in exams(lab.kinds).items()}
    reference = {ex: play(lab, trips, None) for ex, trips in exams(lab.kinds).items()}
    for ex, r in results.items():
        show(f"{a.pilot.stem}, {ex} exam", r)
    now = next((v for v in b["versions"] if v["id"] == b["current"]), None)
    # (the current pilot takes the exam again: the lab may have changed since; both with the game's guard)
    old = {ex: play(lab, trips, load(BRAIN / now["file"])[0], guard=True) for ex, trips in exams(lab.kinds).items()} if now else None
    ok, why = verdict(results, old)
    n = len(b["versions"]) + 1
    name = f"pilot-v{n}.pt"
    BRAIN.mkdir(parents=True, exist_ok=True)
    shutil.copy(a.pilot, BRAIN / name)
    (BRAIN / name).with_suffix(".json").write_text(json.dumps(network(pilot)))  # (read by the lab's page and the tests)
    b["versions"].append(dict(
        id=n, file=name, date=datetime.date.today().isoformat(), note=a.note, parameters=pilot.size, hidden=pilot.hidden,
        observation=dict(version=lab.info["obsVersion"], size=lab.obs_size), moments=info.get("moments"), reward=lab.info["reward"], guard=True,
        accepted=ok, why=why, replaces=b["current"] if ok else None, exams=results, reference=reference,
    ))
    if ok:
        b["current"] = n
    write(b)
    lab.close()
    print(f"\nversion {n}: {'current' if ok else 'refused'} ({why})")


def ls(_a) -> None:
    b = book()
    for v in b["versions"]:
        e = v["exams"]
        print(f"{'→' if v['id'] == b['current'] else ' '} v{v['id']}  {v['date']}  normal {100 * e['normal']['all']['success']:.1f} %  hard {100 * e['hard']['all']['success']:.1f} %  {'' if v['accepted'] else 'refused: '}{v['why']}  {v['note']}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(required=True)
    p = sub.add_parser("add")
    p.add_argument("pilot", type=Path)
    p.add_argument("--note", default="")
    p.set_defaults(run=add)
    sub.add_parser("list").set_defaults(run=ls)
    a = ap.parse_args()
    a.run(a)
