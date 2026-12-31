# RLChess

RLChess is a free, offline-first chess web app with a local human-vs-AI game and an AlphaZero-inspired reinforcement-learning pipeline.

## Features

- Local web interface; no account, API key, cloud service, or paid dependency.
- Legal chess rules, move validation, PGN export, and game replay data.
- PyTorch policy/value network with residual blocks and PUCT Monte Carlo Tree Search.
- Import existing PGN games, generate self-play games, and train from game outcomes.
- Optional local Stockfish integration for opponent play, position evaluation, and benchmarking.
- Settings UI for model size, device, MCTS, training, self-play, and Stockfish.
- Automatic device selection: NVIDIA CUDA, Apple MPS, then CPU.

## GitHub Pages homepage

The static project homepage is published from `docs/` by `.github/workflows/pages.yml`. To activate it, open **Settings → Pages** in this repository and set **Build and deployment → Source** to **GitHub Actions**. GitHub Pages hosts the project homepage only; the Python/PyTorch game server and training loop must run on your own machine.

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

## Stockfish

Stockfish is optional and is not bundled. Install it separately from its official distribution and set its executable path in Settings. RLChess can use it as the local opponent and for position evaluation. The RL network and MCTS remain the default bot when Stockfish opponent mode is disabled.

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
