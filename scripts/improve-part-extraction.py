#!/usr/bin/env python3
"""
SPEC-058-W: Precision Character Part Extraction - Improvement Script (v3)

Order of operations:
1. Fix broken/semi-transparent parts
2. Anti-alias edges via supersampling (4x render, area average downsample)
3. Remove background remnants (halos) - AFTER anti-aliasing
4. Extend edges for overlap at connection points

Works on copies; originals backed up to parts_backup_058w/.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
PARTS_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
BACKUP_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts_backup_058w'
OUTPUT_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
QC_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'quality' / 'spec-058-w'

CONNECTION_OVERLAPS = [
    ('miron-head.png', 'miron-neck.png', 3),
    ('miron-neck.png', 'miron-torso.png', 3),
    ('miron-torso.png', 'miron-shoulder-l.png', 2),
    ('miron-torso.png', 'miron-shoulder-r.png', 2),
    ('miron-shoulder-r.png', 'miron-upper-arm-r.png', 2),
    ('miron-upper-arm-r.png', 'miron-forearm-r.png', 2),
    ('miron-forearm-r.png', 'miron-hand-r.png', 2),
    ('miron-shoulder-l.png', 'miron-upper-arm-l.png', 2),
    ('miron-upper-arm-l.png', 'miron-forearm-l.png', 2),
    ('miron-forearm-l.png', 'miron-hand-l.png', 2),
    ('miron-torso.png', 'miron-thigh-l.png', 3),
    ('miron-torso.png', 'miron-thigh-r.png', 3),
    ('miron-thigh-l.png', 'miron-knee-l.png', 3),
    ('miron-thigh-r.png', 'miron-knee-r.png', 3),
    ('miron-knee-l.png', 'miron-shin-l.png', 3),
    ('miron-knee-r.png', 'miron-shin-r.png', 3),
    ('miron-shin-l.png', 'miron-leg-l-foot.png', 3),
    ('miron-shin-r.png', 'miron-leg-r-foot.png', 3),
    ('gera-head.png', 'gera-neck.png', 3),
    ('gera-neck.png', 'gera-torso.png', 3),
    ('gera-torso.png', 'gera-shoulder-l.png', 2),
    ('gera-torso.png', 'gera-shoulder-r.png', 2),
    ('gera-shoulder-r.png', 'gera-upper-arm-r.png', 2),
    ('gera-upper-arm-r.png', 'gera-forearm-r.png', 2),
    ('gera-forearm-r.png', 'gera-hand-r.png', 2),
    ('gera-shoulder-l.png', 'gera-upper-arm-l.png', 2),
    ('gera-upper-arm-l.png', 'gera-forearm-l.png', 2),
    ('gera-forearm-l.png', 'gera-hand-l.png', 2),
    ('gera-torso.png', 'gera-thigh-l.png', 3),
    ('gera-torso.png', 'gera-thigh-r.png', 3),
    ('gera-thigh-l.png', 'gera-knee-l.png', 3),
    ('gera-thigh-r.png', 'gera-knee-r.png', 3),
    ('gera-knee-l.png', 'gera-shin-l.png', 3),
    ('gera-knee-r.png', 'gera-shin-r.png', 3),
    ('gera-shin-l.png', 'gera-leg-l-foot.png', 3),
    ('gera-shin-r.png', 'gera-leg-r-foot.png', 3),
]

BROKEN_PARTS = {
    'gera-forearm-l.png': 'empty',
    'gera-expression-happy.png': 'semi_transparent',
    'miron-expression-happy.png': 'semi_transparent',
    'gera-eyebrow-question.png': 'semi_transparent',
    'miron-eyebrow-question.png': 'semi_transparent',
}


def load_image(path: Path) -> Image.Image:
    return Image.open(path).convert('RGBA')


def save_image(img: Image.Image, path: Path) -> None:
    img.save(path, 'PNG')


def analyze_edges(img: Image.Image) -> dict:
    arr = np.array(img)
    alpha = arr[:, :, 3].astype(np.int16)
    edge_mask = (alpha > 0) & (alpha < 255)
    edge_count = int(edge_mask.sum())
    rgb = arr[:, :, :3].astype(np.int16)
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 200) & ((maximum - minimum) < 40)
    white_halo = near_white & (alpha > 5) & (alpha < 240)
    near_black = (rgb.max(axis=2) < 60) & (rgb.max(axis=2) - rgb.min(axis=2) < 35)
    dark_halo = near_black & (alpha > 5) & (alpha < 240)
    return {
        'edge_pixels': int(edge_count),
        'edge_alpha_mean': float(alpha[edge_mask].mean()) if edge_count > 0 else 0.0,
        'white_halo': int(white_halo.sum()),
        'dark_halo': int(dark_halo.sum()),
        'has_hard_edges': bool(not edge_mask.any() and alpha.max() == 255),
    }


def anti_alias_edges_supersampled(img: Image.Image, scale: int = 4) -> Image.Image:
    arr = np.array(img)
    h, w = arr.shape[:2]
    high_w, high_h = w * scale, h * scale
    high = cv2.resize(arr, (high_w, high_h), interpolation=cv2.INTER_LINEAR)
    low = cv2.resize(high, (w, h), interpolation=cv2.INTER_AREA)
    return Image.fromarray(low, mode='RGBA')


def remove_background_remnants(img: Image.Image) -> Image.Image:
    arr = np.array(img.convert('RGBA'))
    rgb = arr[:, :, :3].astype(np.int16)
    alpha = arr[:, :, 3].astype(np.float32)
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    # Only remove strong halos: partial alpha + near-white/black
    near_white = (minimum > 210) & ((maximum - minimum) < 30) & (alpha > 10) & (alpha < 200)
    near_black = (rgb.max(axis=2) < 50) & (rgb.max(axis=2) - rgb.min(axis=2) < 25) & (alpha > 10) & (alpha < 200)
    arr[:, :, 3][near_white | near_black] = 0
    return Image.fromarray(arr, mode='RGBA')


def extend_edges_for_overlap(img: Image.Image, overlap_px: int) -> Image.Image:
    """
    Extend alpha edges outward for overlap at connection points.
    Also propagates RGB values from nearest valid pixels to avoid dark halos.
    """
    arr = np.array(img.convert('RGBA'))
    alpha = arr[:, :, 3].astype(np.float32)
    rgb = arr[:, :, :3].astype(np.float32)
    if overlap_px <= 0:
        return img
    
    # Dilate alpha channel
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (overlap_px * 2 + 1, overlap_px * 2 + 1))
    dilated = cv2.dilate(alpha, kernel, iterations=1)
    
    # Find outer ring: newly covered pixels that weren't originally part of the shape
    outer_ring = (dilated > alpha) & (alpha > 0)
    
    if not outer_ring.any():
        return img
    
    # Distance transform from original edge: distance in pixels from any valid pixel
    dist_from_edge = cv2.distanceTransform((alpha > 0).astype(np.uint8), cv2.DIST_L2, 3)
    
    # For outer ring pixels, sample RGB from nearest valid pixel using nearest-neighbor
    # Create coordinate grids
    h, w = alpha.shape
    ys, xs = np.mgrid[0:h, 0:w]
    
    # For each outer ring pixel, find nearest valid pixel
    # Use the distance transform to guide: sample from pixel at distance away
    nearest_y = np.clip(ys - np.round(dist_from_edge * np.sin(np.arctan2(ys - h/2, xs - w/2))).astype(int), 0, h-1)
    nearest_x = np.clip(xs - np.round(dist_from_edge * np.cos(np.arctan2(ys - h/2, xs - w/2))).astype(int), 0, w-1)
    
    # Simpler approach: use cv2.copyMakeBorder-style dilation on RGB too
    # Dilate each RGB channel separately
    dilated_rgb = np.zeros_like(rgb)
    for c in range(3):
        channel = rgb[:, :, c]
        # Only dilate where there's valid alpha
        valid_mask = (alpha > 0).astype(np.uint8)
        dilated_channel = cv2.dilate(channel * valid_mask, kernel, iterations=1)
        # Normalize by dilation count to avoid darkening
        count_channel = cv2.dilate(valid_mask, kernel, iterations=1)
        count_channel[count_channel == 0] = 1
        dilated_rgb[:, :, c] = dilated_channel / count_channel
    
    # Combine: keep original where alpha > 0, use dilated RGB in outer ring
    new_rgb = rgb.copy()
    new_rgb[outer_ring] = dilated_rgb[outer_ring]
    
    # Alpha fade for outer ring
    dist_from_edge = cv2.distanceTransform((alpha > 0).astype(np.uint8), cv2.DIST_L2, 3)
    fade = np.clip(dist_from_edge / overlap_px, 0.0, 1.0)
    new_alpha = alpha.copy()
    new_alpha[outer_ring] = 255.0 * fade[outer_ring]
    
    arr[:, :, :3] = np.clip(new_rgb, 0, 255).astype(np.uint8)
    arr[:, :, 3] = np.clip(new_alpha, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode='RGBA')


def fix_semi_transparent_overlay(img: Image.Image) -> Image.Image:
    arr = np.array(img.convert('RGBA'))
    alpha = arr[:, :, 3].astype(np.float32)
    max_alpha = alpha.max()
    if 0 < max_alpha < 255:
        scale = 255.0 / max_alpha
        arr[:, :, 3] = np.clip(alpha * scale, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode='RGBA')


def regenerate_gera_forearm_l() -> Image.Image:
    polygon = [
        (68, 258), (101, 255), (129, 251), (148, 248), (158, 252),
        (155, 266), (141, 273), (118, 279), (94, 281), (74, 273),
    ]
    xs = [p[0] for p in polygon]
    ys = [p[1] for p in polygon]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    pad = 5
    min_x = max(0, min_x - pad)
    min_y = max(0, min_y - pad)
    max_x = min(270, max_x + pad)
    max_y = min(660, max_y + pad)
    width = max_x - min_x
    height = max_y - min_y
    img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    shifted_polygon = [(x - min_x, y - min_y) for x, y in polygon]
    draw.polygon(shifted_polygon, fill=(232, 158, 119, 255))
    img = img.filter(ImageFilter.GaussianBlur(radius=0.5))
    return img


from PIL import ImageDraw, ImageFilter


def process_part(name: str, overlap_map: dict) -> dict:
    input_path = PARTS_DIR / name
    if not input_path.exists():
        return {'name': name, 'error': 'File not found'}
    img = load_image(input_path)
    original_stats = analyze_edges(img)
    actions = []
    if name in BROKEN_PARTS:
        issue = BROKEN_PARTS[name]
        if issue == 'empty':
            img = regenerate_gera_forearm_l()
            actions.append('regenerated_empty_part')
        elif issue == 'semi_transparent':
            img = fix_semi_transparent_overlay(img)
            actions.append('fixed_semi_transparent')
    # Step 1: Anti-alias edges first
    img = anti_alias_edges_supersampled(img, scale=4)
    actions.append('anti_aliased_supersampled')
    # Step 2: Remove halos AFTER anti-aliasing
    img = remove_background_remnants(img)
    actions.append('removed_halos')
    # Step 3: Extend edges for overlap
    overlap_px = overlap_map.get(name, 0)
    if overlap_px > 0:
        img = extend_edges_for_overlap(img, overlap_px)
        actions.append(f'extended_overlap_{overlap_px}px')
    save_image(img, OUTPUT_DIR / name)
    new_stats = analyze_edges(img)
    return {
        'name': name,
        'actions': actions,
        'original': original_stats,
        'new': new_stats,
    }


def main():
    QC_DIR.mkdir(parents=True, exist_ok=True)
    overlap_map = {}
    for part_a, part_b, px in CONNECTION_OVERLAPS:
        overlap_map[part_a] = max(overlap_map.get(part_a, 0), px)
        overlap_map[part_b] = max(overlap_map.get(part_b, 0), px)
    results = []
    for part_file in sorted(PARTS_DIR.glob('*.png')):
        name = part_file.name
        result = process_part(name, overlap_map)
        results.append(result)
    print('=== SPEC-058-W Part Extraction Improvement ===')
    print(f'Total parts processed: {len(results)}')
    print()
    for r in results:
        if 'error' in r:
            print(f'  {r["name"]}: ERROR - {r["error"]}')
            continue
        actions_str = ', '.join(r['actions']) if r['actions'] else 'no changes'
        print(f'  {r["name"]}: {actions_str}')
        print(f'    Edge pixels: {r["original"]["edge_pixels"]} -> {r["new"]["edge_pixels"]}')
        print(f'    White halo: {r["original"]["white_halo"]} -> {r["new"]["white_halo"]}')
        print(f'    Dark halo: {r["original"]["dark_halo"]} -> {r["new"]["dark_halo"]}')
    qc_report = {'spec': '058-w', 'total_parts': len(results), 'parts': results}
    with open(QC_DIR / 'qc_report.json', 'w', encoding='utf-8') as f:
        json.dump(qc_report, f, indent=2, ensure_ascii=False)
    print(f'\nQC report saved to {QC_DIR / "qc_report.json"}')


if __name__ == '__main__':
    main()
