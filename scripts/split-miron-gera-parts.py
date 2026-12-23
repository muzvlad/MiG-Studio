#!/usr/bin/env python3
"""Разбиение существующих частей Мирона и Геры на более мелкие элементы по SPEC 045.

Использует уже подготовленные части из SPEC 037 (manifest.json) и метаданные пивот-точек,
чтобы вырезать肩膀, предплечья, кисти, бедра, колени, голени, стопы.
Не требует повторного запуска сегментации/инпейнтинга.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import numpy as np
from PIL import Image, ImageDraw


ART_ROOT = Path(__file__).resolve().parents[1] / 'docs' / 'art' / 'characters' / 'miron-gera'
PARTS_DIR = ART_ROOT / 'parts'
MANIFEST_PATH = ART_ROOT / 'manifest.json'


@dataclass
class PartMeta:
    id: str
    path: Path
    width: int
    height: int
    pivot_x: float  # 0..1 relative to part width
    pivot_y: float  # 0..1 relative to part height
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


def get_bone_hierarchy(manifest: dict, char_key: str) -> dict[str, dict]:
    char = next(c for c in manifest['characters'] if c['characterId'] == char_key)
    bones = {}
    for b in char['bones']:
        bones[b['id']] = {
            'name': b['name'],
            'parent': b['parentId'],
            'offset_x': b['offsetX'],
            'offset_y': b['offsetY'],
        }
    return bones


def load_part(meta: PartMeta) -> Image.Image:
    img = Image.open(meta.path).convert('RGBA')
    if img.size != (meta.width, meta.height):
        print(f'  WARNING: {meta.id} size mismatch: manifest {meta.width}x{meta.height}, actual {img.size}')
    return img


def save_part(img: Image.Image, char_key: str, part_id: str) -> Path:
    out_name = f'{char_key}-{part_id}.png'
    out_path = PARTS_DIR / out_name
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
    """Разрезает часть по вертикали (по Y).

    Args:
        img: исходная часть
        pivot_x, pivot_y: пивот в относительных координатах 0..1
        split_fraction: доля от ВЫСОТЫ (0..1), где резать (0 = верх, 1 = низ)
        keep_top: True = оставить верхнюю часть (y=0..cut_y), False = нижнюю (y=cut_y..h)

    Returns:
        (new_image, new_pivot_relative)
    """
    w, h = img.size
    pivot_px = pivot_x * w
    pivot_py = pivot_y * h

    # Линия разреза в абсолютных координатах от верха
    cut_y = int(round(split_fraction * h))
    cut_y = max(1, min(h - 1, cut_y))  # clamp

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
    """Разрезает часть по горизонтали (по X)."""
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
    char_def: dict,
) -> Image.Image:
    """Создаёт прозрачную накладку лица (глаза, рот) размера головы."""
    w, h = head_img.size
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, 'RGBA')

    if mode == 'eyes':
        left_eye = char_def['faceLandmarks']['eyes'][0]
        right_eye = char_def['faceLandmarks']['eyes'][1]

        for eye in (left_eye, right_eye):
            eye_mask = Image.new('L', (w, h), 0)
            ImageDraw.Draw(eye_mask).polygon(eye, fill=255)
            canvas.paste(head_img, (0, 0), eye_mask)

    elif mode == 'mouth-closed':
        mouth = char_def['faceLandmarks']['mouth']
        mouth_mask = Image.new('L', (w, h), 0)
        ImageDraw.Draw(mouth_mask).polygon(mouth, fill=255)
        canvas.paste(head_img, (0, 0), mouth_mask)

    return canvas


def create_expression(
    head_img: Image.Image,
    head_meta: PartMeta,
    expr_type: str,
    char_def: dict,
) -> Image.Image:
    """Создаёт выражение лица (surprise, sad, displeased) процедурно."""
    w, h = head_img.size
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, 'RGBA')

    left_eye = char_def['faceLandmarks']['eyes'][0]
    right_eye = char_def['faceLandmarks']['eyes'][1]
    mouth_center = char_def['faceLandmarks']['mouthCenter']

    # Цвета
    if char_def['characterId'] == 'miron':
        eye_color = (75, 52, 40, 255)
        mouth_color = (102, 38, 43, 255)
        brow_color = (94, 62, 43, 210)
    else:
        eye_color = (76, 56, 45, 255)
        mouth_color = (100, 38, 45, 255)
        brow_color = (94, 62, 43, 210)

    if expr_type == 'surprise':
        # Поднятые брови, широко открытый рот (овал)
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
        # Опущенные брови (внутренние углы вверх), рот вниз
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
        # Хмурые брови (обе опущены), сжатые губы (линия)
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


def extract_face_region(
    head_img: Image.Image,
    head_meta: PartMeta,
    region_bbox: tuple[int, int, int, int],  # x, y, w, h в координатах головы
    new_part_id: str,
    char_key: str,
) -> tuple[Image.Image, tuple[float, float]]:
    """Вырезает область лица (глаза, рот, брови) как отдельный прозрачный ассет
    того же размера, что и голова, с пивотом в том же месте."""
    x, y, w, h = region_bbox
    # Создаём пустой холст размера головы
    canvas = Image.new('RGBA', head_img.size, (0, 0, 0, 0))
    # Копируем только нужную область
    region = head_img.crop((x, y, x + w, y + h))
    canvas.paste(region, (x, y), region)
    # Пивот тот же, что у головы
    new_pivot = (head_meta.pivot_x, head_meta.pivot_y)
    return canvas, new_pivot


def process_miron(manifest: dict):
    print('\n=== MIRON ===')
    parts = get_character_parts(manifest, 'miron')
    bones = get_bone_hierarchy(manifest, 'miron')

    # Загружаем базовые части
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

    # === ARMS: split upper into shoulder + upper_arm ===
    # Плечо — верхняя часть upper arm (около 30-35% от пивота вверх)
    # Предплечье — остаток upper arm + lower arm (нужно аккуратно)
    # Кисть — конец lower arm

    # Для Мирона: arm-l-upper пивот (0.298, 0.379) — пивот в верхней трети
    # arm-l-lower пивот (0.023, 0.455) — пивот ближе к левому краю (локоть)

    print('  Splitting LEFT ARM...')
    # Левая рука: upper -> shoulder + upper_arm
    # arm-l-upper: h=87, pivot_y=0.379 -> shoulder top 30%
    shoulder_l, pivot_shoulder_l = split_vertical(
        arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y,
        split_fraction=0.30,
        keep_top=True,
    )
    upper_arm_l, pivot_upper_arm_l = split_vertical(
        arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y,
        split_fraction=0.30,
        keep_top=False,
    )
    save_part(shoulder_l, 'miron', 'shoulder-l')
    save_part(upper_arm_l, 'miron', 'upper-arm-l')

    # lower -> forearm + hand
    # arm-l-lower: w=172, pivot_x=0.023 (elbow at left) -> split at 15% from left
    forearm_l, pivot_forearm_l = split_horizontal(
        arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y,
        split_fraction=0.15,
        keep_left=True,
    )
    hand_l, pivot_hand_l = split_horizontal(
        arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y,
        split_fraction=0.15,
        keep_left=False,
    )
    save_part(forearm_l, 'miron', 'forearm-l')
    save_part(hand_l, 'miron', 'hand-l')

    print('  Splitting RIGHT ARM...')
    # Правая рука: arm-r-upper h=79, pivot_y=0.329 -> shoulder top 30%
    shoulder_r, pivot_shoulder_r = split_vertical(
        arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y,
        split_fraction=0.30,
        keep_top=True,
    )
    upper_arm_r, pivot_upper_arm_r = split_vertical(
        arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y,
        split_fraction=0.30,
        keep_top=False,
    )
    save_part(shoulder_r, 'miron', 'shoulder-r')
    save_part(upper_arm_r, 'miron', 'upper-arm-r')

    # arm-r-lower: w=159, pivot_x=0.943 (elbow at right) -> split at 85% from left (15% from right)
    forearm_r, pivot_forearm_r = split_horizontal(
        arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y,
        split_fraction=0.85,
        keep_left=False,
    )
    hand_r, pivot_hand_r = split_horizontal(
        arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y,
        split_fraction=0.85,
        keep_left=True,
    )
    save_part(forearm_r, 'miron', 'forearm-r')
    save_part(hand_r, 'miron', 'hand-r')

    # === LEGS: split leg into thigh + knee, lower into shin + foot ===
    print('  Splitting LEFT LEG...')
    # leg-l: h=116, pivot_y=0.172 -> thigh top 45%
    thigh_l, pivot_thigh_l = split_vertical(
        leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y,
        split_fraction=0.45,
        keep_top=True,
    )
    knee_l, pivot_knee_l = split_vertical(
        leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y,
        split_fraction=0.45,
        keep_top=False,
    )
    save_part(thigh_l, 'miron', 'thigh-l')
    save_part(knee_l, 'miron', 'knee-l')

    # leg-l-lower: h=110, pivot_y=0.145 (knee at top) -> shin top 65%
    shin_l, pivot_shin_l = split_vertical(
        leg_l_lower, parts['leg-l-lower'].pivot_x, parts['leg-l-lower'].pivot_y,
        split_fraction=0.65,
        keep_top=True,
    )
    save_part(shin_l, 'miron', 'shin-l')

    print('  Splitting RIGHT LEG...')
    thigh_r, pivot_thigh_r = split_vertical(
        leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y,
        split_fraction=0.45,
        keep_top=True,
    )
    knee_r, pivot_knee_r = split_vertical(
        leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y,
        split_fraction=0.45,
        keep_top=False,
    )
    save_part(thigh_r, 'miron', 'thigh-r')
    save_part(knee_r, 'miron', 'knee-r')

    shin_r, pivot_shin_r = split_vertical(
        leg_r_lower, parts['leg-r-lower'].pivot_x, parts['leg-r-lower'].pivot_y,
        split_fraction=0.65,
        keep_top=True,
    )
    save_part(shin_r, 'miron', 'shin-r')

    # === FACE: extract eyes-open, mouth-closed, add expressions ===
    print('  Extracting FACE regions...')
    head_meta = parts['head']

    # Глаза открыты — копия головы с альфой только в области глаз
    # Используем landmarks из manifest
    char = next(c for c in manifest['characters'] if c['characterId'] == 'miron')
    left_eye = char['faceLandmarks']['eyes'][0]
    right_eye = char['faceLandmarks']['eyes'][1]
    mouth = char['faceLandmarks']['mouth']

    # Вычисляем bounding box для глаз
    all_eye_points = left_eye + right_eye
    eye_xs = [p[0] for p in all_eye_points]
    eye_ys = [p[1] for p in all_eye_points]
    eye_left = min(eye_xs) - 10
    eye_right = max(eye_xs) + 10
    eye_top = min(eye_ys) - 10
    eye_bottom = max(eye_ys) + 10

    # Извлекаем глаза открыты — создаём маску глаз и копируем пиксели головы туда
    eyes_open = create_face_patch(head, head_meta, 'eyes', char)
    save_part(eyes_open, 'miron', 'eyes-open')

    # Рот закрыт (нейтральный) — область рта
    mouth_closed = create_face_patch(head, head_meta, 'mouth-closed', char)
    save_part(mouth_closed, 'miron', 'mouth-closed')

    # Выражения: surprise, sad, displeased — рисуем процедурно
    expression_surprise = create_expression(head, head_meta, 'surprise', char)
    save_part(expression_surprise, 'miron', 'expression-surprise')

    expression_sad = create_expression(head, head_meta, 'sad', char)
    save_part(expression_sad, 'miron', 'expression-sad')

    expression_displeased = create_expression(head, head_meta, 'displeased', char)
    save_part(expression_displeased, 'miron', 'expression-displeased')

    print('  Miron splitting done.')


def process_gera(manifest: dict):
    print('\n=== GERA ===')
    parts = get_character_parts(manifest, 'gera')
    bones = get_bone_hierarchy(manifest, 'gera')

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
    # arm-l-upper: need to check actual dimensions
    shoulder_l, _ = split_vertical(
        arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y,
        split_fraction=0.30, keep_top=True,
    )
    upper_arm_l, _ = split_vertical(
        arm_l_upper, parts['arm-l-upper'].pivot_x, parts['arm-l-upper'].pivot_y,
        split_fraction=0.30, keep_top=False,
    )
    save_part(shoulder_l, 'gera', 'shoulder-l')
    save_part(upper_arm_l, 'gera', 'upper-arm-l')

    # arm-l-lower: pivot_x=0.088 (elbow at left) -> split at 15% from left
    forearm_l, _ = split_horizontal(
        arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y,
        split_fraction=0.15, keep_left=True,
    )
    hand_l, _ = split_horizontal(
        arm_l_lower, parts['arm-l-lower'].pivot_x, parts['arm-l-lower'].pivot_y,
        split_fraction=0.15, keep_left=False,
    )
    save_part(forearm_l, 'gera', 'forearm-l')
    save_part(hand_l, 'gera', 'hand-l')

    print('  Splitting RIGHT ARM...')
    shoulder_r, _ = split_vertical(
        arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y,
        split_fraction=0.30, keep_top=True,
    )
    upper_arm_r, _ = split_vertical(
        arm_r_upper, parts['arm-r-upper'].pivot_x, parts['arm-r-upper'].pivot_y,
        split_fraction=0.30, keep_top=False,
    )
    save_part(shoulder_r, 'gera', 'shoulder-r')
    save_part(upper_arm_r, 'gera', 'upper-arm-r')

    # arm-r-lower: pivot_x=0.827 (elbow at right) -> split at 85% from left
    forearm_r, _ = split_horizontal(
        arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y,
        split_fraction=0.85, keep_left=False,
    )
    hand_r, _ = split_horizontal(
        arm_r_lower, parts['arm-r-lower'].pivot_x, parts['arm-r-lower'].pivot_y,
        split_fraction=0.85, keep_left=True,
    )
    save_part(forearm_r, 'gera', 'forearm-r')
    save_part(hand_r, 'gera', 'hand-r')

    print('  Splitting LEFT LEG...')
    thigh_l, _ = split_vertical(
        leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y,
        split_fraction=0.45, keep_top=True,
    )
    knee_l, _ = split_vertical(
        leg_l, parts['leg-l'].pivot_x, parts['leg-l'].pivot_y,
        split_fraction=0.45, keep_top=False,
    )
    save_part(thigh_l, 'gera', 'thigh-l')
    save_part(knee_l, 'gera', 'knee-l')

    shin_l, _ = split_vertical(
        leg_l_lower, parts['leg-l-lower'].pivot_x, parts['leg-l-lower'].pivot_y,
        split_fraction=0.65, keep_top=True,
    )
    save_part(shin_l, 'gera', 'shin-l')

    print('  Splitting RIGHT LEG...')
    thigh_r, _ = split_vertical(
        leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y,
        split_fraction=0.45, keep_top=True,
    )
    knee_r, _ = split_vertical(
        leg_r, parts['leg-r'].pivot_x, parts['leg-r'].pivot_y,
        split_fraction=0.45, keep_top=False,
    )
    save_part(thigh_r, 'gera', 'thigh-r')
    save_part(knee_r, 'gera', 'knee-r')

    shin_r, _ = split_vertical(
        leg_r_lower, parts['leg-r-lower'].pivot_x, parts['leg-r-lower'].pivot_y,
        split_fraction=0.65, keep_top=True,
    )
    save_part(shin_r, 'gera', 'shin-r')

    # === FACE ===
    print('  Extracting FACE regions...')
    head_meta = parts['head']
    char = next(c for c in manifest['characters'] if c['characterId'] == 'gera')

    eyes_open = create_face_patch(head, head_meta, 'eyes', char)
    save_part(eyes_open, 'gera', 'eyes-open')

    mouth_closed = create_face_patch(head, head_meta, 'mouth-closed', char)
    save_part(mouth_closed, 'gera', 'mouth-closed')

    expression_surprise = create_expression(head, head_meta, 'surprise', char)
    save_part(expression_surprise, 'gera', 'expression-surprise')

    expression_sad = create_expression(head, head_meta, 'sad', char)
    save_part(expression_sad, 'gera', 'expression-sad')

    expression_displeased = create_expression(head, head_meta, 'displeased', char)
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