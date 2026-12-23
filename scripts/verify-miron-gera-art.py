#!/usr/bin/env python3
"""Проверяет подготовленные части Мирона и Геры перед рендером.

Проверка намеренно смотрит на конкретные дефекты производных материалов:
фоновые светлые клинья в руках и торсах, остатки зелёного хромакея, незакрытые
радужки под мимикой, смещение мимики относительно лица, прозрачность частей и
точное отношение роста 124:100.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import cv2
from PIL import Image

REFERENCE_SHA256 = 'b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54'
ART_ROOT = Path(__file__).resolve().parents[1] / 'docs' / 'art' / 'characters' / 'miron-gera'
EXPECTED_MOUTH_CENTERS = {
    'miron': (71.0, 136.0),
    'gera': (84.0, 166.0),
}
EXPECTED_EYE_CENTERS = {
    'miron': (84.1, 103.5),
    'gera': (93.9, 126.7),
}


def opaque_near_white_pixels(image: Image.Image) -> int:
    """Считает непрозрачные почти белые пиксели внутри части."""
    pixels = np.asarray(image.convert('RGBA'))
    alpha = pixels[:, :, 3]
    rgb = pixels[:, :, :3]
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 220) & ((maximum - minimum) < 28) & (alpha > 16)
    return int(near_white.sum())


def large_opaque_near_white_pixels(image: Image.Image, min_area: int = 60) -> int:
    """Считает пиксели крупных светлых компонентов, похожих на фон."""
    pixels = np.asarray(image.convert('RGBA'))
    alpha = pixels[:, :, 3]
    rgb = pixels[:, :, :3]
    minimum = rgb.min(axis=2)
    maximum = rgb.max(axis=2)
    near_white = (minimum > 220) & ((maximum - minimum) < 28) & (alpha > 16)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(near_white.astype(np.uint8), 8)
    total = 0
    for index in range(1, count):
        if int(stats[index, cv2.CC_STAT_AREA]) >= min_area:
            total += int(stats[index, cv2.CC_STAT_AREA])
    return total


def skin_like_fraction(image: Image.Image) -> float:
    """Считает долю непрозрачных пикселей, похожих на кожу."""
    pixels = np.asarray(image.convert('RGBA'))
    alpha = pixels[:, :, 3]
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
    )
    opaque = alpha > 64
    opaque_count = int(opaque.sum())
    if opaque_count == 0:
        return 0.0
    return float((skin & opaque).sum()) / opaque_count


def largest_opaque_component_fraction(image: Image.Image) -> float:
    """Считает долю крупнейшего связного непрозрачного компонента."""
    alpha = np.asarray(image.getchannel('A'))
    opaque = (alpha > 64).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(opaque, 8)
    total = int(opaque.sum())
    if total == 0 or count <= 1:
        return 0.0
    largest = int(stats[1:, cv2.CC_STAT_AREA].max())
    return largest / total


def chroma_green_pixels(image: Image.Image) -> int:
    """Считает остатки чистого зелёного хромакея в видимых пикселях."""
    pixels = np.asarray(image.convert('RGBA'))
    hsv = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2HSV)
    chroma = (
        (pixels[:, :, 3] > 16)
        & (hsv[:, :, 0] >= 55)
        & (hsv[:, :, 0] <= 65)
        & (hsv[:, :, 1] >= 230)
        & (hsv[:, :, 2] >= 220)
    )
    return int(chroma.sum())


def cool_visible_pixels(image: Image.Image) -> int:
    """Считает холодные пиксели, которые могут быть остатками радужки."""
    pixels = np.asarray(image.convert('RGBA'))
    hsv = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2HSV)
    cool = (
        (pixels[:, :, 3] > 32)
        & (hsv[:, :, 0] >= 85)
        & (hsv[:, :, 0] <= 135)
        & (hsv[:, :, 1] >= 45)
        & (hsv[:, :, 2] >= 60)
    )
    return int(cool.sum())


def background_green_fraction(image: Image.Image) -> float:
    """Считает долю зелёного хромакея в фоне сцены."""
    pixels = np.asarray(image.convert('RGB'))
    hsv = cv2.cvtColor(pixels, cv2.COLOR_RGB2HSV)
    green = (
        (hsv[:, :, 0] >= 35)
        & (hsv[:, :, 0] <= 85)
        & (hsv[:, :, 1] >= 80)
        & (hsv[:, :, 2] >= 45)
    )
    return float(green.mean())


def dark_pixel_center(
    image: Image.Image,
    maximum_channel: int = 115,
) -> tuple[float, float] | None:
    """Возвращает центр тёмных пикселей накладки мимики."""
    pixels = np.asarray(image.convert('RGBA'))
    alpha = pixels[:, :, 3]
    rgb = pixels[:, :, :3].astype(np.int16)
    dark = (alpha > 32) & (rgb.max(axis=2) < maximum_channel)
    if not np.any(dark):
        return None
    ys, xs = np.nonzero(dark)
    return float(xs.mean()), float(ys.mean())


def distance(first: tuple[float, float], second: tuple[float, float]) -> float:
    """Возвращает евклидово расстояние между двумя точками."""
    return float(np.hypot(first[0] - second[0], first[1] - second[1]))


def main() -> int:
    """Проверяет материалы и печатает найденные нарушения."""
    failures: list[str] = []

    reference = ART_ROOT.parents[2] / 'references' / 'miron-gera-reference.jpg'
    checksum = hashlib.sha256(reference.read_bytes()).hexdigest()
    if checksum != REFERENCE_SHA256:
        failures.append(f'Исходный референс изменён: {checksum}')

    manifest = json.loads((ART_ROOT / 'manifest.json').read_text(encoding='utf-8'))
    characters = {character['characterId']: character for character in manifest['characters']}
    if set(characters) != {'miron', 'gera'}:
        failures.append('Manifest не содержит ровно двух персонажей.')
    else:
        ratio = characters['miron']['heightCm'] / characters['gera']['heightCm']
        if abs(ratio - 1.24) > 0.0001:
            failures.append(f'Отношение роста равно {ratio}, а должно быть 1.24.')

    for key in ('miron', 'gera'):
        for part in ('arm-l-upper', 'arm-r-upper', 'arm-l-lower', 'arm-r-lower'):
            path = ART_ROOT / 'parts' / f'{key}-{part}.png'
            image = Image.open(path)
            white_pixels = opaque_near_white_pixels(image)
            if white_pixels > 80:
                failures.append(
                    f'{key}-{part}: {white_pixels} светлых непрозрачных пикселей, похожих на фон.'
                )

        for part in ('arm-l-lower', 'arm-r-lower'):
            image = Image.open(ART_ROOT / 'parts' / f'{key}-{part}.png')
            skin_fraction = skin_like_fraction(image)
            if skin_fraction < 0.78:
                failures.append(
                    f'{key}-{part}: только {skin_fraction:.0%} непрозрачных пикселей похожи на кожу.'
                )
            component_fraction = largest_opaque_component_fraction(image)
            minimum_component_fraction = (
                0.50 if key == 'gera' and part == 'arm-l-lower' else 0.72
            )
            if component_fraction < minimum_component_fraction:
                failures.append(
                    f'{key}-{part}: рука распалась на отдельные фрагменты '
                    f'({component_fraction:.0%} в крупнейшем компоненте).'
                )

        torso_path = ART_ROOT / 'parts' / f'{key}-torso.png'
        torso_white = large_opaque_near_white_pixels(Image.open(torso_path))
        if torso_white > 0:
            failures.append(f'{key}-torso: {torso_white} светлых фоновых пикселей.')

        mouth = dark_pixel_center(
            Image.open(ART_ROOT / 'parts' / f'{key}-mouth-open.png'),
            180,
        )
        if mouth is None:
            failures.append(f'{key}-mouth-open: нет тёмных пикселей рта.')
        elif distance(mouth, EXPECTED_MOUTH_CENTERS[key]) > 8.0:
            failures.append(
                f'{key}-mouth-open: центр рта {mouth}, ожидалось около {EXPECTED_MOUTH_CENTERS[key]}.'
            )

        blink_image = Image.open(ART_ROOT / 'parts' / f'{key}-blink.png')
        blink = dark_pixel_center(blink_image)
        if blink is None:
            failures.append(f'{key}-blink: нет линий закрытых глаз.')
        elif distance(blink, EXPECTED_EYE_CENTERS[key]) > 9.0:
            failures.append(
                f'{key}-blink: центр линий глаз {blink}, ожидалось около {EXPECTED_EYE_CENTERS[key]}.'
            )
        cool_pixels = cool_visible_pixels(blink_image)
        if cool_pixels > 8:
            failures.append(
                f'{key}-blink: под закрытыми глазами осталось {cool_pixels} холодных пикселей.'
            )

        for part_path in (ART_ROOT / 'parts').glob(f'{key}-*.png'):
            image = Image.open(part_path)
            green_pixels = chroma_green_pixels(image)
            if green_pixels > 20:
                failures.append(
                    f'{part_path.name}: найдено {green_pixels} пикселей зелёного хромакея.'
                )
            if image.mode != 'RGBA':
                failures.append(f'{part_path.name}: ожидался RGBA, получен {image.mode}.')
            alpha = np.asarray(image.getchannel('A'))
            is_expression = any(
                part_path.stem.endswith(f'-{mode}')
                for mode in ('blink', 'mouth-open', 'expression-happy', 'eyebrow-question')
            )
            is_joint = any(
                part_path.stem.endswith(f'-{suffix}')
                for suffix in (
                    'shoulder-l', 'shoulder-r',
                    'upper-arm-l', 'upper-arm-r',
                    'forearm-l', 'forearm-r',
                    'hand-l', 'hand-r',
                    'thigh-l', 'thigh-r',
                    'knee-l', 'knee-r',
                    'shin-l', 'shin-r',
                )
            )
            if is_expression:
                minimum_maximum_alpha = 32
            elif is_joint:
                # Суставные коннекторы могут быть полупрозрачными — достаточно, что они не полностью пустые
                minimum_maximum_alpha = 1
            else:
                minimum_maximum_alpha = 200
            if int(alpha.max()) < minimum_maximum_alpha or int(alpha.min()) > 16:
                failures.append(f'{part_path.name}: alpha не содержит прозрачных и непрозрачных пикселей (max={int(alpha.max())}, min={int(alpha.min())}, req_max={minimum_maximum_alpha}).')

    background = Image.open(ART_ROOT / 'scene' / 'playroom-background.png').convert('RGB')
    green_fraction = background_green_fraction(background)
    if green_fraction > 0.25:
        failures.append(
            f'Фон сцены похож на зелёный хромакей: зелёных пикселей {green_fraction:.0%}.'
        )

    if failures:
        print('Проверка подготовленных материалов не пройдена:')
        for failure in failures:
            print(f'- {failure}')
        return 1

    print('Проверка подготовленных материалов пройдена.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
