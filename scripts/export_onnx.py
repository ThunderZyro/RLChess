from __future__ import annotations

import argparse
import inspect
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import torch

from rlchess.model import AlphaZeroNet


def load_checkpoint(path: Path, channels_override: int | None, blocks_override: int | None):
    try:
        checkpoint = torch.load(path, map_location="cpu", weights_only=True)
    except TypeError:
        checkpoint = torch.load(path, map_location="cpu")

    if not isinstance(checkpoint, dict):
        raise ValueError("Checkpoint must be a dictionary saved by RLChess training.")

    state_dict = checkpoint.get("model", checkpoint)
    metadata = checkpoint.get("settings", {})
    if not isinstance(state_dict, dict):
        raise ValueError("Checkpoint does not contain a model state dictionary.")

    channels = channels_override or metadata.get("network_channels", 64)
    blocks = blocks_override or metadata.get("residual_blocks", 4)
    model = AlphaZeroNet(channels=int(channels), residual_blocks=int(blocks))
    model.load_state_dict(state_dict)
    model.eval()
    return model, int(channels), int(blocks)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export an RLChess PyTorch checkpoint to browser-compatible ONNX."
    )
    parser.add_argument("--checkpoint", default="models/rlchess.pt")
    parser.add_argument("--output", default="models/rlchess.onnx")
    parser.add_argument("--channels", type=int, default=None,
                        help="Override network channels if checkpoint metadata is missing.")
    parser.add_argument("--blocks", type=int, default=None,
                        help="Override residual blocks if checkpoint metadata is missing.")
    args = parser.parse_args()

    checkpoint_path = Path(args.checkpoint)
    output_path = Path(args.output)
    if not checkpoint_path.is_file():
        raise FileNotFoundError(f"Checkpoint not found: {checkpoint_path}")

    model, channels, blocks = load_checkpoint(checkpoint_path, args.channels, args.blocks)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    example = torch.zeros(1, 19, 8, 8, dtype=torch.float32)

    export_options = {
        "input_names": ["board"],
        "output_names": ["policy_logits", "value"],
        "dynamic_axes": {
            "board": {0: "batch"},
            "policy_logits": {0: "batch"},
            "value": {0: "batch"},
        },
        "opset_version": 17,
        "do_constant_folding": True,
    }
    # Prefer the broadly compatible TorchScript exporter when this option exists.
    # It only needs the 'onnx' package and avoids requiring the newer onnxscript stack.
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        export_options["dynamo"] = False

    torch.onnx.export(model, example, str(output_path), **export_options)

    print(f"Exported: {output_path}")
    print(f"Architecture: {channels} channels, {blocks} residual blocks")
    print("Input: board [batch, 19, 8, 8]")
    print("Outputs: policy_logits [batch, 20480], value [batch]")
    print("Upload this ONNX file to the repository's models/ folder for cloud play.")


if __name__ == "__main__":
    main()
