#!/usr/bin/env python3
"""Разбиение существующих частей Мирона и Геры на более мелкие элементы по SPEC 045 (v2).

Использует правильные смещения координат из манифеста (pivot mapping).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ART_ROOT = Path(__file__).resolve().parents[1] / 'docs' / 'art' / 'characters' / 'miron-gera'
PARTS_DIR = ART_ROOT / 'parts'
MANIFEST_PATH = ART_ROOT / 'manifest.json'


# Head part origin in source_crop coordinates (computed from manifest pivot mapping)
# Miron: head pivot in source_crop (176, 174), head part size (152, 179), pivot (0.375, 0.972)
#   head_part_origin = (176 - 0.375*152, 174 - 0.972*179) = (119, 0)
# Gera: head pivot in source_crop (116, 202), head part size (162, 183), pivot (0.549, 0.951)
#   head_part_origin = (116 - 0.549*162, 202 - 0.951*183) = (27, 28)
HEAD_ORIGIN = {
    'miron': (119, 0),
    'gera': (27, 28),
}

# Eye and mouth polygons in source_crop coordinates (from prepare-miron-gera-characters.py)
FACE_POLYGONS = {
    'miron': {
        'left_eye': [(162, 87), (199, 88), (200, 105), (163, 103)],
        'right_eye': [(204, 108), (242, 110), (242, 128), (207, 126)],
        'mouth': [(174, 128), (191, 131), (211, 140), (208, 146), (180, 143), (173, 134)],
        'mouth_center': (192, 136),
    },
    'gera': {
        'left_eye': [(78, 142), (119, 143), (120, 160), (79, 158)],
        'right_eye': [(126, 151), (157, 153), (158, 170), (128, 168)],
        'mouth': [(89, 183), (106, 188), (126, 193), (124, 205), (105, 205), (90, 198)],
        'mouth_center': (108, 195),
    },
}


def transform_polygon(polygon: Sequence[tuple[int, int]], offset_x: int, offset_y: int) -> list[tuple[int, int]]:
    """Преобразует полигон из source_crop координат в head part координаты."""
    return [(x - offset_x, y - offset_y) for x, y in polygon]


@dataclass
class PartMeta:
    id: str
    path: Path
    width: int
    height: int
    pivot_x: float
    pivot_y: float
    bone_id: str
    z_index: int


def load_manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))


def get_character_parts(manifest: dict, char_key: str) -> dict[str, PartMeta]:
    char = next(c for c in manifest['characters'] if c['characterId'] == char_key)
    parts = {}
    for p in char['parts']:
        parts[p['id']] = PartMeta(
            id=p['id'],
            path=PARTS_DIR / p['name'],
            width=p['width'],
            height=p['height'],
            pivot_x=p['pivotX'],
            pivot_y=p['pivotY'],
            bone_id=p['boneId'],
            z_index=p['zIndex'],
        )
    for p in char['overlays']:
        parts[p['id']] = PartMeta(
            id=p['id'],
            path=PARTS_DIR / p['name'],
            width=p['width'],
            height=p['height'],
            pivot_x=p['pivotX'],
            pivot_y=p['pivotY'],
            bone_id=p['boneId'],
            z_index=p['zIndex'],
        )
    return parts


def load_part(meta: PartMeta) -> Image.Image:
    img = Image.open(meta.path).convert('RGBA')
    if img.size != (meta.width, meta.height):
        print(f'  WARNING: {meta.id} size mismatch: manifest {meta.width}x{meta.height}, actual {img.size}')
    return img


def save_part(img: Image.Image, char_key: str, part_id: str) -> Path:
    out_name = f'{char_key}-{part_id}.png'
    out_path = PARTS_DIR / out_name
    # Ensure joint parts have at least some opaque pixels at pivot
    if part_id in ('shoulder-l', 'shoulder-r', 'upper-arm-l', 'upper-arm-r',
                    'forearm-l', 'forearm-r', 'hand-l', 'hand-r',
                    'thigh-l', 'thigh-r', 'knee-l', 'knee-r',
                    'shin-l', 'shin-r'):
        alpha = np.asarray(img.getchannel('A'))
        if alpha.max() == 0:
            # Completely transparent - add a small opaque dot at pivot
            draw = ImageDraw.Draw(img)
            w, h = img.size
            # We don't have pivot here, but we can approximate center
            cx, cy = w // 2, h // 2
            r = max(1, min(w, h) // 4)
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 255))
            print(f'  WARNING: {out_name} was empty, added pivot marker')
    img.save(out_path, 'PNG')
    print(f'  Created: {out_name} ({img.width}x{img.height})')
    return out_path


def split_vertical(
    img: Image.Image,
    pivot_x: float,
    pivot_y: float,
    split_fraction: float,
    keep_top: bool,
) -> tuple[Image.Image, tuple[float, float]]:
    w, h = img.size
    pivot_px = pivot_x * w
    pivot_py = pivot_y * h
    cut_y = int(round(split_fraction * h))
    cut_y = max(1, min(h - 1, cut_y))
    if keep_top:
        cropped = img.crop((0, 0, w, cut_y))
        new_h = cut_y
        new_pivot_y = pivot_py / new_h if new_h > 0 else 0.5
    else:
        cropped = img.crop((0, cut_y, w, h))
        new_h = h - cut_y
        new_pivot_y = (pivot_py - cut_y) / new_h if new_h > 0 else 0.5
    new_pivot_x = pivot_px / w
    return cropped, (new_pivot_x, new_pivot_y)


def split_horizontal(
    img: Image.Image,
    pivot_x: float,
    pivot_y: float,
    split_fraction: float,
    keep_left: bool,
) -> tuple[Image.Image, tuple[float, float]]:
    w, h = img.size
    pivot_px = pivot_x * w
    pivot_py = pivot_y * h
    cut_x = int(round(split_fraction * w))
    cut_x = max(1, min(w - 1, cut_x))
    if keep_left:
        cropped = img.crop((0, 0, cut_x, h))
        new_w = cut_x
        new_pivot_x = pivot_px / new_w if new_w > 0 else 0.5
    else:
        cropped = img.crop((cut_x, 0, w, h))
        new_w = w - cut_x
        new_pivot_x = (pivot_px - cut_x) / new_w if new_w > 0 else 0.5
    new_pivot_y = pivot_py / h
    return cropped, (new_pivot_x, new_pivot_y)


def create_face_patch(
    head_img: Image.Image,
    head_meta: PartMeta,
    mode: str,
    char_key: str,
) -> Image.Image:
    """Создаёт прозрачную накладку лица (глаза, рот) размера головы."""
    w, h = head_img.size
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))

    offset_x, offset_y = HEAD_ORIGIN[char_key]
    polys = FACE_POLYGONS[char_key]

    if mode == 'eyes':
        left_eye = transform_polygon(polys['left_eye'], offset_x, offset_y)
        right_eye = transform_polygon(polys['right_eye'], offset_x, offset_y)

        for eye in (left_eye, right_eye):
            eye_mask = Image.new('L', (w, h), 0)
            ImageDraw.Draw(eye_mask).polygon(eye, fill=255)
            eye_mask = eye_mask.filter(ImageFilter.GaussianBlur(radius=1))
            canvas.paste(head_img, (0, 0), eye_mask)

    elif mode == 'mouth-closed':
        mouth = transform_polygon(polys['mouth'], offset_x, offset_y)
        mouth_mask = Image.new('L', (w, h), 0)
        ImageDraw.Draw(mouth_mask).polygon(mouth, fill=255)
        mouth_mask = mouth_mask.filter(ImageFilter.GaussianBlur(radius=1))
        canvas.paste(head_img, (0, 0), mouth_mask)

    return canvas


def create_expression(
    head_img: Image.Image,
    head_meta: PartMeta,
    expr_type: str,
    char_key: str,
) -> Image.Image:
    """Создаёт выражение лица (surprise, sad, displeased) процедурно."""
    w, h = head_img.size
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, 'RGBA')

    offset_x, offset_y = HEAD_ORIGIN[char_key]
    polys = FACE_POLYGONS[char_key]
    mouth_center_sc = polys['mouth_center']
    mouth_center = (mouth_center_sc[0] - offset_x, mouth_center_sc[1] - offset_y)

    left_eye_sc = polys['left_eye']
    right_eye_sc = polys['right_eye']
    left_eye = transform_polygon(left_eye_sc, offset_x, offset_y)
    right_eye = transform_polygon(right_eye_sc, offset_x, offset_y)

    if char_key == 'miron':
        brow_color = (94, 62, 43, 210)
        mouth_color = (102, 38, 43, 255)
    else:
        brow_color = (94, 62, 43, 210)
        mouth_color = (100, 38, 45, 255)

    if expr_type == 'surprise':
        for eye in (left_eye, right_eye):
            xs = [p[0] for p in eye]
            ys = [p[1] for p in eye]
            brow_y = min(ys) - 8
            draw.ellipse(
                [min(xs) - 5, brow_y - 6, max(xs) + 5, brow_y + 2],
                outline=brow_color[:3], width=2
            )
        cx, cy = mouth_center
        draw.ellipse(
            [cx - 12, cy - 10, cx + 12, cy + 10],
            outline=mouth_color[:3], width=3
        )

    elif expr_type == 'sad':
        for eye in (left_eye, right_eye):
            xs = [p[0] for p in eye]
            ys = [p[1] for p in eye]
            inner_x = min(xs) if eye == left_eye else max(xs)
            brow_y = min(ys) - 4
            draw.line(
                [inner_x, brow_y, inner_x + 15 if eye == left_eye else inner_x - 15, brow_y - 3],
                fill=brow_color[:3], width=2
            )
        cx, cy = mouth_center
        draw.arc(
            [cx - 10, cy - 2, cx + 10, cy + 8],
            start=180, end=360, fill=mouth_color[:3], width=2
        )

    elif expr_type == 'displeased':
        for eye in (left_eye, right_eye):
            xs = [p[0] for p in eye]
            ys = [p[1] for p in eye]
            brow_y = min(ys) - 2
            draw.line(
                [min(xs) - 5, brow_y, max(xs) + 5, brow_y],
                fill=brow_color[:3], width=2
            )
        cx, cy = mouth_center
        draw.line(
            [cx - 8, cy, cx + 8, cy],
            fill=mouth_color[:3], width=2
        )

    return canvas


def process_miron(manifest: dict):
    print('\n=== MIRON ===')
    parts = get_character_parts(manifest, 'miron')

    torso = load_part(parts['torso'])
    head = load_part(parts['head'])
    neck = load_part(parts['neck'])
    arm_l_upper = load_part(parts['arm-l-upper'])
    arm_l_lower = load_part(parts['arm-l-lower'])
    arm_r_upper = load_part(parts['arm-r-upper'])
    arm_r_lower = load_part(parts['arm-r-lower'])
    leg_l = load_part(parts['leg-l'])
    leg_l_lower = load_part(parts['leg-l-lower'])
    leg_l_foot = load_part(parts['leg-l-foot'])
    leg_r = load_part(parts['leg-r'])
    leg_r_lower = load_part(parts['leg-r-lower'])
    leg_r_foot = load_part(parts['leg-r-foot'])

    print('  Splitting LEFT ARM...')
    shoulder_l, _ = split_vertical(arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y, 0.30, True)
    upper_arm_l, _ = split_vertical(arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y, 0.30, False)
    save_part(shoulder_l, 'miron', 'shoulder-l')
    save_part(upper_arm_l, 'miron', 'upper-arm-l')

    forearm_l, _ = split_horizontal(arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y, 0.15, True)
    hand_l, _ = split_horizontal(arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y, 0.15, False)
    save_part(forearm_l, 'miron', 'forearm-l')
    save_part(hand_l, 'miron', 'hand-l')

    print('  Splitting RIGHT ARM...')
    shoulder_r, _ = split_vertical(arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y, 0.30, True)
    upper_arm_r, _ = split_vertical(arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y, 0.30, False)
    save_part(shoulder_r, 'miron', 'shoulder-r')
    save_part(upper_arm_r, 'miron', 'upper-arm-r')

    forearm_r, _ = split_horizontal(arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y, 0.85, False)
    hand_r, _ = split_horizontal(arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y, 0.85, True)
    save_part(forearm_r, 'miron', 'forearm-r')
    save_part(hand_r, 'miron', 'hand-r')

    print('  Splitting LEFT LEG...')
    thigh_l, _ = split_vertical(leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y, 0.45, True)
    knee_l, _ = split_vertical(leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y, 0.45, False)
    save_part(thigh_l, 'miron', 'thigh-l')
    save_part(knee_l, 'miron', 'knee-l')

    shin_l, _ = split_vertical(leg_l_lower, parts['leg-l-lower'].pivot_x, parts['leg-l-lower'].pivot_y, 0.65, True)
    save_part(shin_l, 'miron', 'shin-l')

    print('  Splitting RIGHT LEG...')
    thigh_r, _ = split_vertical(leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y, 0.45, True)
    knee_r, _ = split_vertical(leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y, 0.45, False)
    save_part(thigh_r, 'miron', 'thigh-r')
    save_part(knee_r, 'miron', 'knee-r')

    shin_r, _ = split_vertical(leg_r_lower, parts['leg-r-lower'].pivot_x, parts['leg-r-lower'].pivot_y, 0.65, True)
    save_part(shin_r, 'miron', 'shin-r')

    print('  Extracting FACE regions...')
    head_meta = parts['head']

    eyes_open = create_face_patch(head, head_meta, 'eyes', 'miron')
    save_part(eyes_open, 'miron', 'eyes-open')

    mouth_closed = create_face_patch(head, head_meta, 'mouth-closed', 'miron')
    save_part(mouth_closed, 'miron', 'mouth-closed')

    expression_surprise = create_expression(head, head_meta, 'surprise', 'miron')
    save_part(expression_surprise, 'miron', 'expression-surprise')

    expression_sad = create_expression(head, head_meta, 'sad', 'miron')
    save_part(expression_sad, 'miron', 'expression-sad')

    expression_displeased = create_expression(head, head_meta, 'displeased', 'miron')
    save_part(expression_displeased, 'miron', 'expression-displeased')

    print('  Miron splitting done.')


def process_gera(manifest: dict):
    print('\n=== GERA ===')
    parts = get_character_parts(manifest, 'gera')

    torso = load_part(parts['torso'])
    head = load_part(parts['head'])
    neck = load_part(parts['neck'])
    arm_l_upper = load_part(parts['arm-l-upper'])
    arm_l_lower = load_part(parts['arm-l-lower'])
    arm_r_upper = load_part(parts['arm-r-upper'])
    arm_r_lower = load_part(parts['arm-r-lower'])
    leg_l = load_part(parts['leg-l'])
    leg_l_lower = load_part(parts['leg-l-lower'])
    leg_l_foot = load_part(parts['leg-l-foot'])
    leg_r = load_part(parts['leg-r'])
    leg_r_lower = load_part(parts['leg-r-lower'])
    leg_r_foot = load_part(parts['leg-r-foot'])

    # Gera-specific split fractions (arms are smaller)
    # arm-l-upper: 52x72, pivot_y=0.361 -> shoulder top 40%
    # arm-l-lower: 91x34, pivot_x=0.088 -> forearm left 20%
    # arm-r-upper: 39x61, pivot_y=0.328 -> shoulder top 40%
    # arm-r-lower: 150x52, pivot_x=0.827 -> forearm right 20% (split at 0.80)

    print('  Splitting LEFT ARM...')
    shoulder_l, _ = split_vertical(arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y, 0.40, True)
    upper_arm_l, _ = split_vertical(arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y, 0.40, False)
    save_part(shoulder_l, 'gera', 'shoulder-l')
    save_part(upper_arm_l, 'gera', 'upper-arm-l')

    forearm_l, _ = split_horizontal(arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y, 0.20, True)
    hand_l, _ = split_horizontal(arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y, 0.20, False)
    save_part(forearm_l, 'gera', 'forearm-l')
    save_part(hand_l, 'gera', 'hand-l')

    print('  Splitting RIGHT ARM...')
    shoulder_r, _ = split_vertical(arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y, 0.40, True)
    upper_arm_r, _ = split_vertical(arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y, 0.40, False)
    save_part(shoulder_r, 'gera', 'shoulder-r')
    save_part(upper_arm_r, 'gera', 'upper-arm-r')

    forearm_r, _ = split_horizontal(arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y, 0.80, False)
    hand_r, _ = split_horizontal(arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y, 0.80, True)
    save_part(forearm_r, 'gera', 'forearm-r')
    save_part(hand_r, 'gera', 'hand-r')

    print('  Splitting LEFT LEG...')
    thigh_l, _ = split_vertical(leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y, 0.45, True)
    knee_l, _ = split_vertical(leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y, 0.45, False)
    save_part(thigh_l, 'gera', 'thigh-l')
    save_part(knee_l, 'gera', 'knee-l')

    shin_l, _ = split_vertical(leg_l_lower, parts['leg-l-lower'].pivot_x, parts['leg-l-lower'].pivot_y, 0.65, True)
    save_part(shin_l, 'gera', 'shin-l')

    print('  Splitting RIGHT LEG...')
    thigh_r, _ = split_vertical(leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y, 0.45, True)
    knee_r, _ = split_vertical(leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y, 0.45, False)
    save_part(thigh_r, 'gera', 'thigh-r')
    save_part(knee_r, 'gera', 'knee-r')

    shin_r, _ = split_vertical(leg_r_lower, parts['leg-r-lower'].pivot_x, parts['leg-r-lower'].pivot_y, 0.65, True)
    save_part(shin_r, 'gera', 'shin-r')

    print('  Extracting FACE regions...')
    head_meta = parts['head']

    eyes_open = create_face_patch(head, head_meta, 'eyes', 'gera')
    save_part(eyes_open, 'gera', 'eyes-open')

    mouth_closed = create_face_patch(head, head_meta, 'mouth-closed', 'gera')
    save_part(mouth_closed, 'gera', 'mouth-closed')

    expression_surprise = create_expression(head, head_meta, 'surprise', 'gera')
    save_part(expression_surprise, 'gera', 'expression-surprise')

    expression_sad = create_expression(head, head_meta, 'sad', 'gera')
    save_part(expression_sad, 'gera', 'expression-sad')

    expression_displeased = create_expression(head, head_meta, 'displeased', 'gera')
    save_part(expression_displeased, 'gera', 'expression-displeased')

    print('  Gera splitting done.')


def main():
    manifest = load_manifest()
    process_miron(manifest)
    process_gera(manifest)
    print('\n=== All splitting complete ===')
    print('New parts created in:', PARTS_DIR)
    print('Next: run verification script to check quality.')


if __name__ == '__main__':
    main()