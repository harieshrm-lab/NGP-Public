"""Export annotations to QuPath, DSA, GeoJSON formats."""

import json
from typing import Any


def to_qupath(annotations: list[dict]) -> list[dict]:
    """Convert annotations to QuPath GeoJSON format."""
    result = []
    for ann in annotations:
        geojson = ann.get("geojson") or {}
        geom = geojson.get("geometry") if isinstance(geojson, dict) else {}
        props = geojson.get("properties", {}) if isinstance(geojson, dict) else {}
        color = ann.get("color", "#FF0000")
        rgb = _hex_to_rgb(color)
        result.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "objectType": "annotation",
                "classification": {"name": props.get("label") or ann.get("label") or "Region", "color": rgb},
                "isLocked": False,
            },
        })
    return result


def to_dsa(annotations: list[dict]) -> dict:
    """Convert annotations to DSA format."""
    elements = []
    for ann in annotations:
        geojson = ann.get("geojson") or {}
        geom = geojson.get("geometry") if isinstance(geojson, dict) else {}
        coords = geom.get("coordinates")
        if not coords:
            continue
        label = ann.get("label") or "Region"
        color = ann.get("color", "#FF0000")
        rgb = _hex_to_rgb(color)
        fill_color = f"rgba({rgb[0]},{rgb[1]},{rgb[2]},0.3)"
        line_color = f"rgb({rgb[0]},{rgb[1]},{rgb[2]})"

        if geom.get("type") == "Polygon":
            ring = coords[0] if coords else []
            points = [[p[0], p[1], 0] for p in ring]
            elements.append({
                "type": "polyline",
                "points": points,
                "closed": True,
                "fillColor": fill_color,
                "lineColor": line_color,
                "label": {"value": label},
            })
        elif geom.get("type") == "LineString":
            points = [[p[0], p[1], 0] for p in coords]
            elements.append({
                "type": "polyline",
                "points": points,
                "closed": False,
                "fillColor": fill_color,
                "lineColor": line_color,
                "label": {"value": label},
            })
    return {"name": "NGP Export", "elements": elements}


def to_geojson(annotations: list[dict]) -> dict:
    """Convert to GeoJSON FeatureCollection."""
    features = []
    for ann in annotations:
        geojson = ann.get("geojson")
        if isinstance(geojson, dict) and geojson.get("type") == "Feature":
            features.append(geojson)
        elif isinstance(geojson, dict) and geojson.get("geometry"):
            features.append({
                "type": "Feature",
                "geometry": geojson.get("geometry"),
                "properties": {
                    "id": ann.get("id"),
                    "label": ann.get("label"),
                    "description": ann.get("description"),
                    "color": ann.get("color"),
                },
            })
    return {"type": "FeatureCollection", "features": features}


def _hex_to_rgb(hex_color: str) -> list[int]:
    """Convert #RRGGBB to [r,g,b]."""
    hex_color = hex_color.lstrip("#")
    if len(hex_color) < 6:
        return [255, 0, 0]
    return [
        int(hex_color[0:2], 16),
        int(hex_color[2:4], 16),
        int(hex_color[4:6], 16),
    ]
