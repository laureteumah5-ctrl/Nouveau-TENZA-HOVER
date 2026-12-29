"""Trains the pilot of TENZA PILOT AI in the training lab.

    python ai/train/train.py imitate --out ai/runs/a.pt --minutes 6
    python ai/train/train.py improve --from ai/runs/a.pt --out ai/runs/b.pt --minutes 20
    python ai/train/train.py exam ai/runs/b.pt

1. imitate: the pilot rides, the reference driver says at each moment what it
   would have done, the pilot learns it (DAgger: it also learns to get out of
   its own mistakes).
   keep: a pilot that rides well already learns to stay at the distance asked for
   behind someone, and to do as before everywhere else.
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

from model import Critic, Pilot, load, save, widen
from tenza_lab import Lab, exam, marks

torch.set_num_threads(4)

# How often each kind of trip comes up: the hard skills more often
MIX = dict(straight=0.6, curves=1, tight=1.6, circuit=1.4, obstacles=2.6, stops=1.1, traffic=1.5, people=1.0, surprise=1.9, weather=1, slopes=0.8, city=1.6)


# … and behind someone, at a distance from 5 to 60 m (a kind of its own, beside the twelve skills)
FOLLOW = 3.0
AROUND = 3.0  # people standing in the lane, to go round
TOGETHER = 3.0  # several pilots on the same road (ai/lab/together.ts)
ICE = 4.0  # every kind of ride on roads with sheets of ice, mostly on the boards that slide


def session(a, lab: Lab):
    """What the players' experiences ask for (ai/learn/session.ts): the mix of trips, and the good rides to imitate as well."""
    chosen = json.loads(a.mix.read_text()) if a.mix else None
    if not a.session:
        return chosen or MIX, None, None
    s = json.loads((a.session / "session.json").read_text())
    d = np.fromfile(a.session / "examples.f32", np.float32).reshape(-1, s["obsSize"] + s["actSize"])
    if len(d) != s["frames"]:
        raise SystemExit("examples.f32 and session.json do not go together")
    print(f"session: {s['examples']['total']} examples ({len(d)} moments), {s['situations']['total']} situations")
    # (the players' rides hold the first numbers of an observation; the others: 20 m asked for, nobody known to be in front)
    x = np.zeros((len(d), lab.obs_size), np.float32)
    x[:, : s["obsSize"]] = d[:, : s["obsSize"]]
    x[:, s["obsSize"]] = 20 / 60
    x[:, s["obsSize"] + 2] = 1
    return chosen or s["mix"], torch.from_numpy(x), torch.from_numpy(d[:, s["obsSize"] :].copy())


def exams(kinds: list[str], part: float = 1.0) -> dict[str, list]:
    """normal: 100 trips of each kind, difficulty 0 to 1. hard: 50 of each, difficulty 1.5 to 2."""
    n, h = int(100 * part), int(50 * part)
    return dict(normal=exam(n, kinds), hard=[(k, 5000 + i, 1.5 + 0.5 * (i % 6) / 5) for k in kinds for i in range(h)])


def midterm(lab: Lab) -> list:
    """Trips used to choose among the pilots of a run (not those of the exams)."""
    # (the last ones: behind someone, 5, 10, 25, 40 and 60 m in turn)
    return [(k, 20000 + i, (i % 21) / 10) for k in lab.kinds for i in range(42)] + [(lab.info["follow"], 20000 + i, (i % 21) / 10) for i in range(80)] \
        + [(lab.info["around"], 20000 + i, (i % 21) / 10) for i in range(60)] \
        + [(lab.info["ice"], 20000 + i, (i % 21) / 10) for i in range(120)] \
        + [(lab.info["together"], 20000 + i, (i % 21) / 10) for i in range(24) for _ in range(lab.info["seats"])]


def driver(pilot: Pilot):
    def f(obs: np.ndarray) -> np.ndarray:
        with torch.no_grad():
            return pilot(torch.from_numpy(obs[:, : pilot.obs])).numpy()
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
    return 100 * m["success"] - 100 * hits / m["trips"] + m["reward"] / 10 + 3 * m["kept"] - 200 * m["guard"] - 10 * m["sway"]  # (one point of reward: half a trip out of 504)


def steady(full: dict, first: dict) -> bool:
    """Nothing forgotten: no fewer trips succeed overall, and at most one more fails of any kind."""
    return full["all"]["success"] >= first["all"]["success"] and all(full[k]["success"] >= m["success"] - 1.01 / m["trips"] for k, m in first.items())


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
    log.stage("reference", 0, None, play(lab, midterm(lab), None))
    log.stage("start", 0, pilot, play(lab, midterm(lab), pilot))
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
            full = play(lab, midterm(lab), pilot)
            m = full["all"]
            log.stage("imitate", seen, pilot, full)
            log(step="imitate", moments=seen, loss=round(loss_sum / 60, 4), success=m["success"], reward=m["reward"], time=m["time"])
            if worth(m) > best:
                best = worth(m)
                save(a.out, pilot, None, dict(step="imitate", moments=seen, midterm=m))
            obs = lab.reset(mix, (0, 2), seed=a.seed + rounds, teacher=True)
            last_check = time.time()
    lab.close()


def held(obs: np.ndarray, own: np.ndarray) -> np.ndarray:
    """What the pilot would have done (`own`), but no nearer than asked to whoever is in front (src/ai/observation.ts: the
    last four numbers are the distance asked for, the one there is, how far off it is, and their speed against ours)."""
    want, near, off, rel = 60 * obs[:, -4], obs[:, -3], obs[:, -2], 10 * obs[:, -1]
    hold = np.where((near > 0) & (off < 1), np.clip(0.5 * (rel + 0.35 * off * want), -1, 1), 1)
    return np.stack([np.minimum(own[:, 0], hold), own[:, 1]], 1).astype(np.float32)


def keep(a) -> None:
    torch.manual_seed(a.seed)
    rng = np.random.default_rng(a.seed)
    lab = Lab(envs=128)
    pilot, critic, info = load(a.start)
    old = driver(load(a.start)[0])
    icy = driver(load(a.icy)[0]) if a.icy else None
    pilot.net, critic.net, pilot.obs = widen(pilot.net, lab.obs_size), widen(critic.net, lab.obs_size), lab.obs_size
    mix, _, _ = session(a, lab)
    mix = {**mix, lab.info["follow"]: FOLLOW if a.round or a.careful or a.icy or a.unstick else 3 * FOLLOW, **({lab.info["around"]: 3 * AROUND} if a.round or a.unstick else {lab.info["around"]: AROUND} if a.careful or a.icy else {}), **({lab.info["together"]: TOGETHER} if a.icy else {}), lab.info["ice"]: a.ice}
    opt = torch.optim.Adam(pilot.parameters(), a.lr)
    log = Log(a.out)
    before = play(lab, midterm(lab), pilot, guard=True)["all"]
    log(step="start", success=before["success"], reward=before["reward"], time=before["time"], speed=before["speed"], over=before["over"], gaps=before["kept"], sway=before["sway"])
    cap, at, n, seen, rounds = 1_000_000, 0, 0, info.get("moments", 0), 0
    X, Y = torch.zeros(cap, lab.obs_size), torch.zeros(cap, 2)
    obs, act, t0 = lab.reset(mix, (0, 2), seed=a.seed, guard=True, teacher="icy" if a.icy else "unstick" if a.unstick else "round" if a.round else "careful" if a.careful else False), driver(pilot), time.time()
    while (left := 1 - (time.time() - t0) / (60 * a.minutes)) > 0:
        # At first the answers wanted are followed, then the pilot rides alone
        mine = rng.random(lab.n) < min(1.0, rounds / 8)
        for _ in range(48):
            y = np.where(np.isnan(lab.reference), old(obs), icy(obs)).astype(np.float32) if a.icy else held(obs, old(obs))
            if a.round or a.unstick:  # past someone standing in the lane: as the reference driver does
                own = np.isnan(lab.reference) | (a.unstick & (obs[:, :1] < 0.01) & (y[:, :1] >= 0.2))  # (it sets off by itself: as before)
                y = np.where(own, y, lab.reference).astype(np.float32)
            if a.careful:  # brakes before the guard would (never less than it did already), creeps up to the line
                r = lab.reference
                y = np.where(np.isnan(r), y, np.where(r < 0, np.minimum(y, r), r)).astype(np.float32)
            i = torch.arange(at, at + lab.n) % cap
            X[i], Y[i] = torch.from_numpy(obs), torch.from_numpy(y)
            at, n, seen = (at + lab.n) % cap, min(cap, n + lab.n), seen + lab.n
            u = np.where(mine[:, None], act(obs), y)
            u = np.where(rng.random((lab.n, 1)) < 0.2, u + rng.normal(0, [0.12, 0.04], u.shape), u)
            obs = lab.step(np.clip(u, -1, 1))[0]
        for g in opt.param_groups:
            g["lr"] = a.lr * max(0.03, left)
        for _ in range(60):
            i = torch.randint(0, n, (4096,))
            p = pilot(X[i])
            loss = F.smooth_l1_loss(p[:, 0], Y[i, 0], beta=0.05) + 6 * F.smooth_l1_loss(p[:, 1], Y[i, 1], beta=0.02)
            opt.zero_grad()
            loss.backward()
            opt.step()
        rounds += 1
    full = play(lab, midterm(lab), pilot, guard=True)
    m = full["all"]
    log(step="keep", around=full[lab.info["around"]]["success"], ice=full[lab.info["ice"]]["success"], together=full[lab.info["together"]]["success"], moments=seen, loss=round(loss.item(), 5), success=m["success"], reward=m["reward"], time=m["time"], speed=m["speed"], over=m["over"], gaps=m["kept"], sway=m["sway"], failures=m["failures"])
    save(a.out, pilot, critic, dict(step="keep", moments=seen, midterm=m))
    lab.close()


def improve(a) -> None:
    torch.manual_seed(a.seed)
    lab = Lab(envs=128)
    pilot, critic, info = load(a.start)
    wider = pilot.obs < lab.obs_size
    pilot.net, critic.net, pilot.obs = widen(pilot.net, lab.obs_size), widen(critic.net, lab.obs_size), lab.obs_size
    mix, _, _ = session(a, lab)
    mix = {**mix, lab.info["follow"]: FOLLOW, lab.info["around"]: AROUND, lab.info["together"]: TOGETHER, lab.info["ice"]: ICE}
    fresh = info.get("step") in ("imitate", "keep") or wider
    log_std = torch.nn.Parameter(torch.tensor([a.std, a.std - 0.7]))
    opt = torch.optim.Adam([dict(params=[*pilot.parameters(), log_std], lr=a.lr), dict(params=critic.parameters(), lr=1e-3)])
    log = Log(a.out)
    T, N = a.steps, lab.n
    # (what it is weakest at is looked at twice: 60 more hard trips of each of these kinds)
    looked_at = midterm(lab) + [(k, 25000 + i, 1.5 + (0.5 * (i % 6)) / 5) for k in a.watch for i in range(60)]
    gamma, lam = 0.99, 0.95
    m = play(lab, looked_at, pilot, guard=a.guard)["all"]
    first = play(lab, looked_at, load(a.steady)[0], guard=a.guard) if a.steady else {}
    log(step="start", success=m["success"], reward=m["reward"], time=m["time"], speed=m["speed"], over=m["over"], gaps=m["kept"], sway=m["sway"])
    best = worth(m)
    save(a.out, pilot, critic, dict(info, midterm=m))
    obs = torch.from_numpy(lab.reset(mix, tuple(a.levels), seed=a.seed, guard=a.guard))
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
            full = play(lab, looked_at, pilot, guard=a.guard)
            m = full["all"]
            log.stage("improve", seen, pilot, full)
            keep = worth(m) > best and (not a.steady or steady(full, first))
            log(step="improve", moments=seen, success=m["success"], reward=m["reward"], time=m["time"], speed=m["speed"], over=m["over"], gaps=m["kept"], sway=m["sway"], around=full[lab.info["around"]]["success"], ice=full[lab.info["ice"]]["success"], together=full[lab.info["together"]]["success"], guard=m["guard"], kl=round(kl, 4), std=[round(x, 3) for x in log_std.exp().tolist()], failures=m["failures"], kept=keep)
            if keep:
                best = worth(m)
                save(a.out, pilot, critic, dict(step="improve", moments=seen, midterm=m))
            obs = torch.from_numpy(lab.reset(mix, tuple(a.levels), seed=a.seed * 77 + rounds, guard=a.guard))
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
    q.add_argument("--levels", type=float, nargs=2, default=(0, 2), help="how hard the trips are, from … to …")
    q.add_argument("--watch", nargs="*", default=[], help="kinds of trips with more weight when choosing the best pilot of the run")
    q.add_argument("--steady", type=Path, metavar="PILOT", help="never choose a pilot that fails more trips than this one (the game's), whatever the kind")
    q.add_argument("--steps", type=int, default=128)
    q.add_argument("--check", type=float, default=60)
    q.add_argument("--guard", action="store_true", help="learn with the game's guard (src/ai/guard.ts)")
    q.set_defaults(run=improve)
    k = sub.add_parser("keep")
    k.add_argument("--from", dest="start", type=Path, required=True)
    k.add_argument("--lr", type=float, default=1e-3)
    k.add_argument("--careful", action="store_true", help="learn to brake before the guard has to, and to halt near the line of a light or a STOP sign")
    k.add_argument("--unstick", action="store_true", help="learn to get going again where it stands still for nothing (ai/lab/unstick.ts), and to change nothing else")
    k.add_argument("--round", action="store_true", help="learn from the reference driver to go round people standing in the lane")
    k.add_argument("--ice", type=float, default=ICE, help="how often icy trips come up")
    k.add_argument("--icy", type=Path, help="a pilot to learn from on ice, and from itself everywhere else")
    k.set_defaults(run=keep)
    for s in (p, k, q):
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
