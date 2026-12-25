"""TENZA AI TRAINING LAB, seen from Python.

The pilots ride in the game's own physics (TypeScript, in Node workers, one per
processor core); this module sends them their actions and brings back what they
see. See ai/lab/worker.ts for the messages.

    python ai/train/tenza_lab.py            # builds the lab, measures it, marks the reference driver
"""
from __future__ import annotations

import json
import os
import struct
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WORKER = ROOT / "ai/.build/worker.mjs"


def build() -> None:
    subprocess.run(["node", str(ROOT / "ai/lab/build.mjs")], check=True, cwd=ROOT)


class Lab:
    """`workers` processes of `envs` pilots each, stepped together."""

    def __init__(self, workers: int | None = None, envs: int = 64):
        # (always: two trainings once ran with the rewards of the day before, their bundle being there already)
        build()
        self.workers = workers or os.cpu_count() or 1
        self.envs = envs
        self.n = self.workers * envs
        self.teacher = False
        self.procs = [
            subprocess.Popen(["node", str(WORKER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=ROOT)
            for _ in range(self.workers)
        ]
        infos = [json.loads(self._read(p, struct.unpack("<I", self._read(p, 4))[0])) for p in self.procs]
        self.info = infos[0]
        self.obs_size: int = self.info["obsSize"]
        self.kinds: list[str] = self.info["kinds"]
        self.reference = np.zeros((self.n, 2), np.float32)

    # --- messages -------------------------------------------------------------
    @staticmethod
    def _read(p: subprocess.Popen, n: int) -> bytes:
        b = p.stdout.read(n)
        if len(b) != n:
            raise RuntimeError(f"the lab stopped (exit code {p.poll()})")
        return b

    @staticmethod
    def _send(p: subprocess.Popen, kind: int, body: bytes) -> None:
        p.stdin.write(struct.pack("<II", kind, len(body)) + body)
        p.stdin.flush()

    def _answers(self):
        e, o = self.envs, self.obs_size
        obs = np.empty((self.n, o), np.float32)
        rew = np.empty(self.n, np.float32)
        end = np.empty(self.n, np.float32)
        trips: list[dict] = []
        size = 4 * e * (o + 2 + (2 if self.teacher else 0))
        for i, p in enumerate(self.procs):
            a = np.frombuffer(self._read(p, size), np.float32)
            s = slice(i * e, (i + 1) * e)
            obs[s] = a[: e * o].reshape(e, o)
            rew[s] = a[e * o : e * (o + 1)]
            end[s] = a[e * (o + 1) : e * (o + 2)]
            if self.teacher:
                self.reference[s] = a[e * (o + 2) :].reshape(e, 2)
            trips += json.loads(self._read(p, struct.unpack("<I", self._read(p, 4))[0]))
        return obs, rew, end, trips

    # --- what one does with it --------------------------------------------------
    def reset(self, kinds: dict[str, float] | None = None, hard=(0.0, 1.0), seed: int = 1, teacher: bool | str = False, frames: int = 1, guard: bool = False):
        """New trips drawn at random, for ever. `teacher`: the reference driver's answers in `self.reference` ("round": only behind someone standing in the lane, "careful": only where the guard is about to brake or it halts short of a line, NaN elsewhere).
        `guard`: with the game's guard between the pilot and the board (src/ai/guard.ts)."""
        self.teacher = teacher
        kinds = kinds or {k: 1.0 for k in self.kinds}
        for i, p in enumerate(self.procs):
            cfg = dict(n=self.envs, seed=seed * 1000 + i, kinds=kinds, hard=list(hard), teacher=teacher, frames=frames, guard=guard)
            self._send(p, 1, json.dumps(cfg).encode())
        return self._answers()[0]

    def step(self, actions: np.ndarray):
        """actions (n, 2) → observations, rewards, ends (1: that trip is over), the trips just finished."""
        a = np.ascontiguousarray(actions, np.float32).reshape(self.n, 2)
        for i, p in enumerate(self.procs):
            self._send(p, 2, a[i * self.envs : (i + 1) * self.envs].tobytes())
        return self._answers()

    def play(self, trips: list[tuple[str, int, float]], pilot, teacher: bool = False, frames: int = 1, guard: bool = False) -> list[dict]:
        """Plays exactly these trips (kind, seed, difficulty) with pilot(obs) → actions; their results."""
        self.teacher = teacher
        # (the pilots of a shared road ride in the same process, and set off together: first)
        shared, alone = [t for t in trips if t[0] == self.info["together"]], [t for t in trips if t[0] != self.info["together"]]
        for i, p in enumerate(self.procs):
            cfg = dict(n=self.envs, trips=[t for t in shared if t[1] % self.workers == i] + alone[i :: self.workers], teacher=teacher, frames=frames, guard=guard)
            self._send(p, 3, json.dumps(cfg).encode())
        obs, _, _, done = self._answers()
        while len(done) < len(trips):
            obs, _, _, d = self.step(pilot(obs))
            done += d
        return done

    def close(self) -> None:
        for p in self.procs:
            p.stdin.close()
            p.wait(timeout=10)


def exam(per_kind: int, kinds: list[str]) -> list[tuple[str, int, float]]:
    """The exam: always the same trips, never used for training (seeds under a million)."""
    return [(k, i, (i % 10) / 9) for k in kinds for i in range(per_kind)]


def marks(trips: list[dict]) -> dict[str, dict]:
    """Per kind of scenario, and for all: share of successes, of each way of failing, mean speed."""
    out: dict[str, dict] = {}
    for k in ["all", *dict.fromkeys(t["kind"] for t in trips)]:
        l = [t for t in trips if k in ("all", t["kind"])]
        bad: dict[str, int] = {}
        for t in l:
            if not t["ok"]:
                why = t["outcome"] if t["outcome"] != "arrived" else "ranRed"
                bad[why] = bad.get(why, 0) + 1
        out[k] = dict(trips=len(l), success=round(sum(t["ok"] for t in l) / len(l), 4), reward=round(float(np.mean([t["reward"] for t in l])), 2),
                      time=round(float(np.mean([t["time"] for t in l])), 1), guard=round(float(np.mean([t["guard"] for t in l])), 4),
                      over=round(float(np.mean([t["over"] for t in l])), 4), speed=round(float(np.mean([t["meanSpeed"] for t in l])), 2), kept=round(sum(t["kept"] for t in l) / max(0.1, sum(t["behind"] for t in l)), 4), sway=round(float(np.mean([t["sway"] for t in l])), 4), failures=bad)
    return out


if __name__ == "__main__":
    import time

    build()
    lab = Lab(envs=64)
    print(f"{lab.n} pilots, observation of {lab.obs_size} numbers, kinds: {', '.join(lab.kinds)}")
    rng = np.random.default_rng(0)
    lab.reset(teacher=False)
    t0, steps = time.time(), 0
    while time.time() - t0 < 8:
        lab.step(rng.uniform(-1, 1, (lab.n, 2)))
        steps += lab.n
    print(f"random actions: {steps / (time.time() - t0):,.0f} decisions a second")
    plan = exam(60, lab.kinds)
    for name, drive in [("reference driver", lambda o: lab.reference), ("random actions", lambda o: rng.uniform(-1, 1, (lab.n, 2)))]:
        t0 = time.time()
        res = marks(lab.play(plan, drive, teacher=name == "reference driver"))
        print(f"\n{name} ({time.time() - t0:.0f} s)")
        for k, m in res.items():
            print(f"  {k:10s} {100 * m['success']:5.1f} %  {m['time']:6.1f} s  reward {m['reward']:7.2f}  {m['failures'] or ''}")
    lab.close()
