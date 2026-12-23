#!/usr/bin/env python3
"""
SPEC-058-X: Visual Quality Analysis of all 78 character parts.
Analyzes edges, halos, artifacts, and connection integrity.
"""

from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PARTS_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
BACKUP_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts_backup_058w'
OUTPUT_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'deliverables' / 'stage5-final' / 'owner-acceptance'

MIRON_PARTS = [
    'miron-head.png', 'miron-torso.png', 'miron-neck.png',
    'miron-shoulder-l.png', 'miron-upper-arm-l.png', 'miron-forearm-l.png', 'miron-hand-l.png',
    'miron-shoulder-r.png', 'miron-upper-arm-r.png', 'miron-forearm-r.png', 'miron-hand-r.png',
    'miron-thigh-l.png', 'miron-knee-l.png', 'miron-shin-l.png', 'miron-leg-l-foot.png',
    'miron-thigh-r.png', 'miron-knee-r.png', 'miron-shin-r.png', 'miron-leg-r-foot.png',
    'miron-blink.png', 'miron-blink-stage-1.png', 'miron-blink-stage-2.png', 'miron-blink-stage-3.png',
    'miron-eyes-open.png', 'miron-mouth-open.png', 'miron-mouth-closed.png',
    'miron-expression-happy.png', 'miron-expression-sad.png', 'miron-expression-surprise.png',
    'miron-expression-displeased.png', 'miron-eyebrow-question.png'
]

GERA_PARTS = [
    'gera-head.png', 'gera-torso.png', 'gera-neck.png',
    'gera-shoulder-l.png', 'gera-upper-arm-l.png', 'gera-forearm-l.png', 'gera-hand-l.png',
    'gera-shoulder-r.png', 'gera-upper-arm-r.png', 'gera-forearm-r.png', 'gera-hand-r.png',
    'gera-thigh-l.png', 'gera-knee-l.png', 'gera-shin-l.png', 'gera-leg-l-foot.png',
    'gera-thigh-r.png', 'gera-knee-r.png', 'gera-shin-r.png', 'gera-leg-r-foot.png',
    'gera-blink.png', 'gera-blink-stage-1.png', 'gera-blink-stage-2.png', 'gera-blink-stage-3.png',
    'gera-eyes-open.png', 'gera-mouth-open.png', 'gera-mouth-closed.png',
    'gera-expression-happy.png', 'gera-expression-sad.png', 'gera-expression-surprise.png',
    'gera-expression-displeased.png', 'gera-eyebrow-question.png'
]

ALL_PARTS = MIRON_PARTS + GERA_PARTS


def analyze_part_quality(img_path: Path) -> dict:
    """Comprehensive quality analysis of a single part PNG."""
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
    
    # Edge gradient analysis
    sobel_x = cv2.Sobel(alpha.astype(np.float32), cv2.CV_64F, 1, 0, ksize=3)
    sobel_y = cv2.Sobel(alpha.astype(np.float32), cv2.CV_64F, 0, 1, ksize=3)
    edge_gradient = np.sqrt(sobel_x**2 + sobel_y**2)
    max_gradient = float(edge_gradient.max())
    mean_edge_gradient = float(edge_gradient[edge_mask].mean()) if edge_pixels > 0 else 0.0
    
    # Check for disconnected components
    binary = (alpha > 128).astype(np.uint8)
    count, labels = cv2.connectedComponents(binary, 8)
    component_count = int(count - 1)
    
    # Check if alpha has unexpected values (not 0 or 255)
    partial_alpha_pixels = int(((alpha > 0) & (alpha < 255)).sum())
    
    issues = []
    if white_halo.sum() > 50:
        issues.append(f'white_halo:{white_halo.sum()}')
    if dark_halo.sum() > 50:
        issues.append(f'dark_halo:{dark_halo.sum()}')
    if component_count > 1:
        issues.append(f'multiple_components:{component_count}')
    if partial_alpha_pixels > h * w * 0.3:
        issues.append(f'excessive_partial_alpha:{partial_alpha_pixels}')
    
    return {
        'name': img_path.name,
        'size': f'{w}x{h}',
        'total_pixels': total_pixels,
        'opaque_pixels': opaque_pixels,
        'semi_transparent_pixels': semi_transparent_pixels,
        'transparent_pixels': transparent_pixels,
        'edge_pixels': edge_pixels,
        'edge_gradient_max': round(max_gradient, 1),
        'edge_gradient_mean': round(mean_edge_gradient, 2),
        'white_halo_pixels': int(white_halo.sum()),
        'dark_halo_pixels': int(dark_halo.sum()),
        'component_count': component_count,
        'partial_alpha_pixels': partial_alpha_pixels,
        'issues': issues,
        'has_major_issues': bool(white_halo.sum() > 100 or dark_halo.sum() > 100 or component_count > 3),
    }


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    results = []
    for part_name in ALL_PARTS:
        part_path = PARTS_DIR / part_name
        if not part_path.exists():
            results.append({
                'name': part_name,
                'error': 'File not found'
            })
            continue
        result = analyze_part_quality(part_path)
        results.append(result)
    
    # Sort by issue severity
    results.sort(key=lambda r: -(r.get('white_halo_pixels', 0) + r.get('dark_halo_pixels', 0)))
    
    print('=' * 80)
    print('SPEC-058-X: Visual Quality Analysis of All 78 Character Parts')
    print('=' * 80)
    print()
    
    total_white_halo = sum(r.get('white_halo_pixels', 0) for r in results if 'white_halo_pixels' in r)
    total_dark_halo = sum(r.get('dark_halo_pixels', 0) for r in results if 'dark_halo_pixels' in r)
    parts_with_issues = sum(1 for r in results if r.get('has_major_issues', False))
    
    print(f'Total parts analyzed: {len(results)}')
    print(f'Total white halo pixels: {total_white_halo}')
    print(f'Total dark halo pixels: {total_dark_halo}')
    print(f'Parts with major issues: {parts_with_issues}')
    print()
    
    print('Parts with issues (sorted by severity):')
    for r in results:
        if 'error' in r:
            print(f'  {r["name"]:30s} ERROR: {r["error"]}')
            continue
        if r.get('has_major_issues', False) or r.get('issues'):
            issues_str = ', '.join(r['issues']) if r['issues'] else ''
            print(f'  {r["name"]:30s} white_halo={r["white_halo_pixels"]:5d} dark_halo={r["dark_halo_pixels"]:5d} grad_max={r["edge_gradient_max"]:6.1f} components={r["component_count"]} {issues_str}')
    
    print()
    print('Clean parts (no major issues):')
    for r in results:
        if 'error' in r:
            continue
        if not r.get('has_major_issues', False) and not r.get('issues'):
            print(f'  {r["name"]:30s} size={r["size"]:8s} opaque={r["opaque_pixels"]:7d} edge={r["edge_pixels"]:6d} grad_max={r["edge_gradient_max"]:6.1f}')
    
    # Save detailed report
    report_lines = [
        '=' * 80,
        'SPEC-058-X: Visual Quality Analysis of All 78 Character Parts',
        '=' * 80,
        f'Total parts analyzed: {len(results)}',
        f'Total white halo pixels: {total_white_halo}',
        f'Total dark halo pixels: {total_dark_halo}',
        f'Parts with major issues: {parts_with_issues}',
        '',
        'Parts with issues:',
    ]
    for r in results:
        if 'error' in r:
            report_lines.append(f'  {r["name"]:30s} ERROR: {r["error"]}')
            continue
        if r.get('has_major_issues', False) or r.get('issues'):
            issues_str = ', '.join(r['issues']) if r['issues'] else ''
            report_lines.append(
                f'  {r["name"]:30s} white={r["white_halo_pixels"]:5d} dark={r["dark_halo_pixels"]:5d} '
                f'grad_max={r["edge_gradient_max"]:6.1f} comps={r["component_count"]} {issues_str}'
            )
    
    report_lines.append('')
    report_lines.append('All parts (sorted by halo severity):')
    report_lines.append('-' * 80)
    for r in results:
        if 'error' in r:
            continue
        halo_flag = ' <<< ISSUES' if r.get('has_major_issues', False) or r.get('issues') else ''
        report_lines.append(
            f'{r["name"]:30s} size={r["size"]:8s} opaque={r["opaque_pixels"]:7d} '
            f'edge={r["edge_pixels"]:6d} white={r["white_halo_pixels"]:5d} dark={r["dark_halo_pixels"]:5d} '
            f'grad={r["edge_gradient_max"]:6.1f}{halo_flag}'
        )
    
    report_path = OUTPUT_DIR / 'part-quality-analysis.txt'
    report_path.write_text('\n'.join(report_lines), encoding='utf-8')
    print(f'\nDetailed report saved to: {report_path}')


if __name__ == '__main__':
    main()
