from __future__ import annotations

from pathlib import Path

import chess

from .config import ROOT
from .data import ReplayBuffer, encode_state
from .encoding import encode_move
from .mcts import MCTS
from .trainer import resolve_device


def play_selfplay_games(model, settings, stop_event, progress_callback) -> dict:
    device = resolve_device(settings.device)
    model.to(device)
    replay_path = Path(settings.replay_path).expanduser()
    if not replay_path.is_absolute():
        replay_path = ROOT / replay_path
    replay = ReplayBuffer(str(replay_path))
    total_positions = 0
    completed = 0
    for game_number in range(settings.self_play_games):
        if stop_event.is_set():
            break
        board = chess.Board()
        trajectory = []
        for ply in range(settings.max_game_plies):
            if board.is_game_over(claim_draw=True) or stop_event.is_set():
                break
            temperature = settings.temperature if ply < settings.temperature_moves else 0.0
            search = MCTS(model, device, settings.mcts_simulations, settings.c_puct)
            move, distribution = search.search(board, temperature=temperature)
            if move is None:
                break
            target_policy = [[encode_move(m), p] for m, p in distribution.items()]
            trajectory.append({"state": encode_state(board), "policy": target_policy,
                               "turn": 1 if board.turn == chess.WHITE else -1})
            board.push(move)
        outcome = board.outcome(claim_draw=True)
        winner = None if outcome is None else outcome.winner
        if winner is None:
            values = [0.0] * len(trajectory)
        else:
            white_value = 1.0 if winner == chess.WHITE else -1.0
            values = [white_value * sample["turn"] for sample in trajectory]
        records = [
            {"state": sample["state"], "policy": sample["policy"], "value": value}
            for sample, value in zip(trajectory, values)
        ]
        replay.append_records(records)
        total_positions += len(records)
        completed += 1
        progress_callback({"progress": int(completed / settings.self_play_games * 100),
                           "message": f"Self-play game {completed}/{settings.self_play_games}; {total_positions} positions"})
    return {"games_completed": completed, "positions_added": total_positions}
