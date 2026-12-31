import chess
import torch

from rlchess.mcts import MCTS
from rlchess.model import AlphaZeroNet


def test_mcts_returns_a_legal_move_and_normalized_policy():
    board = chess.Board()
    model = AlphaZeroNet(channels=16, residual_blocks=1)
    search = MCTS(model, torch.device("cpu"), simulations=3, c_puct=1.5)
    move, probabilities = search.search(board, temperature=1.0)

    assert move in board.legal_moves
    assert probabilities
    assert abs(sum(probabilities.values()) - 1.0) < 1e-6
