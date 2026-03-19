import os
from functools import lru_cache
from typing import Any

import torch


CHANNEL_NAMES: list[str] = [
    "DAPI",
    "TRITC",  # background
    "Cy5",  # background
    "PD-1",
    "CD14",
    "CD4",
    "T-bet",
    "CD34",
    "CD68",
    "CD16",
    "CD11c",
    "CD138",
    "CD20",
    "CD3",
    "CD8",
    "PD-L1",
    "CK",
    "Ki67",
    "Tryptase",
    "Actin-D",
    "Caspase3-D",
    "PHH3-B",
    "Transgelin",
]


def _hf_token() -> str | None:
    # Hugging Face Hub supports both env vars. NGP uses HUGGING_FACE_HUB_TOKEN.
    return os.environ.get("HUGGING_FACE_HUB_TOKEN") or os.environ.get("HF_TOKEN")


@lru_cache(maxsize=1)
def get_gigatime_model(device: str | None = None) -> tuple[torch.nn.Module, list[str]]:
    """Load GigaTIME from Hugging Face once and cache it.

    Model card: prov-gigatime/GigaTIME
    - input: [B,3,256,256]
    - output logits: [B,23,256,256]
    """
    from huggingface_hub import snapshot_download

    # Import architecture from the official repo clone (vendored in workspace)
    # This avoids guessing the model class.
    import importlib.util
    from pathlib import Path

    repo_root = Path("/app/_third_party_gigatime")
    arch_path = repo_root / "scripts" / "archs.py"
    if not arch_path.exists():
        raise RuntimeError("GigaTIME repo not found at /app/_third_party_gigatime. Ensure it is copied into the backend image.")

    spec = importlib.util.spec_from_file_location("gigatime_archs", str(arch_path))
    if spec is None or spec.loader is None:
        raise RuntimeError("Failed to import GigaTIME archs.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[attr-defined]

    model = mod.__dict__["gigatime"](num_classes=23, input_channels=3)  # type: ignore[index]

    local_dir = snapshot_download(repo_id="prov-gigatime/GigaTIME", token=_hf_token())
    weights_path = os.path.join(local_dir, "model.pth")
    state_dict: dict[str, Any] = torch.load(weights_path, map_location="cpu")
    model.load_state_dict(state_dict)
    model.eval()

    if device is None:
        device = "cuda" if torch.cuda.is_available() and os.environ.get("GIGATIME_GPU", "0") == "1" else "cpu"
    model.to(device)
    return model, CHANNEL_NAMES

