# RLChess

RLChess is a free, offline-first chess web app with a local human-vs-AI game and an AlphaZero-inspired reinforcement-learning pipeline.

## Features

- Local web interface; no account, API key, cloud service, or paid dependency.
- Legal chess rules, move validation, PGN export, and game replay data.
- PyTorch policy/value network with residual blocks and PUCT Monte Carlo Tree Search.
- Import existing PGN games, generate self-play games, and train from game outcomes.
- Optional local Stockfish integration for opponent play, position evaluation, and AI-vs-engine spectator matches.
- Spectator mode for watching RLChess play itself locally or in the browser.
- Animated move transitions and a fixed 8×8 board layout in both interfaces.
- Settings UI for model size, device, MCTS, training, self-play, and Stockfish.
- Automatic device selection: NVIDIA CUDA, Apple MPS, then CPU.

## GitHub Pages and cloud play

The project homepage and browser chess client are published from `docs/` by `.github/workflows/pages.yml`. In **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. The cloud client runs the RL policy/value model and MCTS in the browser using ONNX Runtime Web; it does not need a Python server. Training, PGN import, self-play, and checkpoint creation still run locally.

### Cloud play and model upload

1. Train RLChess locally until `models/rlchess.pt` exists.
2. Install the optional ONNX exporter dependencies: `pip install -r requirements-export.txt`.
3. Convert the checkpoint: `python scripts/export_onnx.py`. This creates `models/rlchess.onnx`.
4. Upload **`models/rlchess.onnx`** to the repository using the [GitHub model upload page](https://github.com/ThunderZyro/RLChess/upload/main/models). Keep the filename exactly `rlchess.onnx`.
5. Visit the [RLChess cloud chessboard](https://thunderzyro.github.io/RLChess/play/) after GitHub Pages deploys. Press **Load model from GitHub**. You can also load an ONNX file directly from your device.

The online client downloads a public ONNX model and evaluates it in the user's browser. The `.pt` PyTorch checkpoint is not browser-compatible and should not be uploaded as the cloud model. ONNX files are intended for inference; continue training with the local `.pt` checkpoint. The GitHub repository is public, so uploaded ONNX model files are public too. Keep model files below GitHub's 100 MB single-file limit; the browser upload route may have a lower limit.

## Quick start

Python 3.10 or newer is recommended.

1. Create and activate a virtual environment.
2. Install the packages:

   `pip install -r requirements.txt`

3. Start the app:

   `python app.py`

4. Open `http://127.0.0.1:8000`.

Everything runs on your computer. The first start creates the data and model directories. A newly initialized network is not yet strong; import PGN games and run self-play/training to improve it.

## Train the bot

1. Open Settings and optionally set a Stockfish executable path.
2. Import PGN games from the Data panel, or generate self-play games.
3. Press Train. Training uses policy targets from moves and value targets from game results.
4. Play games against the latest saved network.

The default network is intentionally modest for CPU-friendly experimentation. Increase residual blocks and channels for larger models, bearing in mind that memory and training time increase.

## Stockfish and spectator mode

Stockfish is optional and is not bundled. Install a Stockfish executable separately and set its executable path in the local Settings panel. Enable Stockfish and use **RLChess vs Stockfish** under Spectator mode to watch the RL model play against Stockfish. The backend launches Stockfish through `python-chess`'s `chess.engine` UCI interface. `python-chess` itself is a rules/protocol library, not an engine.

Choose **RLChess vs RLChess** to watch the model play both sides. The browser cloud page also supports RL self-play spectator mode after loading an ONNX model. Browser Stockfish is not bundled into the static Pages client; the Stockfish spectator option is available in the local Python app.

## Project structure

- `app.py` — FastAPI application and local game endpoints
- `rlchess/encoding.py` — chess position and action encoding
- `rlchess/model.py` — PyTorch policy/value network
- `rlchess/mcts.py` — PUCT search
- `rlchess/data.py` — replay buffer and PGN import
- `rlchess/selfplay.py` — self-play data generation
- `rlchess/trainer.py` — policy/value training
- `rlchess/stockfish.py` — optional UCI engine integration
- `static/` — local browser interface

## Current limitations

This is the first functional foundation, not a finished tournament-strength engine. It has a single local game session, a compact action encoding, and a basic replay buffer. Training quality depends on the quality and quantity of game data, compute, and tuning. Do not expect AlphaZero-level play from a small model or a few self-play games.

## Tests

`pip install -r requirements.txt` then run `pytest`.

## License

MIT. See LICENSE.
