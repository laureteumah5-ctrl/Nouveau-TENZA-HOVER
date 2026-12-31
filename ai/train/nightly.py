"""One round of the continuous improvement (TENZA SELF LEARNING ENGINE).

    python ai/train/nightly.py --minutes 60 [--draw 20261223] [--needs needs.json] [--session ai/runs/session] [--file]

1. looks where the current pilot fails, on trips of its own;
2. trains a copy of it (or of ai/brain/ahead-v<current>.pt: further on already, not
   yet clearly better), every other time after a lesson from the reference driver, with more of those trips, and more of what went wrong in
   the players' games (--needs: /api/experiences/needs; --session: ai/learn/session.ts);
3. has the copy judged against the current pilot (ai/learn/judge.ts);
   refused because it zigzags: it trains again (zigzags cost points), then a new judgement;
4. --file: accepted, it becomes the current one (ai/train/brain.py); refused, only the journal knows.

The pilot of the game is never trained nor touched while this runs. Written in
--out: candidate.pt, report.json, summary.md. The exit code is 0 whenever the
round went to its end, refused or not.
"""
from __future__ import annotations

import argparse
import datetime
import json
import subprocess
import sys
from pathlib import Path

from model import load
from tenza_lab import ROOT, Lab, build
from train import MIX, play
from watch import network

BRAIN = ROOT / "ai/brain"
# How boldly it learns: one round after another tries another way
WAYS = [dict(lr=5e-5, std=-2.6, clip=0.1), dict(lr=1e-4, std=-2.2, clip=0.15), dict(lr=2e-5, std=-2.6, clip=0.1), dict(lr=2e-4, std=-2.0, clip=0.2)]


def mix_for(weak: dict[str, int], needs: dict[str, float], usual: dict[str, float]) -> dict[str, float]:
    """The usual mix, up to twice as much of what the pilot fails at, and up to twice as much again of what goes wrong in the game."""
    failed = sum(weak.values())
    return {k: round(w * (1 + min(1, 2 * weak.get(k, 0) / failed if failed else 0)) * min(2.0, max(1.0, float(needs.get(k, 1)))), 3) for k, w in usual.items()}


def read_needs(p: Path | None) -> dict[str, float]:
    """What the server said, or nothing: asleep, an older one, a page instead of numbers… the round goes on without it."""
    try:
        d = json.loads(p.read_text())["needs"]
        return {k: float(d[k]) for k in MIX if k in d and 1 <= float(d[k]) <= 2}
    except (AttributeError, OSError, ValueError, KeyError, TypeError):
        print("the server says nothing of the players' games: without it", flush=True)
        return {}


def summary(r: dict | None, now: int, minutes: float, mix: dict, needs: dict, name: str) -> str:
    """For people (French): read by whoever decides to merge."""
    out = [f"## TENZA PILOT : séance du {name}", ""]
    if r is None:
        return "\n".join([*out, f"**Refusé** : après {minutes:g} minutes d'entraînement, rien de mieux que la version {now}. Le jeu ne change pas.", ""])
    out += [f"**{'Accepté' if r['accepted'] else 'Refusé'}** : {r['why']}", "", f"| Test (mêmes trajets pour les deux) | Candidat | Version {now} | Véhicules ou personnes touchés | Vitesse moyenne (km/h) | Temps au-dessus de la limite |", "|---|---|---|---|---|---|"]
    hits = lambda m: sum(m["failures"].get(k, 0) for k in ("hitVehicle", "hitPerson"))
    for k, t in r["tests"].items():
        a, b = t["candidate"]["all"], t["current"]["all"]
        out.append(f"| {k} ({a['trips']} trajets) | {100 * a['success']:.1f} % | {100 * b['success']:.1f} % | {hits(a)} / {hits(b)} | " + (f"{3.6 * a['speed']:.1f} / {3.6 * b['speed']:.1f} | {100 * a['over']:.1f} % / {100 * b['over']:.1f} % |" if a["speed"] else "– | – |"))
    if gaps := r["tests"].get("distances"):
        out += ["", f"| Distance de sécurité demandée | Candidat : temps à la bonne distance | Version {now} |", "|---|---|---|"]
        out += [f"| {k} | {100 * m['kept']:.0f} % | {100 * gaps['current'][k]['kept']:.0f} % |" for k, m in gaps["candidate"].items() if k != "all"] + [""]
    if r["towns"]["candidate"]:
        a, b = (sum(t["cars"] for t in r["towns"][w]) for w in ("candidate", "current"))
        out.append(f"| town ({len(r['towns']['candidate'])} × 3 minutes de PNJ en ville) | – | – | {a} / {b} | – | – |")
    if not r["accepted"]:
        out += ["", "Le juge s'arrête au premier test perdu. Le jeu ne change pas.", *[f"- {w}" for w in r["reasons"]]]
    more = [f"{k} ×{mix[k] / MIX[k]:.1f}" for k in mix if mix[k] > 1.15 * MIX[k]]
    out += ["", f"Entraînement : {minutes:g} minutes ; davantage de : {', '.join(more) or 'rien de particulier'} ; expériences des joueurs : {'prises en compte' if needs else 'aucune'}. Tirage {r['draw']}, jugé en {r['seconds']} s.", ""]
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--minutes", type=float, default=60)
    ap.add_argument("--draw", type=int, default=int(datetime.date.today().strftime("%Y%m%d")))
    ap.add_argument("--needs", type=Path)
    ap.add_argument("--session", type=Path)
    ap.add_argument("--candidate", type=Path, help="already trained: only judged")
    ap.add_argument("--size", type=float, default=1, help="part of the trips to judge on (under 1: a trial, never filed)")
    ap.add_argument("--out", type=Path, default=ROOT / "ai/runs/nightly")
    ap.add_argument("--file", action="store_true")
    ap.add_argument("--again", type=int, default=2, help="trainings more at most for a pilot the judge refuses because it zigzags")
    ap.add_argument("--lesson", type=float, default=15, help="minutes of each of them")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    build()  # (the lab as the code is now, never an older one)
    b = json.loads((BRAIN / "versions.json").read_text())
    now = next(v for v in b["versions"] if v["id"] == b["current"])
    start = BRAIN / now["file"]
    # (the judge still compares with the pilot of the game; that file is of no use once another version is current)
    ahead = BRAIN / f"ahead-v{now['id']}.pt"
    base = ahead if ahead.exists() else start
    needs = read_needs(a.needs)
    file, mix = a.out / "candidate.pt", dict(MIX)
    if a.candidate:
        file = a.candidate
    else:
        lab = Lab(envs=64)
        weak = play(lab, [(k, 21000 + (a.draw % 1000) * 28 + i, (i % 21) / 10) for k in lab.kinds for i in range(max(10, int(84 * a.size)))], load(base)[0], guard=True)
        lab.close()
        weak = {k: sum(m["failures"].values()) for k, m in weak.items() if k != "all"}
        mix = mix_for(weak, needs, MIX)
        print(f"{base.stem} fails at {({k: n for k, n in weak.items() if n}) or 'nothing'} ; mix {mix}", flush=True)
        (a.out / "mix.json").write_text(json.dumps(mix))
        w, minutes = WAYS[a.draw % len(WAYS)], a.minutes
        if a.draw // len(WAYS) % 2 == 0:
            # Practice alone does not teach it to get past someone standing there: the reference driver shows it
            lesson = min(20.0, minutes / 4)
            subprocess.run([sys.executable, str(ROOT / "ai/train/train.py"), "keep", "--round", "--from", str(base), "--out", str(a.out / "lesson.pt"), "--minutes", str(lesson), "--seed", str(a.draw)], check=True)
            base, minutes = a.out / "lesson.pt", minutes - lesson
        subprocess.run([sys.executable, str(ROOT / "ai/train/train.py"), "improve", "--from", str(base), "--out", str(file), "--minutes", str(minutes), "--guard", "--seed", str(a.draw), "--mix", str(a.out / "mix.json"),
                        "--lr", str(w["lr"]), "--std", str(w["std"]), "--clip", str(w["clip"]), *(["--session", str(a.session)] if a.session else [])], check=True)
    old = network(load(start)[0])
    from brain import add, refused
    report, filed = None, False
    for again in range(a.again + 1):
        new = network(load(file)[0])
        (a.out / "candidate.json").write_text(json.dumps(new))
        report = None
        if refused(new):
            print("this very pilot was refused already: not judged again", flush=True)
        elif new["data"] != old["data"]:
            # (another pilot, another draw: never the same trips until one passes by luck)
            tsx = "npx.cmd" if sys.platform == "win32" else "npx"
            done = subprocess.run([tsx, "tsx", "ai/learn/judge.ts", str((a.out / "candidate.json").resolve()), "--draw", str(a.draw + again * 7), "--size", str(a.size), "--out", str((a.out / "report.json").resolve())], cwd=ROOT)
            if done.returncode not in (0, 3):
                raise SystemExit("the judgement did not take place")
            report = json.loads((a.out / "report.json").read_text())
        if report and a.file and (a.size >= 1 or not report["accepted"]):
            filed = add(file, report, f"amélioration continue, tirage {a.draw + again * 7}")
        # It zigzags too much: back to its training, where zigzags cost points, then before the judge once more
        if not (report and report.get("again")) or again == a.again:
            break
        print("it zigzags too much: it starts again", flush=True)
        straight = a.out / f"straight{again + 1}.pt"
        subprocess.run([sys.executable, str(ROOT / "ai/train/train.py"), "improve", "--guard", "--from", str(file), "--out", str(straight), "--minutes", str(a.lesson), "--seed", str(a.draw + 1 + again), "--lr", "0.0001", "--std=-2.2", *(["--mix", str(a.out / "mix.json")] if (a.out / "mix.json").exists() else [])], check=True)
        file = straight
    text = summary(report, now["id"], a.minutes, mix, needs, datetime.date.today().isoformat())
    (a.out / "summary.md").write_text(text)
    (a.out / "result.json").write_text(json.dumps(dict(accepted=bool(report and report["accepted"]), filed=filed)))
    print(f"\n{text}")


if __name__ == "__main__":
    main()
