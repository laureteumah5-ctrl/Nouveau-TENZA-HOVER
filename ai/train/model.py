"""The pilot: a small network, the same one for the player's autopilot and the NPCs.

observation (106 numbers, src/ai/observation.ts; 102 for versions 1 and 2) → [drive, steer], each -1 … 1
"""
from __future__ import annotations

import math

import torch
from torch import nn


def mlp(sizes: list[int], last_gain: float) -> nn.Sequential:
    layers: list[nn.Module] = []
    for i, (a, b) in enumerate(zip(sizes, sizes[1:])):
        lin = nn.Linear(a, b)
        end = i == len(sizes) - 2
        nn.init.orthogonal_(lin.weight, last_gain if end else math.sqrt(2))
        nn.init.zeros_(lin.bias)
        layers.append(lin)
        if not end:
            layers.append(nn.Tanh() if i else nn.ReLU())
    return nn.Sequential(*layers)


class Pilot(nn.Module):
    def __init__(self, obs: int, hidden: int = 160):
        super().__init__()
        self.obs, self.hidden = obs, hidden
        self.net = mlp([obs, hidden, hidden, 2], 0.01)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.tanh(self.net(x))

    @property
    def size(self) -> int:
        return sum(p.numel() for p in self.parameters())


class Critic(nn.Module):
    """How well a trip is going: only used while training."""

    def __init__(self, obs: int, hidden: int = 256):
        super().__init__()
        self.net = mlp([obs, hidden, hidden, 1], 1.0)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x).squeeze(-1)


def save(path, pilot: Pilot, critic: Critic | None, info: dict) -> None:
    torch.save(dict(obs=pilot.obs, hidden=pilot.hidden, pilot=pilot.state_dict(), critic=critic.state_dict() if critic else None, info=info), path)


def widen(net: nn.Sequential, size: int) -> nn.Sequential:
    """The same network, reading more numbers: it answers exactly as before until it learns what the new ones are for."""
    old = net[0]
    if old.in_features < size:
        new = nn.Linear(size, old.out_features)
        with torch.no_grad():
            new.weight.zero_()
            new.weight[:, : old.in_features] = old.weight
            new.bias.copy_(old.bias)
        net[0] = new
    return net


def load(path) -> tuple[Pilot, Critic, dict]:
    d = torch.load(path, map_location="cpu", weights_only=True)
    pilot = Pilot(d["obs"], d["hidden"])
    pilot.load_state_dict(d["pilot"])
    critic = Critic(d["obs"])
    if d["critic"]:
        critic.load_state_dict(d["critic"])
    return pilot, critic, d["info"]
