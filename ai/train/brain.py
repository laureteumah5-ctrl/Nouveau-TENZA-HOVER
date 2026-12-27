"""TENZA AI BRAIN: files a pilot that the judge accepted, and puts it in the game.

    npx tsx ai/learn/judge.ts candidate.json --out report.json      # the judge (ai/learn/judge.ts)
    python ai/train/brain.py add candidate.pt --report report.json --note "…"

Refused, or judged for another file or against another pilot than the current
one: nothing changes, a line goes in ai/brain/journal.json. The owner of the game
may still choose a refused one (--chosen "why"): written down as refused AND
chosen, never as accepted. Going back to an earlier pilot, stopping, the list: ai/learn/book.ts.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import shutil
from pathlib import Path

from export import export, place
from model import load
from tenza_lab import ROOT, Lab
from watch import network

BRAIN = ROOT / "ai/brain"
BOOK, JOURNAL = BRAIN / "versions.json", BRAIN / "journal.json"
read = lambda p: json.loads(p.read_text())


def write(p: Path, d) -> None:
    p.write_text(json.dumps(d, indent=1, ensure_ascii=False) + "\n")


def sha(d: dict) -> str:
    return hashlib.sha256(d["data"].encode()).hexdigest()


def refused(net: dict) -> bool:
    """This very pilot was judged already, and refused: other trips are no second chance."""
    return JOURNAL.exists() and any(l["what"] == "refused" and l.get("sha256") == sha(net) for l in read(JOURNAL))


def add(pilot_file: Path, report: dict, note: str, chosen: str = "") -> bool:
    """True: it is now the current pilot."""
    b, today = read(BOOK), datetime.date.today().isoformat()
    now = next(v for v in b["versions"] if v["id"] == b["current"])
    pilot, _, info = load(pilot_file)
    net = network(pilot)
    # (the report must speak of this very pilot, against the one the game has)
    if report["candidate"]["sha256"] != sha(net) or report["against"]["sha256"] != sha(read((BRAIN / now["file"]).with_suffix(".json"))):
        raise SystemExit("this report is not about this pilot against the current one")
    marks = {k: dict(candidate=t["candidate"]["all"], current=t["current"]["all"]) for k, t in report["tests"].items()}
    line = dict(date=today, what="accepted" if report["accepted"] else "refused", version=None, why=report["why"], note=note, against=now["id"], draw=report["draw"], size=report["size"], sha256=report["candidate"]["sha256"], tests=marks)
    if not report["accepted"] and not chosen:
        write(JOURNAL, [*(read(JOURNAL) if JOURNAL.exists() else []), line])
        print(f"refused: {report['why']}")
        return False
    if report["size"] < 1:
        raise SystemExit("judged on a part of the trips only: not enough to enter the game")
    lab = Lab(workers=1, envs=1)
    n = max(v["id"] for v in b["versions"]) + 1
    v = dict(
        id=n, file=f"pilot-v{n}.pt", date=today, note=note, parameters=pilot.size, hidden=pilot.hidden,
        observation=dict(version=lab.info["obsVersion"] if pilot.obs == lab.obs_size else 1, size=pilot.obs), moments=info.get("moments"), reward=lab.info["reward"], guard=True,
        accepted=report["accepted"], why=report["why"], replaces=now["id"], draw=report["draw"],
        exams=dict(normal=report["tests"]["exam normal"]["candidate"], hard=report["tests"]["exam hard"]["candidate"]), tests=marks,
    )
    if not report["accepted"]:
        v["chosen"] = dict(date=today, why=chosen)
        line = dict(line, what="chosen", why=f"{chosen} ({report['why']})")
    if "distances" in report["tests"]:  # (behind someone, at each distance asked for)
        v["distances"] = {k: m for k, m in report["tests"]["distances"]["candidate"].items() if k != "all"}
    lab.close()
    shutil.copy(pilot_file, BRAIN / v["file"])
    (BRAIN / v["file"]).with_suffix(".json").write_text(json.dumps(net))  # (read by the lab's page and the tests)
    export(v)
    write(BOOK, dict(b, current=n, versions=[*b["versions"], v]))
    write(JOURNAL, [*(read(JOURNAL) if JOURNAL.exists() else []), dict(line, version=n)])
    place()
    print(f"version {n} is in the game: {report['why']}")
    return True


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    p = ap.add_subparsers(required=True).add_parser("add")
    p.add_argument("pilot", type=Path)
    p.add_argument("--report", type=Path, required=True)
    p.add_argument("--note", default="")
    p.add_argument("--chosen", default="", help="the owner wants it although the judge refused it: why")
    a = ap.parse_args()
    raise SystemExit(0 if add(a.pilot, read(a.report), a.note, a.chosen.strip()) else 3)
