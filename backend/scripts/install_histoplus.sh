#!/bin/bash
# Install HistoPLUS from git and apply xformers bypass (ops.py patch).
# Run from backend/ or project root. Use Python 3.10 or 3.11.

set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PATCH_OPS="$BACKEND_DIR/histoplus/helpers/nn/ops.py"

pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install timm==1.0.8 openslide-python Pillow numpy scikit-image opencv-python-headless huggingface-hub loguru shapely

# Install histoplus from source (no xformers in deps for this install)
pip install "git+https://github.com/owkin/histoplus.git" --no-deps || true
# If repo install fails, try editable clone
if ! python -c "import histoplus" 2>/dev/null; then
  TMPD=$(mktemp -d)
  git clone --depth 1 https://github.com/owkin/histoplus.git "$TMPD/histoplus"
  pip install "$TMPD/histoplus" --no-deps
  INSTALLED_PKG=$(python -c "import histoplus; print(histoplus.__path__[0])")
  if [ -f "$PATCH_OPS" ]; then
    cp "$PATCH_OPS" "$INSTALLED_PKG/helpers/nn/ops.py"
    echo "Patched ops.py at $INSTALLED_PKG/helpers/nn/ops.py"
  fi
  rm -rf "$TMPD"
else
  INSTALLED_PKG=$(python -c "import histoplus; print(histoplus.__path__[0])")
  if [ -f "$PATCH_OPS" ]; then
    cp "$PATCH_OPS" "$INSTALLED_PKG/helpers/nn/ops.py"
    echo "Patched ops.py at $INSTALLED_PKG/helpers/nn/ops.py"
  fi
fi

# Install remaining histoplus deps (excluding xformers)
pip install numpy scikit-image pandas tqdm typer 2>/dev/null || true
echo "HistoPLUS install + patch done."
