import chess
import numpy as np

from rlchess.data import decode_state, encode_state


def test_position_encoding_round_trip():
    board = chess.Board()
    restored = decode_state(encode_state(board))
    assert restored.shape == (19, 8, 8)
    assert restored.dtype == np.float32
    assert np.array_equal(restored, __import__("rlchess.encoding", fromlist=["encode_board"]).encode_board(board))
