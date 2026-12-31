from __future__ import annotations

import math
from dataclasses import dataclass, field

import chess
import numpy as np
import torch

from .encoding import encode_board, encode_move


@dataclass
class Node:
    board: chess.Board
    prior: float = 1.0
    visits: int = 0
    value_sum: float = 0.0
    expanded: bool = False
    children: dict[chess.Move, "Node"] = field(default_factory=dict)

    @property
    def value(self) -> float:
        return self.value_sum / self.visits if self.visits else 0.0


class MCTS:
    def __init__(self, model, device: torch.device, simulations: int = 96, c_puct: float = 1.5):
        self.model = model
        self.device = device
        self.simulations = max(1, simulations)
        self.c_puct = c_puct

    def _terminal_value(self, board: chess.Board) -> float:
        outcome = board.outcome(claim_draw=True)
        if outcome is None or outcome.winner is None:
            return 0.0
        return 1.0 if outcome.winner == board.turn else -1.0

    @torch.no_grad()
    def _evaluate(self, board: chess.Board) -> tuple[np.ndarray, float]:
        state = torch.from_numpy(encode_board(board)).unsqueeze(0).to(self.device)
        self.model.eval()
        logits, value = self.model(state)
        return logits[0].float().cpu().numpy(), float(value[0].item())

    def _expand(self, node: Node, logits: np.ndarray) -> None:
        legal = list(node.board.legal_moves)
        if not legal:
            node.expanded = True
            return
        indices = np.asarray([encode_move(move) for move in legal], dtype=np.int64)
        selected = logits[indices]
        selected = selected - np.max(selected)
        weights = np.exp(np.clip(selected, -50, 50))
        total = float(weights.sum())
        priors = weights / total if total > 0 else np.full(len(legal), 1 / len(legal))
        for move, prior in zip(legal, priors):
            child_board = node.board.copy(stack=False)
            child_board.push(move)
            node.children[move] = Node(child_board, float(prior))
        node.expanded = True

    def _select(self, parent: Node) -> Node:
        scale = math.sqrt(max(1, parent.visits))
        best_child = None
        best_score = -float("inf")
        for child in parent.children.values():
            q_from_parent = -child.value
            u = self.c_puct * child.prior * scale / (1 + child.visits)
            score = q_from_parent + u
            if score > best_score:
                best_score, best_child = score, child
        return best_child

    def search(self, board: chess.Board, temperature: float = 1.0) -> tuple[chess.Move | None, dict[chess.Move, float]]:
        root = Node(board.copy(stack=False))
        if root.board.is_game_over(claim_draw=True):
            return None, {}
        root_logits, _ = self._evaluate(root.board)
        self._expand(root, root_logits)

        for _ in range(self.simulations):
            node = root
            path = [node]
            while node.expanded and node.children:
                node = self._select(node)
                path.append(node)
                if node.board.is_game_over(claim_draw=True):
                    break

            if node.board.is_game_over(claim_draw=True):
                value = self._terminal_value(node.board)
            else:
                logits, value = self._evaluate(node.board)
                if not node.expanded:
                    self._expand(node, logits)

            for visited in reversed(path):
                visited.visits += 1
                visited.value_sum += value
                value = -value

        moves = list(root.children)
        if not moves:
            return None, {}
        counts = np.asarray([root.children[m].visits for m in moves], dtype=np.float64)
        if counts.sum() == 0:
            probs = np.full(len(moves), 1 / len(moves))
        elif temperature <= 1e-6:
            probs = np.zeros(len(moves), dtype=np.float64)
            probs[int(np.argmax(counts))] = 1.0
        else:
            scaled = np.power(counts, 1.0 / temperature)
            probs = scaled / scaled.sum() if scaled.sum() else np.full(len(moves), 1 / len(moves))
        distribution = {move: float(p) for move, p in zip(moves, probs)}
        chosen = moves[int(np.argmax(probs))] if temperature <= 1e-6 else moves[int(np.random.choice(len(moves), p=probs))]
        return chosen, distribution
