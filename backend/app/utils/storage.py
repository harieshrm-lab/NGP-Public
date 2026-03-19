"""File storage utilities for slides and blocks."""

from pathlib import Path


def ensure_dir(path: Path) -> Path:
    """Ensure directory exists, create if needed."""
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_slide_path(storage_root: str, case_id: str, slide_id: str, ext: str = "jp2") -> Path:
    """Get path for a slide file."""
    return Path(storage_root) / "slides" / case_id / f"{slide_id}.{ext}"


def get_block_dir(storage_root: str, case_id: str, block_id: str) -> Path:
    """Get directory for block images."""
    return Path(storage_root) / "blocks" / case_id / block_id


def get_block_image_path(storage_root: str, case_id: str, block_id: str, filename: str) -> Path:
    """Get path for a block image file."""
    return get_block_dir(storage_root, case_id, block_id) / filename
