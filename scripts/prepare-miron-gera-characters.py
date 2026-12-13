#!/usr/bin/env python3
"""Подготовка анимационных частей Мирона и Геры из утверждённого референса.

Скрипт не меняет исходный JPEG. Локальная модель U^2-Net отделяет крупные
планы персонажей, после чего ручные маски уточняют контуры частей. Перекрещённые
руки восстанавливаются на торсе локальным inpaint, а мимика готовится отдельными
прозрачными накладками.

Результат воспроизводим: скрипт проверяет SHA-256 исходника и записывает
manifest с размерами, pivot, костями и путями всех производных материалов.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REFERENCE_SHA256 = 'b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54'
REFERENCE_RELATIVE_PATH = Path('docs/references/miron-gera-reference.jpg')
OUTPUT_RELATIVE_ROOT = Path('docs/art/characters/miron-gera')
PART_WIDTH_RATIO = 0.42

Point = tuple[int, int]
Polygon = Sequence[Point]


@dataclass(frozen=True)
class PartDefinition:
    """Описание одной вырезаемой части."""

    name: str
    polygon: Polygon
    pivot: Point


@dataclass(frozen=True)
class BoneDefinition:
    """Опорная точка кости в координатах крупного плана."""

    id: str
    name: str
    parent: str | None
    pivot: Point


@dataclass(frozen=True)
class BlinkEyeDefinition:
    """Глаз, который закрывается отдельной анимационной накладкой."""

    center: Point
    axes: tuple[int, int]
    lid_center_y: int


@dataclass(frozen=True)
class CharacterDefinition:
    """Координаты частей одного персонажа в крупном плане референса."""

    key: str
    display_name: str
    source_crop: tuple[int, int, int, int]
    height_cm: int
    body_pivot: Point
    head: PartDefinition
    torso: PartDefinition
    arm_l_upper: PartDefinition
    arm_l_lower: PartDefinition
    arm_r_upper: PartDefinition
    arm_r_lower: PartDefinition
    leg_l: PartDefinition
    leg_r: PartDefinition
    bones: tuple[BoneDefinition, ...]
    eyes: tuple[Polygon, Polygon]
    blink_eyes: tuple[BlinkEyeDefinition, BlinkEyeDefinition]
    mouth: Polygon
    mouth_center: Point
    mouth_open_center: Point
    mouth_open_axes: tuple[int, int]
    mouth_open_angle: float
    mouth_curve: tuple[Point, Point, Point]
    question_brow: tuple[Point, Point, Point]
    eye_color: tuple[int, int, int]
    mouth_color: tuple[int, int, int]
    skin_color: tuple[int, int, int]
    shirt_color: tuple[int, int, int]
    torso_texture_rect: tuple[int, int, int, int]
    arm_clear_rect: tuple[int, int, int, int]
    emblem_rect: tuple[int, int, int, int] | None

    @property
    def canvas_size(self) -> tuple[int, int]:
        """Размер холста персонажа в пикселях."""
        left, top, right, bottom = self.source_crop
        return right - left, bottom - top

    @property
    def arm_masks(self) -> tuple[Polygon, ...]:
        """Маски обеих рук для восстановления торса."""
        return (
            self.arm_l_upper.polygon,
            self.arm_l_lower.polygon,
            self.arm_r_upper.polygon,
            self.arm_r_lower.polygon,
        )


MIRON = CharacterDefinition(
    key='miron',
    display_name='Мирон',
    source_crop=(0, 0, 330, 750),
    height_cm=124,
    body_pivot=(165, 390),
    head=PartDefinition(
        'head',
        [
            (105, 0), (120, 0), (235, 0), (255, 15), (270, 45), (266, 95),
            (250, 135), (225, 165), (205, 178), (158, 178), (132, 155),
            (110, 125), (98, 80),
        ],
        (176, 174),
    ),
    torso=PartDefinition(
        'torso',
        [
            (58, 173), (95, 157), (140, 157), (178, 170), (208, 178),
            (232, 200), (239, 260), (234, 330), (235, 377), (250, 410),
            (258, 500), (249, 555), (205, 560), (160, 548), (112, 555),
            (54, 544), (64, 480), (75, 416), (80, 375), (70, 318),
            (58, 250),
        ],
        (165, 382),
    ),
    arm_l_upper=PartDefinition(
        'arm-l-upper',
        [(38, 226), (66, 228), (92, 245), (96, 261), (82, 276), (62, 269), (44, 247)],
        (58, 239),
    ),
    arm_l_lower=PartDefinition(
        'arm-l-lower',
        [
            (87, 249), (125, 252), (165, 252), (205, 248), (242, 240),
            (258, 247), (258, 264), (238, 275), (195, 279), (151, 283),
            (111, 282), (91, 269),
        ],
        (91, 260),
    ),
    arm_r_upper=PartDefinition(
        'arm-r-upper',
        [(220, 228), (242, 231), (262, 243), (268, 261), (256, 279), (236, 268), (223, 250)],
        (241, 247),
    ),
    arm_r_lower=PartDefinition(
        'arm-r-lower',
        [
            (91, 263), (123, 271), (158, 277), (199, 280), (238, 275),
            (249, 290), (239, 308), (210, 316), (174, 313), (139, 304),
            (108, 290), (91, 280),
        ],
        (241, 275),
    ),
    leg_l=PartDefinition(
        'leg-l',
        [
            (82, 500), (159, 500), (156, 560), (137, 602), (121, 640),
            (119, 677), (141, 750), (18, 750), (34, 680), (58, 620), (72, 557),
        ],
        (116, 520),
    ),
    leg_r=PartDefinition(
        'leg-r',
        [
            (153, 500), (235, 500), (220, 555), (204, 610), (220, 665),
            (271, 750), (148, 750), (174, 680), (175, 640), (158, 585),
        ],
        (195, 520),
    ),
    bones=(
        BoneDefinition('body', 'Корпус', None, (165, 390)),
        BoneDefinition('head', 'Голова', 'body', (176, 174)),
        BoneDefinition('arm-l-upper', 'Левое плечо', 'body', (58, 239)),
        BoneDefinition('arm-l-lower', 'Левый локоть', 'arm-l-upper', (91, 260)),
        BoneDefinition('arm-r-upper', 'Правое плечо', 'body', (241, 247)),
        BoneDefinition('arm-r-lower', 'Правый локоть', 'arm-r-upper', (241, 275)),
        BoneDefinition('leg-l', 'Левое бедро', 'body', (116, 520)),
        BoneDefinition('leg-r', 'Правое бедро', 'body', (195, 520)),
    ),
    eyes=(
        [(162, 87), (199, 88), (200, 105), (163, 103)],
        [(204, 108), (242, 110), (242, 128), (207, 126)],
    ),
    blink_eyes=(
        BlinkEyeDefinition((181, 96), (19, 10), 96),
        BlinkEyeDefinition((223, 113), (20, 11), 113),
    ),
    mouth=[(174, 128), (191, 131), (211, 140), (208, 146), (180, 143), (173, 134)],
    mouth_center=(192, 136),
    mouth_open_center=(190, 136),
    mouth_open_axes=(8, 5),
    mouth_open_angle=35,
    mouth_curve=((167, 123), (185, 140), (211, 145)),
    question_brow=((209, 101), (225, 93), (241, 99)),
    eye_color=(75, 52, 40),
    mouth_color=(102, 38, 43),
    skin_color=(226, 154, 116),
    shirt_color=(214, 24, 34),
    torso_texture_rect=(120, 330, 220, 380),
    arm_clear_rect=(34, 218, 270, 382),
    emblem_rect=(145, 195, 190, 245),
)

GERA = CharacterDefinition(
    key='gera',
    display_name='Гера',
    source_crop=(680, 70, 950, 730),
    height_cm=100,
    body_pivot=(116, 380),
    head=PartDefinition(
        'head',
        [
            (55, 0), (165, 0), (195, 15), (208, 55), (205, 105),
            (190, 150), (170, 184), (150, 207), (105, 210), (78, 193),
            (48, 165), (27, 125), (18, 70),
        ],
        (116, 202),
    ),
    torso=PartDefinition(
        'torso',
        [
            (26, 205), (62, 193), (105, 195), (150, 200), (190, 213),
            (215, 235), (221, 285), (213, 340), (216, 397), (201, 431),
            (174, 535), (139, 543), (103, 537), (61, 533), (26, 518),
            (34, 450), (43, 398), (45, 350), (34, 285), (20, 238),
        ],
        (116, 394),
    ),
    arm_l_upper=PartDefinition(
        'arm-l-upper',
        [(40, 236), (63, 240), (82, 255), (90, 274), (77, 287), (58, 278), (44, 257)],
        (55, 245),
    ),
    arm_l_lower=PartDefinition(
        'arm-l-lower',
        [
            (72, 270), (100, 268), (130, 265), (145, 255), (165, 251),
            (175, 255), (174, 269), (155, 274), (130, 282), (100, 287),
            (76, 282),
        ],
        (72, 272),
    ),
    arm_r_upper=PartDefinition(
        'arm-r-upper',
        [(156, 224), (176, 229), (190, 244), (195, 261), (184, 276), (169, 266), (158, 247)],
        (168, 242),
    ),
    arm_r_lower=PartDefinition(
        'arm-r-lower',
        [
            (45, 271), (74, 274), (105, 281), (139, 280), (171, 274),
            (190, 281), (193, 299), (181, 314), (156, 321), (121, 322),
            (86, 316), (57, 302), (44, 287),
        ],
        (168, 275),
    ),
    leg_l=PartDefinition(
        'leg-l',
        [
            (54, 495), (125, 495), (123, 548), (104, 583), (90, 618),
            (89, 648), (107, 660), (46, 660), (38, 625), (51, 581), (60, 535),
        ],
        (86, 510),
    ),
    leg_r=PartDefinition(
        'leg-r',
        [
            (116, 495), (181, 495), (171, 548), (157, 584), (169, 621),
            (214, 660), (143, 660), (142, 633), (136, 602), (122, 554),
        ],
        (150, 510),
    ),
    bones=(
        BoneDefinition('body', 'Корпус', None, (116, 380)),
        BoneDefinition('head', 'Голова', 'body', (116, 202)),
        BoneDefinition('arm-l-upper', 'Левое плечо', 'body', (55, 245)),
        BoneDefinition('arm-l-lower', 'Левый локоть', 'arm-l-upper', (72, 272)),
        BoneDefinition('arm-r-upper', 'Правое плечо', 'body', (168, 242)),
        BoneDefinition('arm-r-lower', 'Правый локоть', 'arm-r-upper', (168, 275)),
        BoneDefinition('leg-l', 'Левое бедро', 'body', (86, 510)),
        BoneDefinition('leg-r', 'Правое бедро', 'body', (150, 510)),
    ),
    eyes=(
        [(78, 142), (119, 143), (120, 160), (79, 158)],
        [(126, 151), (157, 153), (158, 170), (128, 168)],
    ),
    blink_eyes=(
        BlinkEyeDefinition((99, 151), (21, 10), 151),
        BlinkEyeDefinition((142, 160), (17, 10), 160),
    ),
    mouth=[(89, 183), (106, 188), (126, 193), (124, 205), (105, 205), (90, 198)],
    mouth_center=(108, 195),
    mouth_open_center=(111, 194),
    mouth_open_axes=(8, 5),
    mouth_open_angle=12,
    mouth_curve=((89, 188), (108, 195), (136, 199)),
    question_brow=((123, 148), (139, 140), (154, 146)),
    eye_color=(76, 56, 45),
    mouth_color=(100, 38, 45),
    skin_color=(232, 158, 119),
    shirt_color=(121, 157, 82),
    torso_texture_rect=(55, 350, 150, 405),
    arm_clear_rect=(14, 212, 201, 412),
    emblem_rect=None,
)

CHARACTERS = (MIRON, GERA)


def parse_args() -> argparse.Namespace:
    """Разбирает параметры запуска."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo-root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--session', default='u2net', help='Модель rembg; по умолчанию u2net.')
    return parser.parse_args()


def polygon_mask(size: tuple[int, int], polygon: Polygon) -> Image.Image:
    """Создаёт маску заданного многоугольника."""
    mask = Image.new('L', size, 0)
    ImageDraw.Draw(mask).polygon(list(polygon), fill=255)
    return mask


def multiply_alpha(image: Image.Image, mask: Image.Image) -> Image.Image:
    """Ограничивает альфа-канал изображения маской."""
    result = image.convert('RGBA')
    alpha = result.getchannel('A')
    result.putalpha(Image.fromarray(np.minimum(np.asarray(alpha), np.asarray(mask))))
    return result


def segment_reference(reference: Image.Image, session: object) -> dict[str, Image.Image]:
    """Выделяет крупные планы персонажей локальной моделью rembg."""
    from rembg import remove

    output: dict[str, Image.Image] = {}
    for character in CHARACTERS:
        crop = reference.crop(character.source_crop)
        result = remove(crop, session=session, alpha_matting=False)
        output[character.key] = result.convert('RGBA')
    return output


def refine_polygon_alpha(
    source: Image.Image,
    segmented: Image.Image,
    polygon: Polygon,
) -> Image.Image:
    """Уточняет контур части вручную заданной областью GrabCut."""
    rgb = np.asarray(source.convert('RGB'))
    initial = np.asarray(segmented.getchannel('A'))
    polygon_array = np.zeros(initial.shape, dtype=np.uint8)
    cv2.fillPoly(polygon_array, [np.asarray(polygon, dtype=np.int32)], 255)

    mask = np.full(initial.shape, cv2.GC_BGD, dtype=np.uint8)
    mask[polygon_array > 0] = cv2.GC_PR_FGD
    mask[(polygon_array > 0) & (initial > 32)] = cv2.GC_FGD
    core = cv2.erode(polygon_array, np.ones((7, 7), dtype=np.uint8))
    mask[core > 0] = cv2.GC_FGD

    cv2.grabCut(
        rgb,
        mask,
        None,
        np.zeros((1, 65), dtype=np.float64),
        np.zeros((1, 65), dtype=np.float64),
        6,
        cv2.GC_INIT_WITH_MASK,
    )
    refined = np.where(
        (mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD),
        255,
        0,
    ).astype(np.uint8)
    refined = cv2.bitwise_and(refined, polygon_array)
    refined = cv2.morphologyEx(refined, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))
    return Image.fromarray(refined, mode='L')


def inpaint_torso(
    source: Image.Image,
    segmented: Image.Image,
    definition: CharacterDefinition,
) -> Image.Image:
    """Убирает перекрещённые руки из торса и восстанавливает ткань футболки."""
    rgb = np.asarray(source.convert('RGB')).copy()
    left, top, right, bottom = definition.arm_clear_rect

    # Полоса перекрещённых рук заменяется чистой тканью. Ручные маски рук
    # оставляют в ней фоновые клинья, которые хорошо видны даже после
    # повторной сборки персонажа, поэтому здесь восстанавливается вся полоса.
    texture_left, texture_top, texture_right, texture_bottom = definition.torso_texture_rect
    texture = rgb[texture_top:texture_bottom, texture_left:texture_right]
    texture = tile_texture(texture, rgb.shape[1], rgb.shape[0])
    band_mask = np.zeros(rgb.shape[:2], dtype=np.uint8)
    band_mask[top:bottom, left:right] = 255
    alpha = cv2.GaussianBlur(band_mask, (17, 17), 0).astype(np.float64) / 255.0
    blended = (
        texture.astype(np.float64) * alpha[..., None]
        + rgb.astype(np.float64) * (1.0 - alpha[..., None])
    )
    rgb = blended.astype(np.uint8)

    # Эмблема Мирона находится поверх восстановленной полосы. Она копируется
    # из исходника отдельной мягкой областью, чтобы одежда сохранила авторский
    # рисунок и не выглядела пустой заливкой.
    if definition.emblem_rect is not None:
        emblem_left, emblem_top, emblem_right, emblem_bottom = definition.emblem_rect
        emblem_mask = np.zeros(rgb.shape[:2], dtype=np.uint8)
        emblem_mask[emblem_top:emblem_bottom, emblem_left:emblem_right] = 255
        emblem_alpha = cv2.GaussianBlur(emblem_mask, (9, 9), 0).astype(np.float64) / 255.0
        source_rgb = np.asarray(source.convert('RGB')).astype(np.float64)
        rgb = (
            source_rgb * emblem_alpha[..., None]
            + rgb.astype(np.float64) * (1.0 - emblem_alpha[..., None])
        ).astype(np.uint8)

    repaired_image = Image.fromarray(rgb, mode='RGB').convert('RGBA')
    repaired_image.putalpha(segmented.getchannel('A'))
    return multiply_alpha(repaired_image, polygon_mask(segmented.size, definition.torso.polygon))


def tile_texture(texture: np.ndarray, width: int, height: int) -> np.ndarray:
    """Повторяет локальный фрагмент ткани без растяжения рисунка."""
    tile_height, tile_width = texture.shape[:2]
    columns: list[np.ndarray] = []
    while sum(column.shape[1] for column in columns) < width:
        column = texture if len(columns) % 2 == 0 else np.flip(texture, axis=1)
        columns.append(column)
    horizontal = np.concatenate(columns, axis=1)[:, :width]

    rows: list[np.ndarray] = []
    while sum(row.shape[0] for row in rows) < height:
        row = horizontal if len(rows) % 2 == 0 else np.flip(horizontal, axis=0)
        rows.append(row)
    return np.concatenate(rows, axis=0)[:height, :]


def crop_part(
    source: Image.Image,
    segmented: Image.Image,
    definition: PartDefinition,
    alpha: Image.Image | None = None,
) -> tuple[Image.Image, tuple[float, float], tuple[int, int]]:
    """Вырезает часть, обрезает пустое поле и возвращает pivot в координатах части."""
    mask = polygon_mask(segmented.size, definition.polygon)
    if alpha is None:
        masked = multiply_alpha(segmented, mask)
    else:
        masked = source.convert('RGBA')
        masked.putalpha(Image.fromarray(np.minimum(np.asarray(alpha), np.asarray(mask))))
    alpha_channel = masked.getchannel('A')
    bbox = alpha_channel.getbbox()
    if bbox is None:
        raise RuntimeError(f'Маска части {definition.name} оказалась пустой.')
    cropped = masked.crop(bbox)
    pivot = (
        definition.pivot[0] - bbox[0],
        definition.pivot[1] - bbox[1],
    )
    return cropped, pivot, bbox


def remove_light_background(image: Image.Image) -> Image.Image:
    """Удаляет почти белые фоновые области из вырезанной руки."""
    pixels = np.asarray(image.convert('RGBA')).copy()
    rgb = pixels[:, :, :3]
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 220) & ((maximum - minimum) < 28)
    pixels[:, :, 3][near_white] = 0
    return Image.fromarray(pixels, mode='RGBA')


def extract_skin_arm(image: Image.Image) -> Image.Image:
    """Оставляет в предплечье только кожу, отделяя её от одежды и эмблемы."""
    pixels = np.asarray(image.convert('RGBA')).copy()
    hsv = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2HSV)
    hue = hsv[:, :, 0]
    saturation = hsv[:, :, 1]
    value = hsv[:, :, 2]
    skin = (
        (hue >= 5)
        & (hue <= 22)
        & (saturation >= 60)
        & (saturation <= 185)
        & (value >= 70)
        & (pixels[:, :, 3] > 16)
    ).astype(np.uint8)
    skin = cv2.morphologyEx(skin, cv2.MORPH_CLOSE, np.ones((3, 3), dtype=np.uint8))

    count, labels, stats, _ = cv2.connectedComponentsWithStats(skin, 8)
    if count <= 1:
        raise RuntimeError('В предплечье не найдено ни одного пикселя кожи.')
    largest_area = int(stats[1:, cv2.CC_STAT_AREA].max())
    minimum_area = max(80, int(largest_area * 0.35))
    keep = np.zeros_like(skin)
    for index in range(1, count):
        if int(stats[index, cv2.CC_STAT_AREA]) >= minimum_area:
            keep[labels == index] = 1

    # Маленькие внутренние пропуски теней не должны разрывать предплечье.
    inverted = 1 - keep
    hole_count, hole_labels, hole_stats, _ = cv2.connectedComponentsWithStats(inverted, 8)
    for index in range(1, hole_count):
        x = int(hole_stats[index, cv2.CC_STAT_LEFT])
        y = int(hole_stats[index, cv2.CC_STAT_TOP])
        width = int(hole_stats[index, cv2.CC_STAT_WIDTH])
        height = int(hole_stats[index, cv2.CC_STAT_HEIGHT])
        area = int(hole_stats[index, cv2.CC_STAT_AREA])
        touches_border = x == 0 or y == 0 or x + width >= image.width or y + height >= image.height
        if area <= 30 and not touches_border:
            keep[hole_labels == index] = 1

    alpha = cv2.GaussianBlur(keep * 255, (3, 3), 0)
    alpha = np.minimum(alpha, pixels[:, :, 3])
    pixels[:, :, 3] = alpha
    return Image.fromarray(pixels, mode='RGBA')


def remove_large_light_background(image: Image.Image, min_area: int = 60) -> Image.Image:
    """Удаляет крупные светлые фоновые компоненты, сохраняя белый рисунок одежды."""
    pixels = np.asarray(image.convert('RGBA')).copy()
    rgb = pixels[:, :, :3]
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 220) & ((maximum - minimum) < 28) & (pixels[:, :, 3] > 16)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(near_white.astype(np.uint8), 8)
    large_labels = np.zeros(count, dtype=bool)
    for index in range(1, count):
        large_labels[index] = int(stats[index, cv2.CC_STAT_AREA]) >= min_area
    remove_mask = large_labels[labels]
    pixels[:, :, 3][remove_mask] = 0
    return Image.fromarray(pixels, mode='RGBA')


def polygon_to_mask(points: Polygon, size: tuple[int, int]) -> np.ndarray:
    """Создаёт numpy-маску многоугольника."""
    mask = np.zeros((size[1], size[0]), dtype=np.uint8)
    cv2.fillPoly(mask, [np.asarray(points, dtype=np.int32)], 255)
    return mask


def ellipse_mask_for_points(
    points: Polygon,
    size: tuple[int, int],
    scale_x: float = 1.0,
    scale_y: float = 1.0,
) -> np.ndarray:
    """Создаёт мягкую овальную область по габаритам многоугольника."""
    xs = [point[0] for point in points]
    ys = [point[1] for point in points]
    center = (round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2))
    axes = (
        max(1, round((max(xs) - min(xs) + 1) / 2 * scale_x)),
        max(1, round((max(ys) - min(ys) + 1) / 2 * scale_y)),
    )
    mask = np.zeros((size[1], size[0]), dtype=np.uint8)
    cv2.ellipse(mask, center, axes, 0, 0, 360, 255, -1)
    return mask


def quadratic_curve_points(
    curve: tuple[Point, Point, Point],
    steps: int = 32,
) -> list[Point]:
    """Возвращает сглаженные точки квадратичной кривой."""
    start, control, end = curve
    points: list[Point] = []
    for step in range(steps):
        ratio = step / (steps - 1)
        inverse = 1.0 - ratio
        x = round(
            inverse**2 * start[0]
            + 2 * inverse * ratio * control[0]
            + ratio**2 * end[0]
        )
        y = round(
            inverse**2 * start[1]
            + 2 * inverse * ratio * control[1]
            + ratio**2 * end[1]
        )
        points.append((x, y))
    return points


def draw_antialiased_polyline(
    canvas: np.ndarray,
    points: Sequence[Point],
    color: tuple[int, int, int, int],
    width: int,
) -> None:
    """Рисует сглаженную линию в увеличенном разрешении."""
    scale = 4
    height, width_px = canvas.shape[:2]
    high = cv2.resize(
        canvas,
        (width_px * scale, height * scale),
        interpolation=cv2.INTER_NEAREST,
    )
    cv2.polylines(
        high,
        [np.asarray(points, dtype=np.int32) * scale],
        False,
        color,
        width * scale,
        cv2.LINE_AA,
    )
    canvas[:] = cv2.resize(
        high,
        (width_px, height),
        interpolation=cv2.INTER_AREA,
    )


def draw_antialiased_ellipse(
    canvas: np.ndarray,
    center: Point,
    axes: tuple[int, int],
    angle: float,
    color: tuple[int, int, int, int],
) -> None:
    """Рисует мягкий эллипс в увеличенном разрешении."""
    scale = 4
    height, width = canvas.shape[:2]
    high = cv2.resize(
        canvas,
        (width * scale, height * scale),
        interpolation=cv2.INTER_NEAREST,
    )
    cv2.ellipse(
        high,
        (center[0] * scale, center[1] * scale),
        (axes[0] * scale, axes[1] * scale),
        angle,
        0,
        360,
        color,
        -1,
        cv2.LINE_AA,
    )
    canvas[:] = cv2.resize(
        high,
        (width, height),
        interpolation=cv2.INTER_AREA,
    )


def make_face_patch(
    source: Image.Image,
    segmented: Image.Image,
    definition: CharacterDefinition,
    mode: str,
    head_bbox: tuple[int, int, int, int],
) -> Image.Image:
    """Создаёт прозрачную накладку мимики того же размера, что и голова."""
    source_rgb = np.asarray(source.convert('RGB'))
    segment_alpha = np.asarray(segmented.getchannel('A'))
    repaired = source_rgb.copy()
    patch_alpha = np.zeros(source_rgb.shape[:2], dtype=np.float32)
    strokes = np.zeros((*source_rgb.shape[:2], 4), dtype=np.uint8)

    if mode == 'blink':
        eye_regions: list[np.ndarray] = []
        for eye in definition.eyes:
            region = np.zeros(source_rgb.shape[:2], dtype=np.uint8)
            cv2.fillPoly(
                region,
                [np.asarray(eye, dtype=np.int32)],
                255,
            )
            region = cv2.dilate(region, np.ones((3, 3), dtype=np.uint8))
            eye_regions.append(region)

        # Веко не заливается плоским цветом: кожа между верхним и нижним краем
        # глаза интерполируется по локальным пикселям, поэтому накладка не
        # превращается в светлый прямоугольник на лице.
        smoothed = cv2.GaussianBlur(
            source_rgb.astype(np.float32),
            (0, 0),
            1.4,
        )
        for region in eye_regions:
            rows, columns = np.where(region > 0)
            if len(rows) == 0:
                continue
            for x in range(int(columns.min()), int(columns.max()) + 1):
                column_rows = np.where(region[:, x] > 0)[0]
                if len(column_rows) == 0:
                    continue
                first = int(column_rows.min())
                last = int(column_rows.max())
                upper_row = max(0, first - 3)
                lower_row = min(source_rgb.shape[0] - 1, last + 3)
                upper = smoothed[upper_row, x]
                lower = smoothed[lower_row, x]
                span = np.arange(first, last + 1, dtype=np.float32)
                weight = (span - first) / max(1.0, float(last - first))
                blend = (
                    upper[None, :] * (1.0 - weight[:, None])
                    + lower[None, :] * weight[:, None]
                )
                repaired[first:last + 1, x] = np.clip(
                    blend,
                    0.0,
                    255.0,
                ).astype(np.uint8)

        softened = cv2.GaussianBlur(
            repaired.astype(np.float32),
            (0, 0),
            0.8,
        )
        for region in eye_regions:
            mask = region > 0
            repaired[mask] = softened[mask].astype(np.uint8)
            outside = cv2.distanceTransform(
                (region == 0).astype(np.uint8),
                cv2.DIST_L2,
                5,
            )
            patch_alpha = np.maximum(
                patch_alpha,
                np.clip(1.0 - outside / 1.5, 0.0, 1.0),
            )

        for eye in definition.blink_eyes:
            left = eye.center[0] - eye.axes[0] + 4
            right = eye.center[0] + eye.axes[0] - 4
            curve = [
                (
                    round(left + (right - left) * step / 24),
                    round(eye.lid_center_y - np.sin(np.pi * step / 24)),
                )
                for step in range(25)
            ]
            draw_antialiased_polyline(
                strokes,
                curve,
                (*definition.eye_color, 255),
                2,
            )
    elif mode == 'mouth-open':
        curve = quadratic_curve_points(definition.mouth_curve)
        repair_region = np.zeros(source_rgb.shape[:2], dtype=np.uint8)
        cv2.polylines(
            repair_region,
            [np.asarray(curve, dtype=np.int32)],
            False,
            255,
            13,
            cv2.LINE_AA,
        )
        binary_region = np.where(repair_region > 0, 255, 0).astype(np.uint8)
        repaired = cv2.inpaint(
            source_rgb,
            binary_region,
            5,
            cv2.INPAINT_TELEA,
        )
        patch_alpha = cv2.GaussianBlur(
            repair_region.astype(np.float32),
            (7, 7),
            0,
        )
        peak = float(patch_alpha.max())
        if peak > 0:
            patch_alpha /= peak
        draw_antialiased_ellipse(
            strokes,
            definition.mouth_open_center,
            definition.mouth_open_axes,
            definition.mouth_open_angle,
            (*definition.mouth_color, 255),
        )
    elif mode == 'expression-happy':
        for eye in definition.eyes:
            xs = [point[0] for point in eye]
            ys = [point[1] for point in eye]
            left = min(xs) + 5
            right = max(xs) - 5
            center_y = max(ys) + 2
            smile_crease = [
                (
                    round(left + (right - left) * step / 16),
                    round(center_y - 2 * np.sin(np.pi * step / 16)),
                )
                for step in range(17)
            ]
            draw_antialiased_polyline(
                strokes,
                smile_crease,
                (132, 72, 58, 150),
                1,
            )
    elif mode == 'eyebrow-question':
        draw_antialiased_polyline(
            strokes,
            quadratic_curve_points(definition.question_brow),
            (94, 62, 43, 210),
            1,
        )
    else:
        raise ValueError(f'Неизвестный режим мимики: {mode}')

    stroke_alpha = strokes[:, :, 3]
    stroke_weight = stroke_alpha.astype(np.float32) / 255.0
    stroke_pixels = stroke_weight > 0
    if np.any(stroke_pixels):
        repaired = (
            strokes[:, :, :3].astype(np.float32) * stroke_weight[..., None]
            + repaired.astype(np.float32) * (1.0 - stroke_weight[..., None])
        ).astype(np.uint8)
    patch = Image.fromarray(repaired, mode='RGB').convert('RGBA')
    patch_alpha_array = np.maximum(patch_alpha, stroke_weight)
    patch_alpha_array = np.minimum(patch_alpha_array * 255.0, segment_alpha)
    patch.putalpha(Image.fromarray(np.clip(patch_alpha_array, 0, 255).astype(np.uint8)))
    return patch.crop(head_bbox)


def rotate_about_pivot(image: Image.Image, pivot: Point, angle: float) -> Image.Image:
    """Поворачивает RGBA-изображение вокруг указанной точки без изменения холста."""
    radians = np.deg2rad(angle)
    matrix = np.array(
        [
            [np.cos(radians), np.sin(radians), 0.0],
            [-np.sin(radians), np.cos(radians), 0.0],
        ],
        dtype=np.float64,
    )
    center = np.array([pivot[0], pivot[1]], dtype=np.float64)
    offset = center - matrix[:, :2] @ center
    matrix[:, 2] = offset
    source = np.asarray(image.convert('RGBA')).astype(np.float32) / 255.0
    alpha = source[:, :, 3:4]
    source[:, :, :3] *= alpha
    rotated = cv2.warpAffine(
        source,
        matrix,
        (image.width, image.height),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0, 0),
    )
    rotated_alpha = rotated[:, :, 3:4]
    safe_alpha = np.maximum(rotated_alpha, 1e-6)
    rotated[:, :, :3] = np.where(
        rotated_alpha > 1e-6,
        rotated[:, :, :3] / safe_alpha,
        0,
    )
    return Image.fromarray(np.clip(rotated * 255.0, 0, 255).astype(np.uint8), mode='RGBA')


def rotate_point(point: Point, pivot: Point, angle: float) -> Point:
    """Поворачивает точку вокруг pivot."""
    radians = np.deg2rad(angle)
    dx = point[0] - pivot[0]
    dy = point[1] - pivot[1]
    return (
        round(pivot[0] + dx * np.cos(radians) - dy * np.sin(radians)),
        round(pivot[1] + dx * np.sin(radians) + dy * np.cos(radians)),
    )


def compose_pose(
    parts: dict[str, Image.Image],
    pivots: dict[str, Point],
    definition: CharacterDefinition,
    pose: str,
) -> Image.Image:
    """Собирает контрольный лист персонажа в нескольких позах."""
    width, height = definition.canvas_size
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))

    upper_angles = {'arm-l-upper': 0.0, 'arm-r-upper': 0.0}
    lower_angles = {'arm-l-lower': 0.0, 'arm-r-lower': 0.0}
    head_angle = 0.0

    if pose == 'neutral':
        upper_angles = {'arm-l-upper': 0.0, 'arm-r-upper': 0.0}
        lower_angles = {'arm-l-lower': 0.0, 'arm-r-lower': 0.0}
    elif pose == 'talk':
        upper_angles = {'arm-l-upper': 0.0, 'arm-r-upper': 0.0}
        lower_angles = {'arm-l-lower': 0.0, 'arm-r-lower': 0.0}
        head_angle = -3.0
    elif pose == 'wave':
        upper_angles = {'arm-l-upper': -0.5, 'arm-r-upper': 0.0}
        lower_angles = {'arm-l-lower': 0.0, 'arm-r-lower': 0.0}
        head_angle = -4.0
    elif pose == 'head-turn':
        head_angle = -6.0

    placements: list[tuple[str, Point]] = [
        ('leg-l', definition.leg_l.pivot),
        ('leg-r', definition.leg_r.pivot),
        ('torso', definition.torso.pivot),
    ]

    left_elbow = rotate_point(
        definition.arm_l_lower.pivot,
        definition.arm_l_upper.pivot,
        upper_angles['arm-l-upper'],
    )
    right_elbow = rotate_point(
        definition.arm_r_lower.pivot,
        definition.arm_r_upper.pivot,
        upper_angles['arm-r-upper'],
    )
    placements.extend(
        [
            ('arm-l-upper', definition.arm_l_upper.pivot),
            ('arm-r-upper', definition.arm_r_upper.pivot),
            ('arm-l-lower', left_elbow),
            ('arm-r-lower', right_elbow),
            ('head', definition.head.pivot),
        ]
    )

    angles = {
        'arm-l-upper': upper_angles['arm-l-upper'],
        'arm-r-upper': upper_angles['arm-r-upper'],
        'arm-l-lower': lower_angles['arm-l-lower'],
        'arm-r-lower': lower_angles['arm-r-lower'],
        'head': head_angle,
    }

    for key, anchor in placements:
        part = parts[key]
        local_pivot = pivots[key]
        angle = angles.get(key, 0.0)
        transformed = rotate_about_pivot(part, local_pivot, angle)
        transformed_pivot = rotate_point(local_pivot, local_pivot, angle)
        canvas.alpha_composite(
            transformed,
            (anchor[0] - transformed_pivot[0], anchor[1] - transformed_pivot[1]),
        )
    return canvas


def load_label_font(size: int = 18) -> ImageFont.ImageFont:
    """Загружает шрифт с поддержкой кириллицы для подписей листа поз."""
    candidates = (
        Path('C:/Windows/Fonts/arial.ttf'),
        Path('C:/Windows/Fonts/segoeui.ttf'),
        Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),
    )
    for candidate in candidates:
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size=size)
    return ImageFont.load_default()


def build_pose_sheet(
    definition: CharacterDefinition,
    segmented: Image.Image,
    parts: dict[str, Image.Image],
    pivots: dict[str, Point],
) -> Image.Image:
    """Собирает лист из пяти поз персонажа."""
    poses = (
        ('Исходная поза', segmented),
        ('Руки вниз', compose_pose(parts, pivots, definition, 'neutral')),
        ('Разговор', compose_pose(parts, pivots, definition, 'talk')),
        ('Приветствие', compose_pose(parts, pivots, definition, 'wave')),
        ('Поворот головы', compose_pose(parts, pivots, definition, 'head-turn')),
    )
    cell_width, cell_height = definition.canvas_size
    sheet = Image.new('RGB', (cell_width * len(poses), cell_height + 54), (239, 235, 225))
    draw = ImageDraw.Draw(sheet)
    font = load_label_font()
    for index, (title, image) in enumerate(poses):
        checker = Image.new('RGBA', image.size, (0, 0, 0, 0))
        checker_draw = ImageDraw.Draw(checker)
        for y in range(0, image.height, 24):
            for x in range(0, image.width, 24):
                color = (225, 225, 225, 255) if (x // 24 + y // 24) % 2 == 0 else (245, 245, 245, 255)
                checker_draw.rectangle((x, y, x + 23, y + 23), fill=color)
        checker.alpha_composite(image)
        sheet.paste(checker.convert('RGB'), (index * cell_width, 54))
        draw.text((index * cell_width + 14, 15), title, fill=(35, 39, 46), font=font)
    return sheet


def build_background(width: int = 1920, height: int = 1080) -> Image.Image:
    """Рисует мультяшную комнату для сцены."""
    image = Image.new('RGB', (width, height), '#dcecf0')
    pixels = np.asarray(image).copy()
    for y in range(height):
        ratio = y / max(1, height - 1)
        if ratio < 0.70:
            wall = np.array([247, 226, 193], dtype=np.float64)
        else:
            wall = np.array([222, 180, 132], dtype=np.float64)
        pixels[y, :, :] = wall.astype(np.uint8)
    image = Image.fromarray(pixels, mode='RGB')
    draw = ImageDraw.Draw(image)

    draw.rectangle((0, 760, width, height), fill='#b9784d')
    for y in range(760, height, 64):
        draw.line((0, y, width, y), fill='#9d603e', width=3)
    for x in range(-300, width, 360):
        draw.line((x, 760, x + 120, height), fill='#9d603e', width=3)
    draw.rectangle((0, 740, width, 780), fill='#386f78')

    draw.rounded_rectangle((142, 102, 652, 572), radius=10, fill='#6e4c3a')
    draw.rectangle((170, 130, 625, 545), fill='#8fd3e8')
    draw.rectangle((170, 130, 625, 545), outline='#fff4d6', width=14)
    draw.rectangle((385, 130, 410, 545), fill='#fff4d6')
    draw.rectangle((170, 320, 625, 345), fill='#fff4d6')
    draw.ellipse((520, 165, 590, 235), fill='#ffe27a')
    draw.polygon([(0, 0), (430, 0), (0, 560)], fill=(255, 248, 220, 210))

    draw.rounded_rectangle((760, 545, 1535, 815), radius=42, fill='#397d8d')
    draw.rounded_rectangle((800, 570, 1495, 740), radius=34, fill='#4f99a8')
    draw.rounded_rectangle((805, 735, 905, 880), radius=18, fill='#2e6170')
    draw.rounded_rectangle((1390, 735, 1490, 880), radius=18, fill='#2e6170')
    draw.ellipse((795, 555, 1025, 620), fill='#55a8b6')
    draw.ellipse((1310, 555, 1510, 620), fill='#55a8b6')

    draw.ellipse((530, 790, 1390, 1110), fill='#d7a85d', outline='#b7793f', width=8)
    draw.ellipse((650, 830, 1270, 1040), fill='#e9c982')
    draw.ellipse((680, 850, 1240, 1020), outline='#f3dba0', width=8)

    draw.rounded_rectangle((1620, 330, 1845, 610), radius=18, fill='#8b5c3e')
    draw.rectangle((1600, 585, 1865, 615), fill='#70452f')
    draw.rectangle((1650, 215, 1815, 335), fill='#f4b95d')
    draw.rectangle((1665, 230, 1800, 320), fill='#fff1c8')
    draw.polygon([(1690, 295), (1730, 250), (1765, 295)], fill='#6e9f65')
    draw.polygon([(1745, 295), (1780, 240), (1800, 295)], fill='#4f8658')

    draw.ellipse((1030, 875, 1150, 995), fill='#e85d55')
    draw.rectangle((1070, 820, 1110, 910), fill='#f2b84b')
    draw.rectangle((1045, 855, 1135, 900), fill='#4d8fbd')
    draw.rounded_rectangle((130, 210, 470, 400), radius=14, fill='#8a5a3c')
    draw.rectangle((148, 228, 452, 382), fill='#f8efd9')
    draw.polygon([(210, 340), (270, 250), (330, 340)], fill='#6ba866')
    draw.polygon([(275, 340), (340, 240), (395, 340)], fill='#4d8a5d')
    draw.rectangle((250, 340, 355, 370), fill='#c16c45')

    draw.ellipse((860, 905, 975, 990), fill='#f0c54f', outline='#c7952d', width=5)
    draw.ellipse((1180, 920, 1270, 990), fill='#71a9c8', outline='#3c7b9c', width=5)
    return image


def prepare_character(
    definition: CharacterDefinition,
    source: Image.Image,
    segmented: Image.Image,
    output_root: Path,
) -> dict[str, object]:
    """Готовит и сохраняет все части одного персонажа."""
    parts_root = output_root / 'parts'
    parts_root.mkdir(parents=True, exist_ok=True)

    torso_source = inpaint_torso(source, segmented, definition)
    torso_source = remove_large_light_background(torso_source)
    torso, torso_pivot, _ = crop_part(torso_source, torso_source, definition.torso)
    head, head_pivot, head_bbox = crop_part(source, segmented, definition.head)
    arm_l_upper, arm_l_upper_pivot, _ = crop_part(
        source,
        segmented,
        definition.arm_l_upper,
        refine_polygon_alpha(source, segmented, definition.arm_l_upper.polygon),
    )
    arm_l_lower, arm_l_lower_pivot, _ = crop_part(
        source,
        segmented,
        definition.arm_l_lower,
        refine_polygon_alpha(source, segmented, definition.arm_l_lower.polygon),
    )
    arm_r_upper, arm_r_upper_pivot, _ = crop_part(
        source,
        segmented,
        definition.arm_r_upper,
        refine_polygon_alpha(source, segmented, definition.arm_r_upper.polygon),
    )
    arm_r_lower, arm_r_lower_pivot, _ = crop_part(
        source,
        segmented,
        definition.arm_r_lower,
        refine_polygon_alpha(source, segmented, definition.arm_r_lower.polygon),
    )
    arm_l_upper = remove_light_background(arm_l_upper)
    arm_l_lower = extract_skin_arm(remove_light_background(arm_l_lower))
    arm_r_upper = remove_light_background(arm_r_upper)
    arm_r_lower = extract_skin_arm(remove_light_background(arm_r_lower))
    leg_l, leg_l_pivot, _ = crop_part(source, segmented, definition.leg_l)
    leg_r, leg_r_pivot, _ = crop_part(source, segmented, definition.leg_r)

    parts: dict[str, Image.Image] = {
        'head': head,
        'torso': torso,
        'arm-l-upper': arm_l_upper,
        'arm-l-lower': arm_l_lower,
        'arm-r-upper': arm_r_upper,
        'arm-r-lower': arm_r_lower,
        'leg-l': leg_l,
        'leg-r': leg_r,
    }
    pivots: dict[str, Point] = {
        'head': head_pivot,
        'torso': torso_pivot,
        'arm-l-upper': arm_l_upper_pivot,
        'arm-l-lower': arm_l_lower_pivot,
        'arm-r-upper': arm_r_upper_pivot,
        'arm-r-lower': arm_r_lower_pivot,
        'leg-l': leg_l_pivot,
        'leg-r': leg_r_pivot,
    }

    width, height = definition.canvas_size
    body_bone = definition.bones[0]
    head_bone = definition.bones[1]
    part_bones = {
        'head': 'head',
        'torso': 'body',
        'arm-l-upper': 'arm-l-upper',
        'arm-l-lower': 'arm-l-lower',
        'arm-r-upper': 'arm-r-upper',
        'arm-r-lower': 'arm-r-lower',
        'leg-l': 'leg-l',
        'leg-r': 'leg-r',
    }
    part_z = {
        'head': 40,
        'torso': 20,
        'arm-l-upper': 30,
        'arm-l-lower': 31,
        'arm-r-upper': 32,
        'arm-r-lower': 29,
        'leg-l': 10,
        'leg-r': 11,
    }
    bone_pivots = {
        'body': body_bone.pivot,
        'head': head_bone.pivot,
        'arm-l-upper': definition.arm_l_upper.pivot,
        'arm-l-lower': definition.arm_l_lower.pivot,
        'arm-r-upper': definition.arm_r_upper.pivot,
        'arm-r-lower': definition.arm_r_lower.pivot,
        'leg-l': definition.leg_l.pivot,
        'leg-r': definition.leg_r.pivot,
    }

    saved: list[dict[str, object]] = []
    for key, image in parts.items():
        path = parts_root / f'{definition.key}-{key}.png'
        image.save(path)
        bone_id = part_bones[key]
        bone_pivot = bone_pivots[bone_id]
        source_pivot = {
            'head': definition.head.pivot,
            'torso': definition.torso.pivot,
            'arm-l-upper': definition.arm_l_upper.pivot,
            'arm-l-lower': definition.arm_l_lower.pivot,
            'arm-r-upper': definition.arm_r_upper.pivot,
            'arm-r-lower': definition.arm_r_lower.pivot,
            'leg-l': definition.leg_l.pivot,
            'leg-r': definition.leg_r.pivot,
        }[key]
        saved.append({
            'id': key,
            'name': path.name,
            'path': path.relative_to(output_root).as_posix(),
            'width': image.width,
            'height': image.height,
            'boneId': bone_id,
            'pivotX': round(pivots[key][0] / image.width, 6),
            'pivotY': round(pivots[key][1] / image.height, 6),
            'offsetX': round((source_pivot[0] - bone_pivot[0]) / width, 6),
            'offsetY': round((source_pivot[1] - bone_pivot[1]) / height, 6),
            'scale': round(image.width / (width * PART_WIDTH_RATIO), 6),
            'zIndex': part_z[key],
            'opacity': 1,
        })

    overlays: list[dict[str, object]] = []
    overlay_z_indexes = {
        'blink': 50,
        'expression-happy': 51,
        'eyebrow-question': 52,
        'mouth-open': 53,
    }
    for mode in ('blink', 'mouth-open', 'expression-happy', 'eyebrow-question'):
        overlay = make_face_patch(source, segmented, definition, mode, head_bbox)
        path = parts_root / f'{definition.key}-{mode}.png'
        overlay.save(path)
        overlays.append({
            'id': mode,
            'name': path.name,
            'path': path.relative_to(output_root).as_posix(),
            'width': overlay.width,
            'height': overlay.height,
            'boneId': 'head',
            'pivotX': round(head_pivot[0] / overlay.width, 6),
            'pivotY': round(head_pivot[1] / overlay.height, 6),
            'offsetX': round((definition.head.pivot[0] - head_bone.pivot[0]) / width, 6),
            'offsetY': round((definition.head.pivot[1] - head_bone.pivot[1]) / height, 6),
            'scale': round(overlay.width / (width * PART_WIDTH_RATIO), 6),
            'zIndex': overlay_z_indexes[mode],
            'opacity': 0,
        })

    pose_sheet = build_pose_sheet(definition, segmented, parts, pivots)
    pose_path = output_root / 'pose-sheets' / f'{definition.key}-poses.jpg'
    pose_path.parent.mkdir(parents=True, exist_ok=True)
    pose_sheet.save(pose_path, quality=94, subsampling=0)

    bones: list[dict[str, object]] = []
    bone_by_id = {bone.id: bone for bone in definition.bones}
    for bone in definition.bones:
        if bone.parent is None:
            # Корневая кость задаёт абсолютную точку на холсте профиля.
            # Дочерние кости выражаются относительно родителя.
            offset_x = bone.pivot[0] / width
            offset_y = bone.pivot[1] / height
        else:
            parent_pivot = bone_by_id[bone.parent].pivot
            offset_x = (bone.pivot[0] - parent_pivot[0]) / width
            offset_y = (bone.pivot[1] - parent_pivot[1]) / height
        bones.append({
            'id': bone.id,
            'name': bone.name,
            'parentId': bone.parent,
            'offsetX': round(offset_x, 6),
            'offsetY': round(offset_y, 6),
            'rotation': 0,
        })

    return {
        'characterId': definition.key,
        'displayName': definition.display_name,
        'heightCm': definition.height_cm,
        'canvas': {'width': width, 'height': height},
        'bones': bones,
        'boneRoles': {
            'body': 'body',
            'head': 'head',
            'arm_l': 'arm-l-upper',
            'arm_l_forearm': 'arm-l-lower',
            'arm_r': 'arm-r-upper',
            'arm_r_forearm': 'arm-r-lower',
        },
        'faceLandmarks': {
            'eyes': [list(eye) for eye in definition.eyes],
            'mouth': list(definition.mouth),
            'mouthCenter': list(definition.mouth_center),
        },
        'parts': saved,
        'overlays': overlays,
        'poseSheet': pose_path.relative_to(output_root).as_posix(),
    }


def main() -> None:
    """Запускает подготовку материалов."""
    args = parse_args()
    repo_root = args.repo_root.resolve()
    reference_path = repo_root / REFERENCE_RELATIVE_PATH
    output_root = repo_root / OUTPUT_RELATIVE_ROOT
    output_root.mkdir(parents=True, exist_ok=True)

    source_bytes = reference_path.read_bytes()
    checksum = hashlib.sha256(source_bytes).hexdigest()
    if checksum != REFERENCE_SHA256:
        raise RuntimeError(
            f'Исходный референс изменился: ожидался SHA-256 {REFERENCE_SHA256}, получен {checksum}.'
        )

    from rembg import new_session

    reference = Image.open(reference_path).convert('RGB')
    session = new_session(args.session)
    segmented = segment_reference(reference, session)

    manifest: dict[str, object] = {
        'version': 1,
        'sourceReference': {
            'path': REFERENCE_RELATIVE_PATH.as_posix(),
            'sha256': checksum,
            'sizeBytes': len(source_bytes),
        },
        'segmentation': {
            'engine': 'rembg',
            'model': args.session,
            'localOnly': True,
        },
        'characters': [],
    }
    for definition in CHARACTERS:
        source = reference.crop(definition.source_crop)
        character = prepare_character(definition, source, segmented[definition.key], output_root)
        manifest['characters'].append(character)

    background = build_background()
    background_path = output_root / 'scene' / 'playroom-background.png'
    background_path.parent.mkdir(parents=True, exist_ok=True)
    background.save(background_path)
    manifest['background'] = {
        'path': background_path.relative_to(output_root).as_posix(),
        'width': background.width,
        'height': background.height,
    }

    manifest_path = output_root / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(manifest_path)


if __name__ == '__main__':
    main()
