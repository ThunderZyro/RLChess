from __future__ import annotations

import binascii
import os
import random
import zlib
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from .config import ROOT
from .data import ReplayBuffer, decode_state


def _project_path(path: str) -> Path:
    candidate = Path(path).expanduser()
    return candidate if candidate.is_absolute() else ROOT / candidate


def resolve_device(requested: str) -> torch.device:
    if requested == "cpu":
        return torch.device("cpu")
    if requested == "cuda":
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA was selected but PyTorch cannot see an NVIDIA CUDA device.")
        return torch.device("cuda")
    if requested == "mps":
        if not (hasattr(torch.backends, "mps") and torch.backends.mps.is_available()):
            raise RuntimeError("MPS was selected but is not available on this Mac/PyTorch installation.")
        return torch.device("mps")
    if torch.cuda.is_available():
        return torch.device("cuda")
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def save_checkpoint(model, path: str, settings: dict) -> None:
    destination = _project_path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    torch.save({"model": model.state_dict(), "settings": settings}, temporary)
    os.replace(temporary, destination)


def train_model(model, settings, stop_event, progress_callback):
    device = resolve_device(settings.device)
    model.to(device)
    replay = ReplayBuffer(str(_project_path(settings.replay_path)))
    records = replay.load(settings.replay_max_samples)
    if len(records) < 2:
        raise RuntimeError("Not enough training data. Import PGN games or generate self-play first.")

    usable = []
    for record in records:
        try:
            state = decode_state(record["state"])
            policy = record["policy"]
            value = float(record["value"])
            if not policy:
                continue
            usable.append((state, policy, value))
        except (KeyError, ValueError, TypeError, zlib.error, binascii.Error, OSError):
            continue
    if len(usable) < 2:
        raise RuntimeError("The replay file contains no usable samples.")

    optimizer = torch.optim.AdamW(
        model.parameters(), lr=settings.learning_rate, weight_decay=settings.weight_decay
    )
    model.train()
    losses = []
    for step in range(settings.train_steps):
        if stop_event.is_set():
            break
        batch = random.sample(usable, min(settings.batch_size, len(usable)))
        states = torch.from_numpy(np.stack([item[0] for item in batch])).to(device)
        targets = torch.zeros((len(batch), 64 * 64 * 5), dtype=torch.float32, device=device)
        values = torch.tensor([item[2] for item in batch], dtype=torch.float32, device=device)
        for row, item in enumerate(batch):
            for action, probability in item[1]:
                action = int(action)
                if 0 <= action < targets.shape[1]:
                    targets[row, action] += float(probability)
            total = targets[row].sum()
            if total > 0:
                targets[row] /= total

        logits, predicted_values = model(states)
        policy_loss = -(targets * F.log_softmax(logits, dim=1)).sum(dim=1).mean()
        value_loss = F.mse_loss(predicted_values, values)
        loss = policy_loss + value_loss
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
        optimizer.step()
        losses.append(float(loss.item()))
        progress_callback({"progress": int((step + 1) / settings.train_steps * 100),
                           "message": f"Training step {step + 1}/{settings.train_steps}; loss {loss.item():.4f}"})
    save_checkpoint(model, settings.model_path, {
        "network_channels": settings.network_channels,
        "residual_blocks": settings.residual_blocks,
        "steps_completed": len(losses),
    })
    return {"steps_completed": len(losses), "final_loss": losses[-1] if losses else None,
            "samples": len(usable), "checkpoint": str(_project_path(settings.model_path))}
