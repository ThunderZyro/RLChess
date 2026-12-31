from __future__ import annotations

import threading
import uuid
from dataclasses import asdict
from pathlib import Path

import chess
import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from rlchess.config import ROOT, SETTINGS, save_settings, update_settings
from rlchess.data import ReplayBuffer, encode_state, import_pgn
from rlchess.encoding import encode_move
from rlchess.mcts import MCTS
from rlchess.model import AlphaZeroNet
from rlchess.stockfish import check_stockfish, choose_stockfish_move, evaluate_position
from rlchess.trainer import resolve_device

app = FastAPI(title="RLChess", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://thunderzyro.github.io"],
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["Content-Type"],
)
app.mount("/static", StaticFiles(directory=str(ROOT / "static")), name="static")


@app.middleware("http")
async def allow_browser_local_network(request, call_next):
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response

MODEL_LOCK = threading.RLock()
TASK_LOCK = threading.Lock()
TASK = {"kind": None, "status": "idle", "progress": 0, "message": "Ready"}
STOP_EVENT = threading.Event()
TASK_THREAD: threading.Thread | None = None


def _absolute(path: str) -> str:
    candidate = Path(path).expanduser()
    return str(candidate if candidate.is_absolute() else ROOT / candidate)


def _device():
    return resolve_device(SETTINGS.device)


def _new_model() -> AlphaZeroNet:
    model = AlphaZeroNet(SETTINGS.network_channels, SETTINGS.residual_blocks)
    checkpoint = Path(_absolute(SETTINGS.model_path))
    if checkpoint.exists():
        try:
            try:
                saved = torch.load(checkpoint, map_location="cpu", weights_only=True)
            except TypeError:
                saved = torch.load(checkpoint, map_location="cpu")
            state = saved.get("model", saved)
            model.load_state_dict(state)
        except Exception as exc:
            print(f"Could not load checkpoint ({exc}); using fresh model.")
    return model.to(_device())


MODEL = _new_model()


class MoveRequest(BaseModel):
    move: str
    engine: str = "rlchess"


class EvaluateRequest(BaseModel):
    fen: str


class AiMoveRequest(BaseModel):
    engine: str = "rlchess"


def _game_payload(last_move: str | None = None) -> dict:
    if GAME.board.is_game_over(claim_draw=True):
        outcome = GAME.board.outcome(claim_draw=True)
        result = "1/2-1/2" if outcome.winner is None else ("1-0" if outcome.winner else "0-1")
    else:
        result = None
    return {
        "fen": GAME.board.fen(),
        "turn": "white" if GAME.board.turn == chess.WHITE else "black",
        "legal_moves": [m.uci() for m in GAME.board.legal_moves],
        "last_move": last_move,
        "game_over": GAME.board.is_game_over(claim_draw=True),
        "result": result,
        "check": GAME.board.is_check(),
        "pgn": GAME.pgn_text(),
    }


class GameSession:
    def __init__(self):
        self.id = str(uuid.uuid4())
        self.board = chess.Board()
        self.samples = []
        self.last_move = None

    def pgn_text(self) -> str:
        import chess.pgn
        game = chess.pgn.Game.from_board(self.board)
        game.headers["Event"] = "RLChess Local Game"
        game.headers["White"] = "Human"
        game.headers["Black"] = "RLChess"
        return str(game)

    def add_position(self, distribution: dict[chess.Move, float], move: chess.Move | None = None):
        if distribution:
            policy = [[encode_move(m), float(prob)] for m, prob in distribution.items()]
        elif move is not None:
            policy = [[encode_move(move), 1.0]]
        else:
            return
        self.samples.append({"state": encode_state(self.board), "policy": policy,
                             "turn": 1 if self.board.turn == chess.WHITE else -1})

    def save_if_finished(self):
        if not self.board.is_game_over(claim_draw=True) or not self.samples:
            return
        outcome = self.board.outcome(claim_draw=True)
        winner = None if outcome is None else outcome.winner
        records = []
        for sample in self.samples:
            value = 0.0 if winner is None else (1.0 if winner == chess.WHITE else -1.0) * sample["turn"]
            records.append({"state": sample["state"], "policy": sample["policy"], "value": value})
        ReplayBuffer(_absolute(SETTINGS.replay_path)).append_records(records)
        self.samples = []


GAME = GameSession()


def _run_background(kind: str, target):
    global TASK_THREAD
    with TASK_LOCK:
        if TASK.get("status") == "running":
            raise HTTPException(status_code=409, detail="A background task is already running.")
        STOP_EVENT.clear()
        TASK.update({"kind": kind, "status": "running", "progress": 0, "message": "Starting..."})

        def wrapped():
            try:
                result = target()
                TASK.update({"status": "stopped" if STOP_EVENT.is_set() else "completed",
                             "progress": TASK.get("progress", 0), "message": str(result)})
            except Exception as exc:
                TASK.update({"status": "error", "message": str(exc)})
            finally:
                with TASK_LOCK:
                    pass

        TASK_THREAD = threading.Thread(target=wrapped, daemon=True)
        TASK_THREAD.start()


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


@app.get("/api/health")
def health():
    checkpoint = Path(_absolute(SETTINGS.model_path))
    return {"ok": True, "device": str(_device()), "checkpoint_exists": checkpoint.exists(),
            "model_loaded": True, "task": TASK}


@app.get("/api/settings")
def get_settings():
    return asdict(SETTINGS)


@app.put("/api/settings")
def put_settings(changes: dict):
    global SETTINGS, MODEL
    try:
        updated = update_settings(SETTINGS, changes)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    try:
        selected_device = resolve_device(updated.device)
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    architecture_changed = (updated.network_channels != SETTINGS.network_channels or
                            updated.residual_blocks != SETTINGS.residual_blocks)
    checkpoint_changed = updated.model_path != SETTINGS.model_path
    device_changed = updated.device != SETTINGS.device
    SETTINGS = updated
    save_settings(SETTINGS)
    if architecture_changed or checkpoint_changed:
        with MODEL_LOCK:
            MODEL = _new_model()
    elif device_changed:
        with MODEL_LOCK:
            MODEL.to(selected_device)
    return {"settings": asdict(SETTINGS), "architecture_reloaded": architecture_changed,
            "checkpoint_reloaded": checkpoint_changed}


@app.post("/api/game/new")
def new_game():
    global GAME
    GAME = GameSession()
    return _game_payload()


@app.get("/api/game")
def get_game():
    return _game_payload(GAME.last_move)


@app.post("/api/game/move")
def make_move(request: MoveRequest):
    if request.engine not in {"rlchess", "stockfish"}:
        raise HTTPException(status_code=422, detail="engine must be rlchess or stockfish")
    if request.engine == "stockfish" and not SETTINGS.stockfish_enabled:
        raise HTTPException(status_code=400, detail="Enable Stockfish in Settings first.")
    try:
        move = chess.Move.from_uci(request.move)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid UCI move.") from exc
    if GAME.board.turn != chess.WHITE:
        raise HTTPException(status_code=409, detail="It is the bot's turn.")
    if move not in GAME.board.legal_moves:
        raise HTTPException(status_code=400, detail="That move is not legal.")
    GAME.add_position({}, move)
    GAME.board.push(move)
    GAME.last_move = move.uci()
    if GAME.board.is_game_over(claim_draw=True):
        GAME.save_if_finished()
        return _game_payload(GAME.last_move)

    try:
        if request.engine == "stockfish":
            bot_move = choose_stockfish_move(GAME.board, SETTINGS.stockfish_path,
                                             SETTINGS.stockfish_time_limit, SETTINGS.stockfish_elo)
            distribution = {bot_move: 1.0}
        else:
            with MODEL_LOCK:
                search = MCTS(MODEL, _device(), SETTINGS.mcts_simulations, SETTINGS.c_puct)
                bot_move, distribution = search.search(GAME.board, temperature=0.0)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Bot move failed: {exc}") from exc
    if bot_move is not None:
        GAME.add_position(distribution, bot_move)
        GAME.board.push(bot_move)
        GAME.last_move = bot_move.uci()
    GAME.save_if_finished()
    return _game_payload(GAME.last_move)


@app.post("/api/game/ai-move")
def make_ai_move(request: AiMoveRequest):
    if GAME.board.is_game_over(claim_draw=True):
        GAME.save_if_finished()
        return _game_payload(GAME.last_move)
    if request.engine not in {"rlchess", "stockfish"}:
        raise HTTPException(status_code=422, detail="engine must be rlchess or stockfish")

    try:
        if request.engine == "stockfish":
            if not SETTINGS.stockfish_enabled:
                raise HTTPException(
                    status_code=400,
                    detail="Enable Stockfish and set its executable path in Settings first."
                )
            bot_move = choose_stockfish_move(
                GAME.board,
                SETTINGS.stockfish_path,
                SETTINGS.stockfish_time_limit,
                SETTINGS.stockfish_elo,
            )
            distribution = {bot_move: 1.0}
        else:
            with MODEL_LOCK:
                search = MCTS(MODEL, _device(), SETTINGS.mcts_simulations, SETTINGS.c_puct)
                bot_move, distribution = search.search(GAME.board, temperature=0.0)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"{request.engine} move failed: {exc}") from exc

    if bot_move is None or bot_move not in GAME.board.legal_moves:
        raise HTTPException(status_code=409, detail="The selected engine did not return a legal move.")

    GAME.add_position(distribution, bot_move)
    GAME.board.push(bot_move)
    GAME.last_move = bot_move.uci()
    GAME.save_if_finished()
    return _game_payload(GAME.last_move)


@app.post("/api/data/import-pgn")
async def pgn_upload(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith((".pgn", ".txt")):
        raise HTTPException(status_code=400, detail="Upload a .pgn or .txt file.")
    target = ROOT / "data" / "uploads" / f"{uuid.uuid4().hex}.pgn"
    target.parent.mkdir(parents=True, exist_ok=True)
    content = await file.read()
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PGN upload limit is 25 MB.")
    target.write_bytes(content)
    try:
        result = import_pgn(str(target), ReplayBuffer(_absolute(SETTINGS.replay_path)))
    finally:
        target.unlink(missing_ok=True)
    return result


@app.get("/api/training/status")
def training_status():
    return TASK


@app.post("/api/training/stop")
def stop_training():
    if TASK.get("status") != "running":
        return {"status": TASK.get("status"), "message": "No task is running."}
    STOP_EVENT.set()
    return {"status": "stopping"}


@app.post("/api/selfplay/start")
def start_selfplay():
    from rlchess.selfplay import play_selfplay_games

    def run():
        def progress(data):
            TASK.update(data)
        with MODEL_LOCK:
            return play_selfplay_games(MODEL, SETTINGS, STOP_EVENT, progress)
    _run_background("self-play", run)
    return {"status": "started", "kind": "self-play"}


@app.post("/api/training/start")
def start_training():
    from rlchess.trainer import train_model

    def run():
        def progress(data):
            TASK.update(data)
        with MODEL_LOCK:
            return train_model(MODEL, SETTINGS, STOP_EVENT, progress)
    _run_background("training", run)
    return {"status": "started", "kind": "training"}


@app.post("/api/stockfish/check")
def stockfish_check():
    try:
        return check_stockfish(SETTINGS.stockfish_path)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/stockfish/evaluate")
def stockfish_evaluate(request: EvaluateRequest):
    if not SETTINGS.stockfish_enabled:
        raise HTTPException(status_code=400, detail="Enable Stockfish in Settings first.")
    try:
        board = chess.Board(request.fen)
        return evaluate_position(board, SETTINGS.stockfish_path, SETTINGS.stockfish_time_limit)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)
