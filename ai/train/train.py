"""Trains the pilot of TENZA PILOT AI in the training lab.

    python ai/train/train.py imitate --out ai/runs/a.pt --minutes 6
    python ai/train/train.py improve --from ai/runs/a.pt --out ai/runs/b.pt --minutes 20
    python ai/train/train.py exam ai/runs/b.pt

1. imitate: the pilot rides, the reference driver says at each moment what it
   would have done, the pilot learns it (DAgger: it also learns to get out of
   its own mistakes).
2. improve: trial and error, paid by ai/lab/reward.ts (PPO). The best pilot at the
   mid-term exam is kept, not the last one.
Every number printed or saved is measured; the trips of the exams are never
trained on.
"""
from __future__ import annotations

import argparse
import json
import shutil
import time
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional as F

from model import Critic, Pilot, load, save
from tenza_lab import Lab, exam, marks

torch.set_num_threads(4)

# How often each kind of trip comes up: the hard skills more often
MIX = dict(straight=0.6, curves=1, tight=1.6, circuit=1.4, obstacles=2.6, stops=1.1, traffic=1.5, people=1.0, surprise=1.9, weather=1, slopes=0.8, city=1.6)


def session(a, lab: Lab):
    """What the players' experiences ask for (ai/learn/session.ts): the mix of trips, and the good rides to imitate as well."""
    chosen = json.loads(a.mix.read_text()) if a.mix else None
    if not a.session:
        return chosen or MIX, None, None
    s = json.loads((a.session / "session.json").read_text())
    if s["obsSize"] != lab.obs_size or s["obsVersion"] != lab.info["obsVersion"]:
        raise SystemExit("this session was made for another observation")
    d = np.fromfile(a.session / "examples.f32", np.float32).reshape(-1, s["obsSize"] + s["actSize"])
    if len(d) != s["frames"]:
        raise SystemExit("examples.f32 and session.json do not go together")
    print(f"session: {s['examples']['total']} examples ({len(d)} moments), {s['situations']['total']} situations")
    return chosen or s["mix"], torch.from_numpy(d[:, : lab.obs_size].copy()), torch.from_numpy(d[:, lab.obs_size :].copy())


def exams(kinds: list[str], part: float = 1.0) -> dict[str, list]:
    """normal: 100 trips of each kind, difficulty 0 to 1. hard: 50 of each, difficulty 1.5 to 2."""
    n, h = int(100 * part), int(50 * part)
    return dict(normal=exam(n, kinds), hard=[(k, 5000 + i, 1.5 + 0.5 * (i % 6) / 5) for k in kinds for i in range(h)])


def midterm(kinds: list[str]) -> list:
    """Trips used to choose among the pilots of a run (not those of the exams)."""
    return [(k, 20000 + i, (i % 21) / 10) for k in kinds for i in range(42)]


def driver(pilot: Pilot):
    def f(obs: np.ndarray) -> np.ndarray:
        with torch.no_grad():
            return pilot(torch.from_numpy(obs)).numpy()
    return f


def play(lab: Lab, trips: list, pilot: Pilot | None, frames: int = 1, guard: bool = False) -> dict:
    """Marks of a pilot on these trips (None: the reference driver)."""
    if pilot is None:
        return marks(lab.play(trips, lambda o: lab.reference, teacher=True, frames=frames, guard=guard))
    return marks(lab.play(trips, driver(pilot), frames=frames, guard=guard))


def show(name: str, r: dict) -> None:
    print(f"\n{name}")
    for k, m in r.items():
        print(f"  {k:10s} {100 * m['success']:5.1f} %  {m['time']:6.1f} s  reward {m['reward']:7.2f}  guard {100 * m['guard']:4.1f} %  {m['failures'] or ''}", flush=True)


def worth(m: dict) -> float:
    """What makes a pilot better than another during a run: trips that succeed, and above all nobody hit."""
    hits = sum(m["failures"].get(k, 0) for k in ("hitPerson", "hitVehicle"))
    return 100 * m["success"] - 100 * hits / m["trips"] + m["reward"] / 10  # (one point of reward: half a trip out of 504)


class Log:
    def __init__(self, out: Path):
        self.path = out.with_suffix(".log.jsonl")
        self.path.unlink(missing_ok=True)
        shutil.rmtree(out.with_suffix(".stages"), ignore_errors=True)
        self.t0 = time.time()

    def __call__(self, **k) -> None:
        k["seconds"] = round(time.time() - self.t0, 1)
        with self.path.open("a") as f:
            f.write(json.dumps(k) + "\n")
        print(" ".join(f"{a}={b}" for a, b in k.items()), flush=True)

    def stage(self, step: str, moments: int, pilot: Pilot | None, m: dict) -> None:
        """Keeps the pilot as it is now, with its marks (to watch it learn: ai/train/watch.py)."""
        d = self.path.with_suffix("").with_suffix(".stages")
        d.mkdir(exist_ok=True)
        n = len(list(d.glob("*.json")))
        (d / f"{n:03d}.json").write_text(json.dumps(dict(step=step, moments=moments, seconds=round(time.time() - self.t0, 1), marks=m, pilot=pilot is not None)))
        if pilot:
            save(d / f"{n:03d}.pt", pilot, None, dict(step=step, moments=moments))


def imitate(a) -> None:
    torch.manual_seed(a.seed)
    rng = np.random.default_rng(a.seed)
    lab = Lab(envs=128)
    pilot = Pilot(lab.obs_size, a.hidden)
    mix, ex, ey = session(a, lab)
    few = 0 if ex is None else min(256, len(ex))  # (a sixteenth at most of what is imitated: the reference stays the teacher)
    print(f"pilot of {pilot.size:,} parameters, {lab.n} at a time")
    opt = torch.optim.Adam(pilot.parameters(), 1e-3)
    log = Log(a.out)
    log.stage("reference", 0, None, play(lab, midterm(lab.kinds), None))
    log.stage("start", 0, pilot, play(lab, midterm(lab.kinds), pilot))
    # The last 1.5 million moments: what was seen, what the reference would have done
    cap = 1_500_000
    X, Y, at, n = torch.zeros(cap, lab.obs_size), torch.zeros(cap, 2), 0, 0
    obs = lab.reset(mix, (0, 2), seed=a.seed, teacher=True)
    act = driver(pilot)
    best, rounds, seen, last_check = -1e9, 0, 0, time.time()
    t0 = time.time()
    while (left := 1 - (time.time() - t0) / (60 * a.minutes)) > 0:
        # Who rides: the reference at first, then the pilot itself
        mine = min(1.0, rounds / 12)
        rides = rng.random(lab.n) < mine
        for _ in range(48):
            y = lab.reference.copy()
            i = torch.arange(at, at + lab.n) % cap
            X[i], Y[i] = torch.from_numpy(obs), torch.from_numpy(np.clip(y, -1, 1))
            at, n, seen = (at + lab.n) % cap, min(cap, n + lab.n), seen + lab.n
            u = np.where(rides[:, None], act(obs), y)
            u = np.where(rng.random((lab.n, 1)) < 0.3, u + rng.normal(0, [0.15, 0.06], u.shape), u)  # small slips, to learn to recover
            obs, _, _, _ = lab.step(np.clip(u, -1, 1))
        for g in opt.param_groups:
            g["lr"] = 1e-3 * max(0.03, left)
        loss_sum = 0.0
        for _ in range(60):
            i = torch.randint(0, n, (4096,))
            x, y = X[i], Y[i]
            if few:
                j = torch.randint(0, len(ex), (few,))
                x, y = torch.cat([x, ex[j]]), torch.cat([y, ey[j]])
            p = pilot(x)
            # (steering: small angles matter)
            loss = F.smooth_l1_loss(p[:, 0], y[:, 0], beta=0.1) + 4 * F.smooth_l1_loss(p[:, 1], y[:, 1], beta=0.05)
            opt.zero_grad()
            loss.backward()
            opt.step()
            loss_sum += loss.item()
        rounds += 1
        if time.time() - last_check > 45:
            full = play(lab, midterm(lab.kinds), pilot)
            m = full["all"]
            log.stage("imitate", seen, pilot, full)
            log(step="imitate", moments=seen, loss=round(loss_sum / 60, 4), success=m["success"], reward=m["reward"], time=m["time"])
            if worth(m) > best:
                best = worth(m)
                save(a.out, pilot, None, dict(step="imitate", moments=seen, midterm=m))
            obs = lab.reset(mix, (0, 2), seed=a.seed + rounds, teacher=True)
            last_check = time.time()
    lab.close()


def improve(a) -> None:
    torch.manual_seed(a.seed)
    lab = Lab(envs=128)
    pilot, critic, info = load(a.start)
    mix, _, _ = session(a, lab)
    fresh = info.get("step") == "imitate"
    log_std = torch.nn.Parameter(torch.tensor([a.std, a.std - 0.7]))
    opt = torch.optim.Adam([dict(params=[*pilot.parameters(), log_std], lr=a.lr), dict(params=critic.parameters(), lr=1e-3)])
    log = Log(a.out)
    T, N = a.steps, lab.n
    gamma, lam = 0.99, 0.95
    m = play(lab, midterm(lab.kinds), pilot, guard=a.guard)["all"]
    log(step="start", success=m["success"], reward=m["reward"], time=m["time"], speed=m["speed"], over=m["over"])
    best = worth(m)
    save(a.out, pilot, critic, dict(info, midterm=m))
    obs = torch.from_numpy(lab.reset(mix, (0, 2), seed=a.seed, guard=a.guard))
    seen, rounds, last_check, t0 = info.get("moments", 0), 0, time.time(), time.time()
    while (left := 1 - (time.time() - t0) / (60 * a.minutes)) > 0:
        O, A = torch.zeros(T, N, lab.obs_size), torch.zeros(T, N, 2)
        L, R, E, V = (torch.zeros(T, N) for _ in range(4))
        with torch.no_grad():
            std = log_std.exp()
            for t in range(T):
                mu = pilot(obs)
                u = mu + std * torch.randn_like(mu)
                O[t], A[t] = obs, u
                L[t] = (-0.5 * ((u - mu) / std) ** 2 - log_std).sum(-1)
                V[t] = critic(obs)
                o, r, e, _ = lab.step(u.clamp(-1, 1).numpy())
                obs, R[t], E[t] = torch.from_numpy(o), torch.from_numpy(r), torch.from_numpy(e)
            nxt, adv, G = critic(obs), torch.zeros(N), torch.zeros(T, N)
            for t in reversed(range(T)):
                go = 1 - E[t]
                adv = R[t] + gamma * nxt * go - V[t] + gamma * lam * go * adv
                G[t], nxt = adv, V[t]
        seen += T * N
        o, u, l, g = O.reshape(-1, lab.obs_size), A.reshape(-1, 2), L.reshape(-1), G.reshape(-1)
        ret = g + V.reshape(-1)
        g = (g - g.mean()) / (g.std() + 1e-6)
        warm = fresh and rounds < 8  # the critic first learns what the imitated pilot is worth
        opt.param_groups[0]["lr"] = 0.0 if warm else a.lr * max(0.05, left)
        kl = 0.0
        for epoch in range(4):
            for i in torch.randperm(len(o)).split(8192):
                mu = pilot(o[i])
                logp = (-0.5 * ((u[i] - mu) / log_std.exp()) ** 2 - log_std).sum(-1)
                ratio = (logp - l[i]).exp()
                pg = -torch.min(ratio * g[i], ratio.clamp(1 - a.clip, 1 + a.clip) * g[i]).mean()
                v = F.smooth_l1_loss(critic(o[i]), ret[i])
                loss = pg + v
                opt.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_([*pilot.parameters(), log_std], 0.5)
                opt.step()
                kl = float((l[i] - logp).mean().detach())
            if kl > 0.02 and not warm:
                break
        with torch.no_grad():
            log_std.clamp_(-4, -1)
        rounds += 1
        if time.time() - last_check > a.check:
            full = play(lab, midterm(lab.kinds), pilot, guard=a.guard)
            m = full["all"]
            log.stage("improve", seen, pilot, full)
            keep = worth(m) > best
            log(step="improve", moments=seen, success=m["success"], reward=m["reward"], time=m["time"], speed=m["speed"], over=m["over"], kl=round(kl, 4), std=[round(x, 3) for x in log_std.exp().tolist()], failures=m["failures"], kept=keep)
            if keep:
                best = worth(m)
                save(a.out, pilot, critic, dict(step="improve", moments=seen, midterm=m))
            obs = torch.from_numpy(lab.reset(mix, (0, 2), seed=a.seed * 77 + rounds, guard=a.guard))
            last_check = time.time()
    lab.close()


def take_exam(a) -> None:
    lab = Lab(envs=64)
    out: dict = {}
    who = [("reference", None)] + [(Path(p).stem, load(p)[0]) for p in a.pilots]
    for name, pilot in who:
        out[name] = {}
        for ex, trips in exams(lab.kinds, a.part).items():
            out[name][ex] = play(lab, trips, pilot, a.frames, a.guard)
            show(f"{name}, {ex} exam ({len(trips)} trips)", out[name][ex])
    if a.report:
        Path(a.report).write_text(json.dumps(out, indent=1))
    lab.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(required=True)
    p = sub.add_parser("imitate")
    p.add_argument("--hidden", type=int, default=160)
    p.set_defaults(run=imitate)
    q = sub.add_parser("improve")
    q.add_argument("--from", dest="start", type=Path, required=True)
    q.add_argument("--lr", type=float, default=2e-4)
    q.add_argument("--std", type=float, default=-1.8)
    q.add_argument("--clip", type=float, default=0.2)
    q.add_argument("--steps", type=int, default=128)
    q.add_argument("--check", type=float, default=60)
    q.add_argument("--guard", action="store_true", help="learn with the game's guard (src/ai/guard.ts)")
    q.set_defaults(run=improve)
    for s in (p, q):
        s.add_argument("--out", type=Path, required=True)
        s.add_argument("--minutes", type=float, default=5)
        s.add_argument("--seed", type=int, default=1)
        s.add_argument("--session", type=Path, help="what the players' experiences ask for (ai/learn/session.ts)")
        s.add_argument("--mix", type=Path, help="how often each kind of trip comes up (JSON; ai/train/nightly.py)")
    e = sub.add_parser("exam")
    e.add_argument("pilots", nargs="*")
    e.add_argument("--part", type=float, default=1.0)
    e.add_argument("--frames", type=int, default=1)
    e.add_argument("--guard", action="store_true", help="with the game's guard")
    e.add_argument("--report")
    e.set_defaults(run=take_exam)
    a = ap.parse_args()
    if getattr(a, "out", None):
        a.out.parent.mkdir(parents=True, exist_ok=True)
    a.run(a)
