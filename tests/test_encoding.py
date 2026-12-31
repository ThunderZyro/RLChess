import chess

from rlchess.encoding import ACTION_SIZE, INPUT_CHANNELS, encode_board, encode_move


def test_initial_board_encoding_shape():
    encoded = encode_board(chess.Board())
    assert encoded.shape == (INPUT_CHANNELS, 8, 8)
    assert encoded.dtype.name == "float32"
    assert encoded[:12].sum() == 32


def test_action_indices_are_unique_for_legal_moves():
    board = chess.Board()
    indices = [encode_move(move) for move in board.legal_moves]
    assert len(indices) == len(set(indices))
    assert all(0 <= index < ACTION_SIZE for index in indices)


def test_promotion_moves_have_distinct_action_indices():
    board = chess.Board("8/P7/8/8/8/8/8/k6K w - - 0 1")
    moves = [move for move in board.legal_moves if move.from_square == chess.A7]
    indices = [encode_move(move) for move in moves]
    assert len(indices) == len(set(indices))
    assert len(indices) == 4
