import chess
import numpy as np

from rlchess.data import decode_state, encode_state\nfrom rlchess.encoding import encode_board


def test_position_encoding_round_trip():
    board = chess.Board()
    restored = decode_state(encode_state(board))
    assert restored.shape == (19, 8, 8)
    assert restored.dtype == np.float32
    assert np.array_equal(restored, encode_board(board))
