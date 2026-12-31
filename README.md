# RLChess

RLChess is a local-first chess app with three match modes and an AlphaZero-inspired reinforcement-learning pipeline.

## Play modes

- **RLChess vs You** — play against the PyTorch policy/value network.
- **Stockfish vs You** — play against an external Stockfish UCI engine.
- **RLChess vs Stockfish** — watch RLChess play White against Stockfish as Black.

No model upload or manual model selection is required. On first launch, RLChess creates a fresh network automatically. If a checkpoint exists at the configured path, it is loaded automatically. A fresh network is untrained and will be weak until it has collected data and been trained.

## Interface

The local app and GitHub Pages interface share the centered chessboard layout, three match modes, a fixed settings panel opened by the cog, five themes, board orientation, move hints, animation controls, and training controls.

The hosted interface at [RLChess Online](https://thunderzyro.github.io/RLChess/play/) connects to the Python service running on the same computer. It does not download a model or run training on GitHub Pages. Start the local service first, then open the hosted interface. The browser may ask permission to access your local service.

## Quick start

Python 3.10 or newer is recommended.

```powershell
git clone https://github.com/ThunderZyro/RLChess.git
cd RLChess
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe app.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000), or open [the hosted browser interface](https://thunderzyro.github.io/RLChess/play/) while the local server remains running.

## Stockfish

Stockfish is optional and is not bundled. Install a Stockfish executable separately. Open the cog menu, choose **Stockfish**, enable it, enter the executable path, save settings, and test the connection. Then select either **Stockfish vs You** or **RLChess vs Stockfish**.

The backend launches Stockfish through python-chess's UCI interface. python-chess is a chess rules and engine-protocol library, not an engine.

## Train RLChess

Open the cog menu and select **Learning**.

1. Import PGN games or generate self-play games.
2. Press **Train network**.
3. RLChess saves the updated checkpoint at the configured model path.
4. Play against RLChess; the latest saved checkpoint is loaded automatically when the app starts or when the model path/network architecture is changed.

Training uses policy targets from moves and value targets from game outcomes. Training requires enough replay samples; generate self-play or import PGNs first. Training runs locally on the selected CPU/GPU device.

## Settings

- **Appearance:** five themes, board orientation, coordinates, legal move hints, move animation and spectator pace.
- **Engine:** compute device, network width/depth, MCTS simulations, PUCT exploration and self-play temperature.
- **Learning:** optimizer, batch size, train steps, self-play game count, game length and replay limits.
- **Stockfish:** enable/disable, executable path, search time and Elo limit.
- **Storage:** model checkpoint and replay-data paths.

The settings panel is a fixed-size floating panel. It has no resize, minimize, maximize or close-window controls. Click the cog or outside the panel to toggle it.

## Project structure

- `app.py` — FastAPI application and game endpoints
- `rlchess/encoding.py` — chess position and action encoding
- `rlchess/model.py` — PyTorch policy/value network
- `rlchess/mcts.py` — PUCT search
- `rlchess/data.py` — replay buffer and PGN import
- `rlchess/selfplay.py` — self-play data generation
- `rlchess/trainer.py` — policy/value training
- `rlchess/stockfish.py` — optional UCI engine integration
- `static/` — local web interface
- `docs/play/` — hosted web interface that connects to the local service

## Current limitations

This is an experimental foundation, not a tournament-strength engine. It uses a single local game session. Training quality depends on the data, compute, and tuning; a fresh network is not a strong chess player.

## Tests

```powershell
.venv\Scripts\python.exe -m pytest -q
```

## License

MIT. See LICENSE.
