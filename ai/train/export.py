"""The current pilot of the brain, as the ONNX file the game runs.

    python ai/train/export.py            # writes ai/brain/pilot-vN.{onnx,card.json,check.json}, then puts them in the game

The file is written operation by operation (nothing traced), then run by ONNX
Runtime against PyTorch on observations of real trips in the lab and on random
ones: any difference above LIMIT and nothing is written.
"""
from __future__ import annotations

import base64
import hashlib
import json
import subprocess

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import TensorProto, helper, numpy_helper

from model import Pilot, load
from tenza_lab import ROOT, Lab

BRAIN = ROOT / "ai/brain"
OPSET = 17
LIMIT = 1e-5


def graph(p: Pilot) -> onnx.ModelProto:
    linear = [m for m in p.net if isinstance(m, torch.nn.Linear)]
    nodes, weights, x = [], [], "observation"
    for i, m in enumerate(linear):
        for kind, v in (("w", m.weight), ("b", m.bias)):
            weights.append(numpy_helper.from_array(v.detach().numpy().astype(np.float32), f"{kind}{i}"))
        nodes.append(helper.make_node("Gemm", [x, f"w{i}", f"b{i}"], [f"l{i}"], f"layer{i}", transB=1))
        x = "action" if i == len(linear) - 1 else f"a{i}"
        # (as in model.py: a ramp after the first layer, tanh after the others)
        nodes.append(helper.make_node("Tanh" if i else "Relu", [f"l{i}"], [x], f"shape{i}"))
    g = helper.make_graph(
        nodes, "tenza-pilot",
        [helper.make_tensor_value_info("observation", TensorProto.FLOAT, ["pilots", p.obs])],
        [helper.make_tensor_value_info("action", TensorProto.FLOAT, ["pilots", 2])], weights)
    m = helper.make_model(g, producer_name="TENZA AI BRAIN", opset_imports=[helper.make_opsetid("", OPSET)], ir_version=8)
    onnx.checker.check_model(m, full_check=True)
    return m


def seen(pilot: Pilot, steps: int = 400) -> np.ndarray:
    """What the pilot really sees, on trips of every kind."""
    lab, rows = Lab(workers=2, envs=48), []
    obs = lab.reset({**{k: 1.0 for k in lab.kinds}, lab.info["follow"]: 2.0}, seed=1223)
    for t in range(steps):
        if t % 10 == 0:
            rows.append(obs[:, : pilot.obs].copy())
        with torch.no_grad():
            obs = lab.step(pilot(torch.from_numpy(obs[:, : pilot.obs])).numpy())[0]
    lab.close()
    return np.concatenate(rows)


def export(v: dict) -> None:
    """`v`: a version of the book. Nothing is written unless the ONNX file answers like the pilot."""
    pilot = load(BRAIN / v["file"])[0].eval()
    data = graph(pilot).SerializeToString()
    session = ort.InferenceSession(data, providers=["CPUExecutionProvider"])

    real = seen(pilot)
    rng = np.random.default_rng(1)
    worst = {}
    for name, x in (("trips", real), ("random", rng.uniform(-1.5, 1.5, (20000, pilot.obs)).astype(np.float32))):
        with torch.no_grad():
            want = pilot(torch.from_numpy(x)).numpy()
        worst[name] = float(np.abs(session.run(None, {"observation": x})[0] - want).max())
        # (one at a time or all together: the same answers)
        one = np.concatenate([session.run(None, {"observation": x[i:i + 1]})[0] for i in range(0, 200)])
        worst[name] = max(worst[name], float(np.abs(one - want[:200]).max()))
        print(f"{name}: {len(x)} observations, largest difference with PyTorch {worst[name]:.2e}")
    if max(worst.values()) > LIMIT:
        raise SystemExit("the ONNX file does not answer like the pilot: nothing written")

    name = f"pilot-v{v['id']}"
    (BRAIN / f"{name}.onnx").write_bytes(data)
    (BRAIN / f"{name}.card.json").write_text(json.dumps(dict(
        version=v["id"], obsVersion=v["observation"]["version"], obsSize=pilot.obs, parameters=pilot.size, opset=OPSET,
        bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), checked=dict(trips=len(real), random=20000, worst=max(worst.values()))), indent=1) + "\n")
    # a few of them with PyTorch's answers, for npm test (float32, base64)
    x = real[rng.choice(len(real), 64, replace=False)]
    with torch.no_grad():
        y = pilot(torch.from_numpy(x)).numpy()
    pack = lambda a: base64.b64encode(a.astype("<f4").tobytes()).decode()
    (BRAIN / f"{name}.check.json").write_text(json.dumps(dict(n=len(x), observations=pack(x), actions=pack(y))) + "\n")
    print(f"pilot version {v['id']}: {len(data)} bytes, ai/brain/{name}.onnx")


def place() -> None:
    """The book's current pilot, in the game (src/ai/pilot)."""
    subprocess.run(["npx", "tsx", "ai/learn/book.ts", "place"], cwd=ROOT, check=True)


if __name__ == "__main__":
    b = json.loads((BRAIN / "versions.json").read_text())
    export(next(v for v in b["versions"] if v["id"] == b["current"]))
    place()
