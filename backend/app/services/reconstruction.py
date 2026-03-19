"""Local 3D reconstruction service.

Uses TripoSR (stabilityai/TripoSR) via PyTorch for single-image 3D generation.
Runs on MPS (Apple Silicon), CUDA (Windows/Linux GPU), or CPU fallback.

Dependencies (optional): pip install -r requirements-3d.txt
"""

import logging
from pathlib import Path

logger = logging.getLogger(__name__)


def _get_device() -> str:
    """Detect best available device: mps > cuda > cpu."""
    try:
        import torch

        if torch.backends.mps.is_available():
            logger.info("Using MPS (Apple Silicon GPU)")
            return "mps"
        if torch.cuda.is_available():
            logger.info("Using CUDA GPU")
            return "cuda"
    except Exception:
        pass
    logger.info("Using CPU (slower)")
    return "cpu"


def _remove_background(image_path: str) -> "Image.Image":
    """Remove background from photo for cleaner 3D reconstruction."""
    from PIL import Image

    try:
        from rembg import remove

        img = Image.open(image_path).convert("RGBA")
        result = remove(img)
        return result.convert("RGB")
    except ImportError:
        logger.warning("rembg not installed — skipping background removal")
        return Image.open(image_path).convert("RGB")


def reconstruct_3d(photo_paths: list[str], output_path: str) -> str:
    """
    Reconstruct 3D model from photos.

    For single image: uses TripoSR (image-to-3D via transformer).
    For multiple images: uses the best single image (highest resolution).

    Returns the path to the generated .glb file.
    """
    if not photo_paths:
        raise ValueError("No photos provided")

    best_photo = _pick_best_photo(photo_paths)
    logger.info(f"Reconstructing 3D from: {best_photo}")

    return _triposr_reconstruct(best_photo, output_path)


def _pick_best_photo(photo_paths: list[str]) -> str:
    """Pick the highest-resolution photo."""
    from PIL import Image

    best = photo_paths[0]
    best_pixels = 0
    for p in photo_paths:
        try:
            with Image.open(p) as img:
                pixels = img.width * img.height
                if pixels > best_pixels:
                    best_pixels = pixels
                    best = p
        except Exception:
            continue
    return best


def _triposr_reconstruct(image_path: str, output_path: str) -> str:
    """Run TripoSR model for single-image 3D reconstruction."""
    import torch
    from PIL import Image

    device = _get_device()
    logger.info(f"Loading TripoSR model on {device}...")

    try:
        from transformers import AutoProcessor, AutoModel

        processor = AutoProcessor.from_pretrained(
            "stabilityai/TripoSR",
            trust_remote_code=True,
        )
        model = AutoModel.from_pretrained(
            "stabilityai/TripoSR",
            trust_remote_code=True,
        )

        if device != "cpu":
            model = model.to(device)

        img = _remove_background(image_path)
        img = img.resize((512, 512), Image.LANCZOS)

        inputs = processor(images=img, return_tensors="pt")
        if device != "cpu":
            inputs = {k: v.to(device) for k, v in inputs.items()}

        with torch.no_grad():
            outputs = model(**inputs)

        mesh = outputs.meshes[0]
        output_dir = Path(output_path).parent
        output_dir.mkdir(parents=True, exist_ok=True)

        mesh.export(output_path)
        logger.info(f"3D model saved to {output_path}")
        return output_path

    except Exception as e:
        logger.error(f"TripoSR reconstruction failed: {e}")
        logger.info("Falling back to simple depth-based mesh generation")
        return _depth_mesh_fallback(image_path, output_path)


def _depth_mesh_fallback(image_path: str, output_path: str) -> str:
    """
    Fallback: generate a simple textured plane mesh from the image.
    Not true 3D, but ensures something always displays.
    """
    import numpy as np

    try:
        import trimesh
        from PIL import Image

        img = Image.open(image_path).convert("RGB")
        img = img.resize((256, 256), Image.LANCZOS)
        img_array = np.array(img)

        h, w = img_array.shape[:2]
        scale = 2.0

        vertices = []
        faces = []
        colors = []

        for y in range(h):
            for x in range(w):
                px = (x / w - 0.5) * scale
                py = (0.5 - y / h) * scale
                pz = 0.0
                vertices.append([px, py, pz])
                colors.append(img_array[y, x])

        for y in range(h - 1):
            for x in range(w - 1):
                i = y * w + x
                faces.append([i, i + w, i + 1])
                faces.append([i + 1, i + w, i + w + 1])

        mesh = trimesh.Trimesh(
            vertices=np.array(vertices),
            faces=np.array(faces),
            vertex_colors=np.array(colors),
        )

        output_dir = Path(output_path).parent
        output_dir.mkdir(parents=True, exist_ok=True)
        mesh.export(output_path, file_type="glb")
        logger.info(f"Fallback mesh saved to {output_path}")
        return output_path

    except Exception as e:
        raise RuntimeError(f"All reconstruction methods failed: {e}")


def is_reconstruction_available() -> dict:
    """Check what reconstruction capabilities are available."""
    result = {"available": False, "device": "cpu", "method": "none", "details": ""}

    try:
        import torch

        result["device"] = _get_device()

        try:
            from transformers import AutoProcessor  # noqa: F401

            result["available"] = True
            result["method"] = "triposr"
            result["details"] = f"TripoSR on {result['device']}"
        except ImportError:
            try:
                import trimesh  # noqa: F401

                result["available"] = True
                result["method"] = "fallback"
                result["details"] = f"Depth-mesh fallback on {result['device']}"
            except ImportError:
                result["details"] = "Install: pip install -r requirements-3d.txt"

    except ImportError:
        try:
            import trimesh  # noqa: F401

            result["available"] = True
            result["method"] = "fallback"
            result["details"] = "Depth-mesh fallback (CPU only, no PyTorch)"
        except ImportError:
            result["details"] = "Install: pip install -r requirements-3d.txt"

    return result
