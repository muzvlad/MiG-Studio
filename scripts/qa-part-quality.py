#!/usr/bin/env python3
"""
SPEC-058-W: Quality control analysis for improved character parts.
Checks edge halos, connection integrity, and overall quality.
"""

from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PARTS_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
BACKUP_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts_backup_058w'
REPORT_PATH = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'quality' / 'spec-058-w' / 'quality-report.txt'


def analyze_part_quality(img_path: Path) -> dict:
    """Analyze quality metrics for a single part."""
    img = Image.open(img_path).convert('RGBA')
    arr = np.array(img)
    alpha = arr[:, :, 3].astype(np.int16)
    rgb = arr[:, :, :3].astype(np.int16)
    
    h, w = alpha.shape
    total_pixels = h * w
    opaque_pixels = int((alpha > 200).sum())
    semi_transparent_pixels = int(((alpha > 10) & (alpha <= 200)).sum())
    transparent_pixels = int((alpha <= 10).sum())
    
    # Edge pixels (alpha transition zone)
    edge_mask = (alpha > 10) & (alpha < 250)
    edge_pixels = int(edge_mask.sum())
    
    # Halo detection
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 210) & ((maximum - minimum) < 30)
    near_black = (rgb.max(axis=2) < 55) & (rgb.max(axis=2) - rgb.min(axis=2) < 30)
    white_halo = near_white & (alpha > 10) & (alpha < 200)
    dark_halo = near_black & (alpha > 10) & (alpha < 200)
    
    # Edge gradient analysis - check for sharp transitions
    sobel_x = cv2.Sobel(alpha.astype(np.float32), cv2.CV_64F, 1, 0, ksize=3)
    sobel_y = cv2.Sobel(alpha.astype(np.float32), cv2.CV_64F, 0, 1, ksize=3)
    edge_gradient = np.sqrt(sobel_x**2 + sobel_y**2)
    max_gradient = float(edge_gradient.max())
    mean_gradient = float(edge_gradient[edge_mask].mean()) if edge_pixels > 0 else 0.0
    
    return {
        'name': img_path.name,
        'size': f'{w}x{h}',
        'opaque_pixels': opaque_pixels,
        'semi_transparent_pixels': semi_transparent_pixels,
        'transparent_pixels': transparent_pixels,
        'edge_pixels': edge_pixels,
        'edge_gradient_max': round(max_gradient, 1),
        'edge_gradient_mean': round(mean_gradient, 2),
        'white_halo_pixels': int(white_halo.sum()),
        'dark_halo_pixels': int(dark_halo.sum()),
        'has_halo_issues': bool(white_halo.sum() > 50 or dark_halo.sum() > 50),
    }


def main():
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    
    parts = sorted(PARTS_DIR.glob('*.png'))
    results = []
    
    for part_path in parts:
        result = analyze_part_quality(part_path)
        results.append(result)
    
    # Sort by halo issues (worst first)
    results.sort(key=lambda r: -(r['white_halo_pixels'] + r['dark_halo_pixels']))
    
    lines = []
    lines.append('=' * 70)
    lines.append('SPEC-058-W: Quality Control Report for Character Parts')
    lines.append('=' * 70)
    lines.append(f'Total parts analyzed: {len(results)}')
    lines.append('')
    
    # Summary statistics
    total_white_halo = sum(r['white_halo_pixels'] for r in results)
    total_dark_halo = sum(r['dark_halo_pixels'] for r in results)
    parts_with_halo = sum(1 for r in results if r['has_halo_issues'])
    
    lines.append('Summary:')
    lines.append(f'  Total white halo pixels: {total_white_halo}')
    lines.append(f'  Total dark halo pixels: {total_dark_halo}')
    lines.append(f'  Parts with halo issues (>50 pixels): {parts_with_halo}')
    lines.append('')
    
    # Parts with issues
    lines.append('Parts with halo issues:')
    for r in results:
        if r['has_halo_issues']:
            lines.append(f'  {r["name"]:30s} white={r["white_halo_pixels"]:5d} dark={r["dark_halo_pixels"]:5d} edge_grad_max={r["edge_gradient_max"]:6.1f}')
    
    lines.append('')
    lines.append('All parts (sorted by halo severity):')
    lines.append('-' * 70)
    for r in results:
        halo_flag = ' <<< HALO' if r['has_halo_issues'] else ''
        lines.append(
            f'{r["name"]:30s} size={r["size"]:8s} opaque={r["opaque_pixels"]:7d} '
            f'edge={r["edge_pixels"]:6d} white_halo={r["white_halo_pixels"]:5d} '
            f'dark_halo={r["dark_halo_pixels"]:5d} grad_max={r["edge_gradient_max"]:6.1f}{halo_flag}'
        )
    
    report_text = '\n'.join(lines)
    REPORT_PATH.write_text(report_text, encoding='utf-8')
    print(report_text)


if __name__ == '__main__':
    main()
