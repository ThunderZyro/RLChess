from __future__ import annotations

import base64
import json
import zlib
from collections import deque
from pathlib import Path

import chess
import chess.pgn
import numpy as np

from .encoding import encode_board, encode_move


def encode_state(board: chess.Board) -> str:
    raw = encode_board(board).astype(np.float16).tobytes()
    return base64.b64encode(zlib.compress(raw, level=3)).decode("ascii")


def decode_state(value: str) -> np.ndarray:
    raw = zlib.decompress(base64.b64decode(value))
    return np.frombuffer(raw, dtype=np.float16).astype(np.float32).reshape(19, 8, 8)


class ReplayBuffer:
    def __init__(self, path: str):
        self.path = Path(path)

    def append_records(self, records: list[dict]) -> int:
        if not records:
            return 0
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as stream:
            for record in records:
                stream.write(json.dumps(record, separators=(",", ":")) + "\n")
        return len(records)

    def load(self, limit: int = 50000) -> list[dict]:
        if not self.path.exists():
            return []
        records = deque(maxlen=max(1, limit))
        with self.path.open("r", encoding="utf-8") as stream:
            for line in stream:
                try:
                    records.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
        return list(records)


def import_pgn(path: str, replay: ReplayBuffer) -> dict:
    games = 0
    positions = 0
    with Path(path).open("r", encoding="utf-8", errors="replace") as stream:
        while game := chess.pgn.read_game(stream):
            result = game.headers.get("Result", "*")
            if result not in {"1-0", "0-1", "1/2-1/2"}:
                continue
            board = game.board()
            records = []
            for move in game.mainline_moves():
                if move not in board.legal_moves:
                    break
                if result == "1-0":
                    value = 1.0 if board.turn == chess.WHITE else -1.0
                elif result == "0-1":
                    value = 1.0 if board.turn == chess.BLACK else -1.0
                else:
                    value = 0.0
                records.append({
                    "state": encode_state(board),
                    "policy": [[encode_move(move), 1.0]],
                    "value": value,
                })
                board.push(move)
            if records:
                replay.append_records(records)
                games += 1
                positions += len(records)
    return {"games": games, "positions": positions}
