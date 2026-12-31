from __future__ import annotations

import json
from dataclasses import asdict, dataclass, fields
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config.json"


@dataclass
class Settings:
    device: str = "auto"
    network_channels: int = 64
    residual_blocks: int = 4
    mcts_simulations: int = 96
    c_puct: float = 1.5
    temperature: float = 1.0
    temperature_moves: int = 20
    learning_rate: float = 0.001
    weight_decay: float = 0.0001
    batch_size: int = 32
    train_steps: int = 100
    self_play_games: int = 4
    max_game_plies: int = 240
    replay_max_samples: int = 50000
    stockfish_enabled: bool = False
    stockfish_path: str = ""
    stockfish_time_limit: float = 0.2
    stockfish_elo: int = 1400
    stockfish_opponent: bool = False
    model_path: str = "models/rlchess.pt"
    replay_path: str = "data/replay.jsonl"


def load_settings() -> Settings:
    settings = Settings()
    if CONFIG_PATH.exists():
        try:
            data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            valid = {f.name for f in fields(Settings)}
            settings = Settings(**{k: v for k, v in data.items() if k in valid})
        except (OSError, ValueError, TypeError):
            pass
    return settings


def save_settings(settings: Settings) -> None:
    CONFIG_PATH.write_text(json.dumps(asdict(settings), indent=2), encoding="utf-8")


def update_settings(current: Settings, changes: dict[str, Any]) -> Settings:
    valid = {f.name for f in fields(Settings)}
    unknown = set(changes) - valid
    if unknown:
        raise ValueError("Unknown settings: " + ", ".join(sorted(unknown)))
    values = asdict(current)
    values.update(changes)
    candidate = Settings(**values)

    integer_ranges = {
        "network_channels": (16, 256), "residual_blocks": (1, 20),
        "mcts_simulations": (1, 5000), "temperature_moves": (0, 200),
        "batch_size": (1, 1024), "train_steps": (1, 100000),
        "self_play_games": (1, 1000), "max_game_plies": (20, 1000),
        "replay_max_samples": (100, 2000000), "stockfish_elo": (800, 3200),
    }
    for name, (low, high) in integer_ranges.items():
        value = getattr(candidate, name)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"{name} must be an integer from {low} to {high}")
    float_ranges = {
        "c_puct": (0.01, 20.0), "temperature": (0.0, 5.0),
        "learning_rate": (1e-7, 0.1), "weight_decay": (0.0, 1.0),
        "stockfish_time_limit": (0.01, 30.0),
    }
    for name, (low, high) in float_ranges.items():
        value = getattr(candidate, name)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
            raise ValueError(f"{name} must be from {low} to {high}")
        setattr(candidate, name, float(value))
    if candidate.device not in {"auto", "cpu", "cuda", "mps"}:
        raise ValueError("device must be auto, cpu, cuda, or mps")
    if not isinstance(candidate.stockfish_enabled, bool) or not isinstance(candidate.stockfish_opponent, bool):
        raise ValueError("Stockfish toggles must be boolean")
    if not isinstance(candidate.stockfish_path, str) or not isinstance(candidate.model_path, str) or not isinstance(candidate.replay_path, str):
        raise ValueError("File paths must be strings")
    if not candidate.model_path.strip() or not candidate.replay_path.strip():
        raise ValueError("Model and replay paths cannot be empty")
    return candidate


SETTINGS = load_settings()
