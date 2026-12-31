from __future__ import annotations

import chess
import numpy as np

INPUT_CHANNELS = 19
ACTION_SIZE = 64 * 64 * 5
PROMOTION_TO_CODE = {
    None: 0,
    chess.QUEEN: 1,
    chess.ROOK: 2,
    chess.BISHOP: 3,
    chess.KNIGHT: 4,
}


def encode_board(board: chess.Board) -> np.ndarray:
    """Encode a position as 19 x 8 x 8 float32 planes."""
    x = np.zeros((INPUT_CHANNELS, 8, 8), dtype=np.float32)
    for square, piece in board.piece_map().items():
        plane = (0 if piece.color == chess.WHITE else 6) + piece.piece_type - 1
        rank, file = divmod(square, 8)
        x[plane, rank, file] = 1.0

    x[12, :, :] = float(board.turn)
    x[13, :, :] = float(board.has_kingside_castling_rights(chess.WHITE))
    x[14, :, :] = float(board.has_queenside_castling_rights(chess.WHITE))
    x[15, :, :] = float(board.has_kingside_castling_rights(chess.BLACK))
    x[16, :, :] = float(board.has_queenside_castling_rights(chess.BLACK))
    if board.ep_square is not None:
        rank, file = divmod(board.ep_square, 8)
        x[17, rank, file] = 1.0
    x[18, :, :] = min(board.halfmove_clock, 100) / 100.0
    return x


def encode_move(move: chess.Move) -> int:
    promo = PROMOTION_TO_CODE.get(move.promotion)
    if promo is None:
        raise ValueError(f"Unsupported promotion piece: {move.promotion}")
    return (move.from_square * 64 + move.to_square) * 5 + promo


def legal_action_indices(board: chess.Board) -> list[int]:
    return [encode_move(move) for move in board.legal_moves]
