"""Operation implementation. Patched for CPU/macOS: xformers optional."""

from typing import Callable

import torch
from torch import nn

try:
    from xformers.ops import SwiGLU
except ImportError:
    # CPU / macOS fallback: xformers not available
    class SwiGLU(nn.Module):
        def __init__(
            self,
            in_features: int,
            hidden_features: int | None = None,
            out_features: int | None = None,
            bias: bool = True,
            **kwargs: object,
        ) -> None:
            super().__init__()
            out_features = out_features or in_features
            hidden_features = hidden_features or in_features
            # Match xFormers param naming so pretrained checkpoints load on CPU.
            # xFormers SwiGLU uses w12 (in->2*hidden) and w3 (hidden->out).
            self.w12 = nn.Linear(in_features, hidden_features * 2, bias=bias)
            self.w3 = nn.Linear(hidden_features, out_features, bias=bias)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            x = self.w12(x)
            x1, x2 = x.chunk(2, dim=-1)
            return self.w3(x1 * torch.nn.functional.silu(x2))


class SwiGLUFFNFused(SwiGLU):
    """SwiGLUFFNFused as implemented in DINO v2 original paper."""

    def __init__(
        self,
        in_features: int,
        hidden_features: int | None = None,
        out_features: int | None = None,
        act_layer: Callable[..., nn.Module] | None = None,
        drop: float = 0.0,
        bias: bool = True,
    ) -> None:
        out_features = out_features or in_features
        hidden_features = hidden_features or in_features
        hidden_features = (int(hidden_features * 2 / 3) + 7) // 8 * 8
        super().__init__(
            in_features=in_features,
            hidden_features=hidden_features,
            out_features=out_features,
            bias=bias,
        )
