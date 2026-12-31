from __future__ import annotations

from pathlib import Path

import chess
import chess.engine


def open_stockfish(path: str, time_limit: float = 0.2, elo: int | None = None):
    if not path.strip():
        raise ValueError("Set the Stockfish executable path in Settings first.")
    executable = Path(path).expanduser()
    if not executable.exists():
        raise FileNotFoundError(f"Stockfish executable not found: {executable}")
    engine = chess.engine.SimpleEngine.popen_uci(str(executable))
    if elo is not None:
        options = engine.options
        if "UCI_LimitStrength" in options:
            engine.configure({"UCI_LimitStrength": True})
        if "UCI_Elo" in options:
            engine.configure({"UCI_Elo": int(elo)})
    return engine


def choose_stockfish_move(board: chess.Board, path: str, time_limit: float, elo: int) -> chess.Move:
    engine = open_stockfish(path, time_limit, elo)
    try:
        result = engine.play(board, chess.engine.Limit(time=max(0.01, time_limit)))
        if result.move is None:
            raise RuntimeError("Stockfish did not return a move.")
        return result.move
    finally:
        engine.quit()


def evaluate_position(board: chess.Board, path: str, time_limit: float = 0.2) -> dict:
    engine = open_stockfish(path, time_limit)
    try:
        info = engine.analyse(board, chess.engine.Limit(time=max(0.01, time_limit)))
        score = info["score"].pov(board.turn).score(mate_score=100000)
        return {"score_cp_from_side_to_move": score, "depth": info.get("depth")}
    finally:
        engine.quit()


def check_stockfish(path: str) -> dict:
    engine = open_stockfish(path)
    try:
        return {"ok": True, "engine": engine.id.get("name", "Stockfish")}
    finally:
        engine.quit()
