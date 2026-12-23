#!/usr/bin/env python3
"""Точечное восстановление ассетов Мирона (SPEC 049, этап R3).

Скрипт работает в двух режимах:

- без `--apply` — только диагностика: определяет, откуда взят каждый дефект
  (исходный PNG, маска, декомпозиция или наложение слоёв), и строит
  увеличенные листы для визуальной проверки;
- с `--apply` — чинит подтверждённые дефекты, сохраняя размеры PNG и
  совместимость с манифестом.

Единственный источник пикселей — утверждённый референс
`docs/references/miron-gera-reference.jpg` с закреплённым SHA-256. Генерация
нового персонажа не используется.

Ограничения: не меняются лицо, причёска, одежда, цвета и пропорции; размеры
файлов и координаты костей сохраняются; Гера не затрагивается.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[1]
ART_ROOT = REPO_ROOT / 'docs' / 'art' / 'characters' / 'miron-gera'
PARTS_DIR = ART_ROOT / 'parts'
REFERENCE_PATH = REPO_ROOT / 'docs' / 'references' / 'miron-gera-reference.jpg'
REFERENCE_SHA256 = 'b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54'
MIRON_CROP = (0, 0, 330, 750)


@dataclass(frozen=True)
class PartFile:
    """Файл части с её габаритами."""

    id: str
    path: Path
    width: int
    height: int


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8'))


def checkerboard(size: tuple[int, int], cell: int = 12) -> Image.Image:
    """Шахматный фон для показа прозрачности."""
    width, height = size
    board = Image.new('RGBA', size, (236, 236, 240, 255))
    draw = ImageDraw.Draw(board)
    for y in range(0, height, cell):
        for x in range(0, width, cell):
            if (x // cell + y // cell) % 2:
                draw.rectangle([x, y, x + cell - 1, y + cell - 1], fill=(206, 209, 216, 255))
    return board


def load_reference() -> Image.Image:
    """Загружает утверждённый референс и проверяет его контрольную сумму."""
    checksum = hashlib.sha256(REFERENCE_PATH.read_bytes()).hexdigest()
    if checksum != REFERENCE_SHA256:
        raise RuntimeError(
            f'Исходный референс изменился: ожидался SHA-256 {REFERENCE_SHA256}, получен {checksum}.'
        )
    return Image.open(REFERENCE_PATH).convert('RGB').crop(MIRON_CROP)


def locate_in_reference(part: Image.Image, reference: Image.Image) -> tuple[int, int, float]:
    """Ищет положение части в референсе по совпадению пикселей.

    Возвращает смещение части относительно референса и оценку совпадения.
    """
    bbox = part.getchannel('A').getbbox()
    if bbox is None:
        raise RuntimeError('Пустая часть не может быть сопоставлена с референсом.')
    x0, y0, x1, y1 = bbox
    template = cv2.cvtColor(
        np.asarray(part.convert('RGB').crop(bbox)),
        cv2.COLOR_RGB2GRAY,
    ).astype(np.float32)
    ref_gray = cv2.cvtColor(np.asarray(reference), cv2.COLOR_RGB2GRAY).astype(np.float32)
    result = cv2.matchTemplate(ref_gray, template, cv2.TM_CCOEFF_NORMED)
    _, maximum, _, location = cv2.minMaxLoc(result)
    return location[0] - x0, location[1] - y0, float(maximum)


def deviation_from_reference(
    part: Image.Image,
    reference: Image.Image,
    offset_x: int,
    offset_y: int,
) -> np.ndarray:
    """Карта отличий пикселей части от исходника по найденному смещению."""
    rgb = np.asarray(part.convert('RGB')).astype(np.int16)
    ref = np.asarray(reference).astype(np.int16)
    height, width = rgb.shape[:2]
    if offset_y < 0 or offset_x < 0:
        raise RuntimeError('Смещение части относительно референса отрицательное.')
    region = ref[offset_y:offset_y + height, offset_x:offset_x + width]
    if region.shape[:2] != (height, width):
        region = np.pad(
            region,
            (
                (0, max(0, height - region.shape[0])),
                (0, max(0, width - region.shape[1])),
                (0, 0),
            ),
            mode='edge',
        )[:height, :width]
    return np.abs(rgb - region).max(axis=2)


def part_statistics(part: Image.Image) -> dict:
    """Собирает числовые признаки части: размеры, альфа, компоненты."""
    pixels = np.asarray(part.convert('RGBA'))
    alpha = pixels[:, :, 3]
    bbox = part.getchannel('A').getbbox()
    opaque = alpha > 200
    count, labels, stats, _ = cv2.connectedComponentsWithStats((opaque).astype(np.uint8), 8)
    components = []
    for index in range(1, count):
        components.append(
            {
                'area': int(stats[index, cv2.CC_STAT_AREA]),
                'x': int(stats[index, cv2.CC_STAT_LEFT]),
                'y': int(stats[index, cv2.CC_STAT_TOP]),
                'width': int(stats[index, cv2.CC_STAT_WIDTH]),
                'height': int(stats[index, cv2.CC_STAT_HEIGHT]),
            }
        )
    components.sort(key=lambda item: item['area'], reverse=True)
    return {
        'size': [part.width, part.height],
        'alphaBbox': list(bbox) if bbox else None,
        'opaquePixels': int(opaque.sum()),
        'semiTransparentPixels': int(((alpha > 16) & (alpha <= 200)).sum()),
        'components': components[:6],
        'componentCount': len(components),
    }


def sheet(
    cells: list[tuple[str, Image.Image]],
    zoom: float,
    path: Path,
    columns: int = 4,
) -> None:
    """Собирает лист увеличенных фрагментов с подписями."""
    from PIL import ImageDraw, ImageFont

    scaled: list[tuple[str, Image.Image]] = []
    for title, image in cells:
        width = max(1, round(image.width * zoom))
        height = max(1, round(image.height * zoom))
        scaled.append((title, image.resize((width, height), Image.NEAREST)))

    cell_width = max(image.width for _, image in scaled) + 24
    cell_height = max(image.height for _, image in scaled) + 44
    rows = (len(scaled) + columns - 1) // columns
    canvas = Image.new('RGBA', (cell_width * columns, cell_height * rows), (28, 31, 38, 255))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 16)
    except OSError:
        font = ImageFont.load_default()

    for index, (title, image) in enumerate(scaled):
        column = index % columns
        row = index // columns
        origin_x = column * cell_width + 12
        origin_y = row * cell_height + 32
        canvas.paste(image, (origin_x, origin_y))
        draw.text((origin_x, row * cell_height + 8), title, fill=(232, 236, 244, 255), font=font)
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert('RGB').save(path, quality=95)


def build_checkerboard(size: tuple[int, int]) -> Image.Image:
    """Шахматный фон для прозрачности."""
    width, height = size
    board = Image.new('RGBA', size, (236, 236, 240, 255))
    draw = ImageDraw.Draw(board)
    cell = 12
    for y in range(0, height, cell):
        for x in range(0, width, cell):
            if (x // cell + y // cell) % 2:
                draw.rectangle([x, y, x + cell - 1, y + cell - 1], fill=(206, 209, 216, 255))
    return board


def part_on_checkerboard(part: Image.Image) -> Image.Image:
    """Часть на шахматном фоне (RGB)."""
    board = build_checkerboard(part.size)
    board.alpha_composite(part)
    return board.convert('RGB')


def save_evidence_sheet(
    before: Image.Image,
    after: Image.Image,
    ref_crop: Image.Image,
    title: str,
    path: Path,
    zoom: float = 5.0,
) -> None:
    """Сохраняет лист сравнения до/после/референс."""
    from PIL import ImageDraw, ImageFont

    cells = [
        (f'{title}: до', part_on_checkerboard(before)),
        (f'{title}: после', part_on_checkerboard(after)),
        (f'{title}: референс', ref_crop.convert('RGB')),
    ]
    sheet(cells, zoom, path, columns=3)


def save_silhouette_check(
    part: Image.Image,
    title: str,
    path: Path,
    zoom: float = 8.0,
) -> None:
    """Проверка силуэта: альфа-край крупным планом."""
    from PIL import ImageDraw, ImageFont

    alpha = np.asarray(part.getchannel('A'))
    height, width = alpha.shape
    # Находим границы альфы
    rows = np.any(alpha > 16, axis=1)
    cols = np.any(alpha > 16, axis=0)
    top = int(np.argmax(rows))
    bottom = height - int(np.argmax(rows[::-1]))
    left = int(np.argmax(cols))
    right = width - int(np.argmax(cols[::-1]))
    crop = part.crop((max(0, left - 2), max(0, top - 2), min(width, right + 2), min(height, bottom + 2)))
    cells = [
        (f'{title}: силуэт', part_on_checkerboard(crop)),
    ]
    sheet(cells, zoom, path, columns=1)


def repair_shin_r(part: Image.Image, reference: Image.Image) -> Image.Image:
    """Восстанавливает полноценную геометрию правой голени (shin-r).

    RGB уже корректен (совпадает с референсом 83.4%, 2221 пиксель с alpha=0).
    Нужно пересчитать альфу из референса по окну части (crop x=195..242, y=591..663).
    """
    # Положение части в референсе (из диагностики)
    ref_x, ref_y = 226, 308
    width, height = part.size  # 47x72

    # Берём референс в окне части
    ref_region = np.asarray(reference.crop((ref_x, ref_y, ref_x + width, ref_y + height)).convert('RGB'))

    # Создаём новую альфу: пиксель непрозрачен, если он не фон в референсе
    ref_min = ref_region.min(axis=2)
    ref_max = ref_region.max(axis=2)
    # Фон: светлый и почти нейтральный (стена)
    is_wall = (ref_min > 205) & ((ref_max - ref_min) < 42)

    # Имитируем логику GrabCut из prepare-miron-gera: полигон leg_r в окне
    # Но проще: используем маску из референса как эталон
    new_alpha = np.where(is_wall, 0, 255).astype(np.uint8)

    # Сохраняем RGB из текущей части (он уже правильный)
    part_rgb = np.asarray(part.convert('RGB'))

    # Собираем обратно
    new_pixels = np.dstack([part_rgb, new_alpha])
    return Image.fromarray(new_pixels, mode='RGBA')


def repair_shoulder_l(part: Image.Image) -> Image.Image:
    """Убирает halo и посторонние фрагменты из альфы shoulder-l.

    RGB совпадает с референсом 1:1 (matchScore 1.0, 0 изменённых пикселей).
    Дефект только в альфе: 23 пикселя стены + мелкие компоненты 19/3/2/1 px.
    """
    pixels = np.asarray(part.convert('RGBA')).copy()
    alpha = pixels[:, :, 3]

    # Удаляем все компоненты, кроме главной (area > 500)
    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 200).astype(np.uint8), 8)
    keep = np.zeros_like(alpha, dtype=bool)
    for index in range(1, count):
        area = int(stats[index, cv2.CC_STAT_AREA])
        if area > 500:
            keep[labels == index] = True
    # Остальное в 0
    new_alpha = np.where(keep, alpha, 0).astype(np.uint8)
    pixels[:, :, 3] = new_alpha
    return Image.fromarray(pixels, mode='RGBA')


def repair_upper_arm_l(part: Image.Image) -> Image.Image:
    """Убирает фрагменты стены из альфы upper-arm-l.

    RGB совпадает с референсом 1:1. В альфе 14 пикселей стены + компонента 5 px.
    """
    pixels = np.asarray(part.convert('RGBA')).copy()
    alpha = pixels[:, :, 3]

    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 200).astype(np.uint8), 8)
    keep = np.zeros_like(alpha, dtype=bool)
    for index in range(1, count):
        area = int(stats[index, cv2.CC_STAT_AREA])
        if area > 100:
            keep[labels == index] = True
    new_alpha = np.where(keep, alpha, 0).astype(np.uint8)
    pixels[:, :, 3] = new_alpha
    return Image.fromarray(pixels, mode='RGBA')


def repair_torso(part: Image.Image, reference: Image.Image) -> Image.Image:
    """Убирает левую полосу (фон стены, попавшую в полигон).

    Положение в референсе: offset (63, 157). Полоса — колонки части 0..24 -> холст 63..87.
    В референсе это стена (фона).
    """
    pixels = np.asarray(part.convert('RGBA')).copy()
    alpha = pixels[:, :, 3]
    width, height = part.size

    # Окно в референсе
    ref_x, ref_y = 63, 157
    ref_region = np.asarray(reference.crop((ref_x, ref_y, ref_x + width, ref_y + height)).convert('RGB'))

    # Детектим фон стены
    ref_min = ref_region.min(axis=2)
    ref_max = ref_region.max(axis=2)
    is_wall = (ref_min > 225) & ((ref_max - ref_min) < 22)

    # Маска альфы
    is_opaque = alpha > 128

    # Убираем непрозрачные пиксели, которые попали на фон стены
    new_alpha = alpha.copy()
    new_alpha[is_opaque & is_wall] = 0

    pixels[:, :, 3] = new_alpha
    return Image.fromarray(pixels, mode='RGBA')


def repair_hand_r(part: Image.Image, reference: Image.Image) -> Image.Image:
    """Удаляет чужой фрагмент левой кисти из правой кисти (hand-r).

    Вторая компонента (899 px, x=78..135 в части) лежит под диагональю скрещённых рук
    и является фрагментом левой кисти. hand-l уже содержит ту же левую кисть.
    """
    pixels = np.asarray(part.convert('RGBA')).copy()
    alpha = pixels[:, :, 3]

    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 200).astype(np.uint8), 8)
    # Главная компонента: ~2480 px, вторая: ~899 px справа (x > 70)
    keep = np.zeros_like(alpha, dtype=bool)
    for index in range(1, count):
        area = int(stats[index, cv2.CC_STAT_AREA])
        left = int(stats[index, cv2.CC_STAT_LEFT])
        # Оставляем только главную компоненту (слева, большую)
        if area > 1000 and left < 70:
            keep[labels == index] = True
    new_alpha = np.where(keep, alpha, 0).astype(np.uint8)
    pixels[:, :, 3] = new_alpha
    return Image.fromarray(pixels, mode='RGBA')


def repair_forearm_r(part: Image.Image) -> Image.Image:
    """forearm-r: RGB совпадает с референсом 1:0, альфа чистая. Ничего не делаем."""
    return part


def run_apply(reference: Image.Image, output: Path) -> dict:
    """Выполняет ремонт подтверждённых дефектов."""
    backup_dir = output / 'backup'
    backup_dir.mkdir(parents=True, exist_ok=True)

    repair_plan = [
        ('shin-r', repair_shin_r, {'reference': reference}, (195, 591, 47, 72)),
        ('shoulder-l', repair_shoulder_l, {}, (61, 172, 57, 26)),
        ('upper-arm-l', repair_upper_arm_l, {}, (61, 198, 57, 61)),
        ('torso', repair_torso, {'reference': reference}, (63, 157, 196, 404)),
        ('hand-r', repair_hand_r, {'reference': reference}, (91, 263, 135, 54)),
        ('forearm-r', repair_forearm_r, {}, (226, 263, 24, 54)),
    ]

    report = {'reference': str(REFERENCE_PATH), 'parts': {}}

    for part_id, repair_fn, kwargs, (rx, ry, rw, rh) in repair_plan:
        src_path = PARTS_DIR / f'miron-{part_id}.png'
        original = Image.open(src_path).convert('RGBA')

        # Бэкап
        shutil.copy2(src_path, backup_dir / f'miron-{part_id}.png')

        # Ремонт
        fixed = repair_fn(original, **kwargs)

        # Проверка размеров
        if fixed.size != original.size:
            raise RuntimeError(f'{part_id}: размер изменился {original.size} -> {fixed.size}')

        # Запись исправленного
        fixed.save(src_path, 'PNG')

        # Эталонный кроп референса
        ref_crop = reference.crop((rx, ry, rx + rw, ry + rh))

        # Evidence: до/после/референс
        save_evidence_sheet(
            original, fixed, ref_crop, part_id,
            output / f'evidence-{part_id}.png', zoom=5.0
        )

        # Evidence: прозрачный фон
        fixed_transparent = Image.new('RGBA', fixed.size, (0, 0, 0, 0))
        fixed_transparent.alpha_composite(fixed)
        fixed_transparent.save(output / f'transparent-{part_id}.png', 'PNG')

        # Evidence: силуэт
        save_silhouette_check(fixed, part_id, output / f'silhouette-{part_id}.png', zoom=8.0)

        # Статистика до/после
        before_stats = part_statistics(original)
        after_stats = part_statistics(fixed)
        report['parts'][part_id] = {
            'file': src_path.name,
            'size': list(fixed.size),
            'before': before_stats,
            'after': after_stats,
            'referenceCrop': [rx, ry, rw, rh],
        }

        print(f'  {part_id}: {before_stats["opaquePixels"]} -> {after_stats["opaquePixels"]} opaque, '
              f'{before_stats["componentCount"]} -> {after_stats["componentCount"]} components')

    return report


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--out', type=Path, default=ART_ROOT / 'quality' / 'r3-repair')
    arguments = parser.parse_args()

    reference = load_reference()
    manifest = read_json(ART_ROOT / 'manifest.json')
    miron = next(c for c in manifest['characters'] if c['characterId'] == 'miron')
    parts_by_id = {part['id']: part for part in miron['parts']}

    output = arguments.out
    output.mkdir(parents=True, exist_ok=True)

    if arguments.apply:
        print('=== РЕМОНТ (--apply) ===')
        repair_report = run_apply(reference, output)
        (output / 'repair-report.json').write_text(
            json.dumps(repair_report, ensure_ascii=False, indent=2) + '\n',
            encoding='utf-8',
        )
        print('Ремонт завершён. Отчёт:', output / 'repair-report.json')
    else:
        # Диагностика
        print('=== ДИАГНОСТИКА ===')
        report: dict = {'reference': str(REFERENCE_PATH), 'parts': {}}

        for part_id in ('shin-r', 'shoulder-l', 'upper-arm-l', 'torso', 'hand-r', 'forearm-r'):
            path = PARTS_DIR / f'miron-{part_id}.png'
            part = Image.open(path).convert('RGBA')
            offset_x, offset_y, score = locate_in_reference(part, reference)
            deviation = deviation_from_reference(part, reference, offset_x, offset_y)
            alpha = np.asarray(part.getchannel('A'))
            modified = int(((deviation > 24) & (alpha > 200)).sum())
            manifest_part = parts_by_id.get(part_id, {})
            report['parts'][part_id] = {
                'file': path.name,
                'manifestFile': manifest_part.get('name'),
                'manifestScale': manifest_part.get('scale'),
                'actualSize': [part.width, part.height],
                'expectedScaleForSize': round(part.width / (330 * 0.42), 6),
                'referenceOffset': [offset_x, offset_y],
                'matchScore': round(score, 4),
                'opaquePixelsChangedVsReference': modified,
                **part_statistics(part),
            }

        (output / 'diagnosis.json').write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + '\n',
            encoding='utf-8',
        )

        # Увеличенные листы для визуальной проверки дефектов.
        def part_image(name: str) -> Image.Image:
            image = Image.open(PARTS_DIR / name).convert('RGBA')
            board = checkerboard(image.size)
            board.alpha_composite(image)
            return board.convert('RGB')

        sheet(
            [
                ('референс: правая нога', reference.crop((140, 480, 280, 750))),
                ('v1 leg-r (бедро R)', part_image('miron-leg-r.png')),
                ('v1 leg-r-lower (голень R)', part_image('miron-leg-r-lower.png')),
                ('v1 leg-r-foot (стопа R)', part_image('miron-leg-r-foot.png')),
                ('v2 thigh-r', part_image('miron-thigh-r.png')),
                ('v2 knee-r', part_image('miron-knee-r.png')),
                ('v2 shin-r', part_image('miron-shin-r.png')),
            ],
            zoom=3.0,
            path=output / 'diagnosis-leg-r.png',
            columns=4,
        )

        sheet(
            [
                ('v1 arm-l-upper', part_image('miron-arm-l-upper.png')),
                ('v2 shoulder-l', part_image('miron-shoulder-l.png')),
                ('v2 upper-arm-l', part_image('miron-upper-arm-l.png')),
                ('v2 shoulder-r (контроль)', part_image('miron-shoulder-r.png')),
                ('v2 upper-arm-r (контроль)', part_image('miron-upper-arm-r.png')),
            ],
            zoom=5.0,
            path=output / 'diagnosis-shoulder-l.png',
            columns=3,
        )

        torso = Image.open(PARTS_DIR / 'miron-torso.png').convert('RGBA')
        sheet(
            [
                ('v1 torso целиком', part_image('miron-torso.png')),
                ('v1 torso: левый контур', torso.crop((0, 0, 90, torso.height))),
                ('v1 torso: низ', torso.crop((0, max(0, torso.height - 160), torso.width, torso.height))),
            ],
            zoom=3.0,
            path=output / 'diagnosis-torso.png',
            columns=3,
        )

        sheet(
            [
                ('v1 arm-r-lower', part_image('miron-arm-r-lower.png')),
                ('v2 forearm-r', part_image('miron-forearm-r.png')),
                ('v2 hand-r', part_image('miron-hand-r.png')),
                ('v2 hand-l (контроль)', part_image('miron-hand-l.png')),
            ],
            zoom=4.0,
            path=output / 'diagnosis-hand-r.png',
            columns=4,
        )

        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
