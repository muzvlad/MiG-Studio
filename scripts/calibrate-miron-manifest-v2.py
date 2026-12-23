#!/usr/bin/env python3
"""Калибровка transform-данных manifest v2 (Мирон) под канонический риг.

Спецификация 049, этап R2. Скрипт не придумывает значения: каждое число
выводится из двух источников фактов.

1. Калиброванный манифест v1 — эталон анатомии, проверенный контрольным
   рендером R1 (`quality/r1-control-v1`). Из него берутся анатомические точки
   (плечо, локоть, запястье, бедро, колено, голеностоп, шея, голова) и
   калибровка масштабов частей.
2. Реальные PNG частей v2 и точные окна нарезки из
   `scripts/split-miron-gera-parts-v2.py`. Нарезка — буквальный crop исходных
   PNG v1, поэтому положение каждого фрагмента на холсте вычисляется, а не
   оценивается.

Канонические формулы (см. `packages/shared/src/rig.ts` и
`workers/media-worker/src/scene-compositor.ts`):

- Кость. Pivot — в долях холста. Корневая кость: pivot = (offsetX, offsetY).
  Дочерняя: pivot = pivot родителя + R(угла родителя) · (offsetX · W · scale
  родителя, offsetY · H · scale родителя); угол = угол родителя + собственный
  угол; scale = scale родителя · собственный scale. В нейтральной позе углы и
  масштабы нулевые, поэтому поворот не влияет на расчёт.
- Часть. Опорная точка (anchor) = pivot кости + R(угла кости) · (offsetX · W ·
  scale кости, offsetY · H · scale кости); угол части = угол кости + rotation;
  итоговый scale части = scale кости · scale части.
- Рисование. Ширина части в холсте = W · PART_WIDTH_RATIO (0.42) · scale
  части; высота сохраняет пропорции PNG; опорная точка части (pivotX · ширина,
  pivotY · высота) помещается в anchor; поворот идёт вокруг anchor.

Три разные сущности, которые нельзя смешивать:

- offset кости — сдвиг pivot кости относительно pivot родителя (доля холста);
- pivot части — точка внутри PNG, которая совмещается с anchor;
- offset части — сдвиг anchor относительно pivot кости (доля холста).

Правило калибровки:

- pivot кости = анатомический сустав, названный ролью кости; offset кости
  выводится из разницы pivot'ов родителя и ребёнка;
- pivot части = тот же анатомический сустав в координатах PNG части; offset
  части = 0, потому что anchor части совпадает с pivot кости;
- scale части = натуральная ширина PNG / (W · 0.42): в калиброванном v1 каждая
  часть рисуется в натуральных пикселях, и v2-части — буквальные crop тех же
  PNG, поэтому правило «1:1 к пикселям PNG» сохраняет и размер, и положение.
"""

from __future__ import annotations

import argparse
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
ART_ROOT = REPO_ROOT / 'docs' / 'art' / 'characters' / 'miron-gera'
PARTS_DIR = ART_ROOT / 'parts'
MANIFEST_PATH = ART_ROOT / 'manifest.json'
REFERENCE_PATH = ART_ROOT / 'quality' / 'r1-control-v1' / 'manifest-v1.json'

PART_WIDTH_RATIO = 0.42

# Окна нарезки частей v2 (`scripts/split-miron-gera-parts-v2.py`, `process_miron`).
# Ось: vertical — разрез по горизонтали (сверху/снизу), horizontal — по вертикали
# (слева/справа). Доля — от размера исходного PNG; конкретный пиксель реза
# считается так же, как в скрипте нарезки: int(round(доля · размер)).
SPLITS: dict[str, tuple[str, str, float, str]] = {
    'shoulder-l': ('arm-l-upper', 'vertical', 0.30, 'top'),
    'upper-arm-l': ('arm-l-upper', 'vertical', 0.30, 'bottom'),
    'forearm-l': ('arm-l-lower', 'horizontal', 0.15, 'left'),
    'hand-l': ('arm-l-lower', 'horizontal', 0.15, 'right'),
    'shoulder-r': ('arm-r-upper', 'vertical', 0.30, 'top'),
    'upper-arm-r': ('arm-r-upper', 'vertical', 0.30, 'bottom'),
    'forearm-r': ('arm-r-lower', 'horizontal', 0.85, 'right'),
    'hand-r': ('arm-r-lower', 'horizontal', 0.85, 'left'),
    'thigh-l': ('leg-l', 'vertical', 0.45, 'top'),
    'knee-l': ('leg-l', 'vertical', 0.45, 'bottom'),
    'shin-l': ('leg-l-lower', 'vertical', 0.65, 'top'),
    'foot-l': ('leg-l-foot', 'whole', 0.0, 'whole'),
    'thigh-r': ('leg-r', 'vertical', 0.45, 'top'),
    'knee-r': ('leg-r', 'vertical', 0.45, 'bottom'),
    'shin-r': ('leg-r-lower', 'vertical', 0.65, 'top'),
    'foot-r': ('leg-r-foot', 'whole', 0.0, 'whole'),
    'head': ('head', 'whole', 0.0, 'whole'),
    'torso': ('torso', 'whole', 0.0, 'whole'),
    'neck': ('neck', 'whole', 0.0, 'whole'),
}

# Суставы и точки v1: имя точки → кость калиброванного манифеста v1.
# Pivot кости v1 и есть анатомический сустав: он откалиброван под
# production-рендер и проверен контрольным кадром R1.
V1_JOINT_BONES: dict[str, str] = {
    'body': 'body',
    'head': 'head',
    'shoulder-l': 'arm-l-upper',
    'elbow-l': 'arm-l-lower',
    'wrist-l': 'arm-l-hand',
    'shoulder-r': 'arm-r-upper',
    'elbow-r': 'arm-r-lower',
    'wrist-r': 'arm-r-hand',
    'hip-l': 'leg-l',
    'knee-l': 'leg-l-lower',
    'ankle-l': 'leg-l-foot',
    'hip-r': 'leg-r',
    'knee-r': 'leg-r-lower',
    'ankle-r': 'leg-r-foot',
}

# Кости v2: идентификатор → (родитель, анатомическая точка, обоснование).
# Родитель и роль сохраняются: меняются только значения transform.
V2_BONES: dict[str, tuple[str | None, str, str]] = {
    'body': (None, 'body', 'корень персонажа; pivot = точка тела v1'),
    'neck': ('body', 'neck', 'шейный сустав: точка крепления шеи к корпусу (anchor части шеи v1)'),
    'head': ('neck', 'head', 'pivot головы v1: ось поворота головы (шея)'),
    'shoulder-l': ('body', 'shoulder-l', 'плечевой сустав: pivot кости arm-l-upper v1'),
    'upper-arm-l': ('shoulder-l', 'shoulder-l', 'верхняя рука вращается в плече; pivot = плечевой сустав'),
    'forearm-l': ('upper-arm-l', 'elbow-l', 'предплечье вращается в локте; pivot = pivot arm-l-lower v1'),
    'hand-l': ('forearm-l', 'wrist-l', 'кисть вращается в запястье; pivot = pivot arm-l-hand v1'),
    'shoulder-r': ('body', 'shoulder-r', 'плечевой сустав: pivot кости arm-r-upper v1'),
    'upper-arm-r': ('shoulder-r', 'shoulder-r', 'верхняя рука вращается в плече; pivot = плечевой сустав'),
    'forearm-r': ('upper-arm-r', 'elbow-r', 'предплечье вращается в локте; pivot = pivot arm-r-lower v1'),
    'hand-r': ('forearm-r', 'wrist-r', 'кисть вращается в запястье; pivot = pivot arm-r-hand v1'),
    'thigh-l': ('body', 'hip-l', 'бедренный сустав: pivot кости leg-l v1'),
    'knee-l': ('thigh-l', 'knee-l', 'колено вращается в коленном суставе; pivot = pivot leg-l-lower v1'),
    'shin-l': ('knee-l', 'knee-l', 'голень вращается в колене; pivot = коленный сустав'),
    'foot-l': ('shin-l', 'ankle-l', 'стопа вращается в голеностопе; pivot = pivot leg-l-foot v1'),
    'thigh-r': ('body', 'hip-r', 'бедренный сустав: pivot кости leg-r v1'),
    'knee-r': ('thigh-r', 'knee-r', 'колено вращается в коленном суставе; pivot = pivot leg-r-lower v1'),
    'shin-r': ('knee-r', 'knee-r', 'голень вращается в колене; pivot = коленный сустав'),
    'foot-r': ('shin-r', 'ankle-r', 'стопа вращается в голеностопе; pivot = pivot leg-r-foot v1'),
}

# Части v2: идентификатор → (кость-двигатель, анатомическая точка, обоснование).
# Кость-двигатель — та кость, поворот которой двигает часть. Часть, жёстко
# связанная с другой частью по линии реза, делит с ней и кость, и anchor:
# иначе на линии реза появится зазор.
V2_PARTS: dict[str, tuple[str, str, str]] = {
    'shoulder-l': (
        'upper-arm-l',
        'shoulder-l',
        'плечевой сустав ниже нижней границы crop: часть вращается вокруг сустава',
    ),
    'upper-arm-l': (
        'upper-arm-l',
        'shoulder-l',
        'верхняя рука вращается в плече; pivot = плечевой сустав внутри PNG',
    ),
    'forearm-l': (
        'forearm-l',
        'elbow-l',
        'предплечье вращается в локте; pivot = локтевой сустав внутри PNG',
    ),
    'hand-l': (
        'hand-l',
        'wrist-l',
        'кисть вращается в запястье; pivot = запястный сустав внутри PNG',
    ),
    'shoulder-r': (
        'upper-arm-r',
        'shoulder-r',
        'плечевой сустав ниже нижней границы crop: часть вращается вокруг сустава',
    ),
    'upper-arm-r': (
        'upper-arm-r',
        'shoulder-r',
        'верхняя рука вращается в плече; pivot = плечевой сустав внутри PNG',
    ),
    'forearm-r': (
        'forearm-r',
        'elbow-r',
        'предплечье вращается в локте; pivot = локтевой сустав внутри PNG',
    ),
    'hand-r': (
        'hand-r',
        'wrist-r',
        'кисть вращается в запястье; pivot = запястный сустав внутри PNG',
    ),
    'thigh-l': (
        'thigh-l',
        'hip-l',
        'бедро вращается в тазобедренном суставе; pivot = сустав внутри PNG',
    ),
    'knee-l': (
        'thigh-l',
        'hip-l',
        'нижняя часть бедра жёстко связана с бедром по линии реза: та же кость и тот же anchor',
    ),
    'shin-l': (
        'shin-l',
        'knee-l',
        'голень вращается в колене; pivot = коленный сустав внутри PNG',
    ),
    'foot-l': (
        'foot-l',
        'ankle-l',
        'стопа не нарезалась: pivot и масштаб перенесены из калиброванного v1',
    ),
    'thigh-r': (
        'thigh-r',
        'hip-r',
        'бедро вращается в тазобедренном суставе; pivot = сустав внутри PNG',
    ),
    'knee-r': (
        'thigh-r',
        'hip-r',
        'нижняя часть бедра жёстко связана с бедром по линии реза: та же кость и тот же anchor',
    ),
    'shin-r': (
        'shin-r',
        'knee-r',
        'голень вращается в колене; pivot = коленный сустав внутри PNG',
    ),
    'foot-r': (
        'foot-r',
        'ankle-r',
        'стопа не нарезалась: pivot и масштаб перенесены из калиброванного v1',
    ),
}

# Части, которые не нарезались заново: их калибровка в v1 уже верна, значения
# переносятся из v1 (значения v2 совпадали с ними с точностью округления).
# Стопы в этот список не входят: их crop совпадает с частью v1 целиком, поэтому
# они считаются общим правилом нарезки.
UNCHANGED_PARTS = ('head', 'torso')


@dataclass(frozen=True)
class Rect:
    """Прямоугольник в пикселях холста персонажа."""

    x: float
    y: float
    width: float
    height: float

    @property
    def right(self) -> float:
        return self.x + self.width

    @property
    def bottom(self) -> float:
        return self.y + self.height

    def inside(self, canvas_width: float, canvas_height: float, tolerance: float = 0.51) -> bool:
        return (
            self.x >= -tolerance
            and self.y >= -tolerance
            and self.right <= canvas_width + tolerance
            and self.bottom <= canvas_height + tolerance
        )


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8'))


def png_size(path: Path) -> tuple[int, int]:
    with Image.open(path) as image:
        return image.size


def canonical_bone_pivots(
    bones: Iterable[dict],
    canvas_width: float,
    canvas_height: float,
) -> dict[str, tuple[float, float]]:
    """Pivot каждой кости в пикселях холста по формуле `rig.ts`."""
    by_id = {bone['id']: bone for bone in bones}
    pivots: dict[str, tuple[float, float]] = {}

    def resolve(bone_id: str) -> tuple[float, float]:
        if bone_id in pivots:
            return pivots[bone_id]
        bone = by_id[bone_id]
        offset_x = bone['offsetX'] * canvas_width
        offset_y = bone['offsetY'] * canvas_height
        parent_id = bone.get('parentId')
        if parent_id is None:
            pivot = (offset_x, offset_y)
        else:
            parent_x, parent_y = resolve(parent_id)
            pivot = (parent_x + offset_x, parent_y + offset_y)
        pivots[bone_id] = pivot
        return pivot

    for bone in bones:
        resolve(bone['id'])
    return pivots


def canonical_part_rect(
    part: dict,
    bone_pivot: tuple[float, float],
    image_size: tuple[int, int],
    canvas_width: float,
    canvas_height: float,
) -> Rect:
    """Прямоугольник части на холсте по формуле `scene-compositor.ts`."""
    draw_width = canvas_width * PART_WIDTH_RATIO * part['scale']
    draw_height = draw_width * image_size[1] / image_size[0]
    anchor_x = bone_pivot[0] + part['offsetX'] * canvas_width
    anchor_y = bone_pivot[1] + part['offsetY'] * canvas_height
    return Rect(
        anchor_x - part['pivotX'] * draw_width,
        anchor_y - part['pivotY'] * draw_height,
        draw_width,
        draw_height,
    )


def crop_window(
    image_size: tuple[int, int],
    axis: str,
    fraction: float,
    side: str,
) -> tuple[int, int, int, int]:
    """Окно crop в пикселях исходного PNG — так же, как в скрипте нарезки."""
    width, height = image_size
    if axis == 'whole':
        return (0, 0, width, height)
    if axis == 'vertical':
        cut = max(1, min(height - 1, int(round(fraction * height))))
        return (0, 0, width, cut) if side == 'top' else (0, cut, width, height - cut)
    cut = max(1, min(width - 1, int(round(fraction * width))))
    return (0, 0, cut, height) if side == 'left' else (cut, 0, width - cut, height)


def neck_joint(
    v1_character: dict,
    canvas_width: float,
    canvas_height: float,
) -> tuple[float, float]:
    """Шейный сустав: anchor части шеи v1 (точка крепления шеи к корпусу)."""
    pivots = canonical_bone_pivots(v1_character['bones'], canvas_width, canvas_height)
    body_x, body_y = pivots['body']
    neck = next(part for part in v1_character['parts'] if part['id'] == 'neck')
    return (
        body_x + neck['offsetX'] * canvas_width,
        body_y + neck['offsetY'] * canvas_height,
    )


def part_snapshot(part: dict) -> dict:
    """Снимок transform-данных части для отчёта «было → стало»."""
    return {
        'boneId': part['boneId'],
        'pivotX': part['pivotX'],
        'pivotY': part['pivotY'],
        'offsetX': part['offsetX'],
        'offsetY': part['offsetY'],
        'scale': part['scale'],
        'zIndex': part['zIndex'],
        'opacity': part.get('opacity', 1),
    }


def build_calibration(
    manifest: dict,
    reference: dict,
) -> tuple[dict, dict]:
    """Собирает обновлённый манифест и факты калибровки."""
    v2_character = next(c for c in manifest['characters'] if c['characterId'] == 'miron')
    v1_character = next(c for c in reference['characters'] if c['characterId'] == 'miron')
    canvas_width = float(v2_character['canvas']['width'])
    canvas_height = float(v2_character['canvas']['height'])

    v1_pivots = canonical_bone_pivots(v1_character['bones'], canvas_width, canvas_height)
    v1_parts = {part['id']: part for part in v1_character['parts']}
    v1_sizes = {
        part_id: png_size(ART_ROOT / part['path'])
        for part_id, part in v1_parts.items()
    }
    v1_rects = {
        part_id: canonical_part_rect(
            part,
            v1_pivots[part['boneId']],
            v1_sizes[part_id],
            canvas_width,
            canvas_height,
        )
        for part_id, part in v1_parts.items()
    }

    # Факт 1: в калиброванном v1 каждая часть рисуется в натуральных пикселях.
    native_deltas = {
        part_id: round(rect.width - v1_sizes[part_id][0], 6)
        for part_id, rect in v1_rects.items()
    }
    for part_id, delta in native_deltas.items():
        if abs(delta) > 0.51:
            raise RuntimeError(
                f'Правило «1:1 к пикселям PNG» не выполняется для части {part_id}: '
                f'ширина в кадре {v1_rects[part_id].width:.3f} px, PNG {v1_sizes[part_id][0]} px'
            )

    joints: dict[str, tuple[float, float]] = {
        name: v1_pivots[bone_id]
        for name, bone_id in V1_JOINT_BONES.items()
    }
    joints['neck'] = neck_joint(v1_character, canvas_width, canvas_height)

    # Окна нарезки v2 в координатах холста: crop исходного PNG v1.
    crop_rects: dict[str, Rect] = {}
    crop_sources: dict[str, str] = {}
    for part_id, (source_id, axis, fraction, side) in SPLITS.items():
        window = crop_window(v1_sizes[source_id], axis, fraction, side)
        source_rect = v1_rects[source_id]
        crop_rects[part_id] = Rect(
            source_rect.x + window[0],
            source_rect.y + window[1],
            window[2],
            window[3],
        )
        if axis == 'whole':
            crop_sources[part_id] = f'исходная часть v1 без нарезки: {v1_parts[source_id]["path"]}'
        else:
            crop_sources[part_id] = (
                f'crop из {v1_parts[source_id]["path"]} '
                f'({axis} {fraction:g}, {side}) → окно {window} px'
            )

    bone_pivots: dict[str, tuple[float, float]] = {}
    bone_changes: list[dict] = []
    v2_bones = {bone['id']: bone for bone in v2_character['bones']}
    for bone_id, (parent_id, joint_name, reason) in V2_BONES.items():
        bone_pivots[bone_id] = joints[joint_name]
        bone = v2_bones[bone_id]
        pivot_x, pivot_y = bone_pivots[bone_id]
        if parent_id is None:
            offset_x = pivot_x / canvas_width
            offset_y = pivot_y / canvas_height
        else:
            parent_x, parent_y = bone_pivots[parent_id]
            offset_x = (pivot_x - parent_x) / canvas_width
            offset_y = (pivot_y - parent_y) / canvas_height
        before = {
            'parentId': bone.get('parentId'),
            'offsetX': bone['offsetX'],
            'offsetY': bone['offsetY'],
            'rotation': bone.get('rotation', 0),
        }
        if bone.get('parentId') != parent_id:
            raise RuntimeError(
                f'Родитель кости {bone_id} в манифесте v2 ({bone.get("parentId")}) '
                f'не совпадает с ожидаемым ({parent_id})'
            )
        bone['offsetX'] = offset_x
        bone['offsetY'] = offset_y
        bone_changes.append({
            'id': bone_id,
            'before': before,
            'after': {
                'parentId': parent_id,
                'offsetX': round(offset_x, 6),
                'offsetY': round(offset_y, 6),
                'rotation': before['rotation'],
            },
            'joint': joint_name,
            'jointPx': [round(pivot_x, 3), round(pivot_y, 3)],
            'reason': reason,
            'source': (
                'калиброванный манифест v1: кость '
                f'{V1_JOINT_BONES.get(joint_name, "anchor части neck")}'
            ),
        })

    part_changes: list[dict] = []
    v2_parts = {part['id']: part for part in v2_character['parts']}
    for part_id, (bone_id, joint_name, reason) in V2_PARTS.items():
        part = v2_parts[part_id]
        crop_rect = crop_rects[part_id]
        image_size = png_size(PARTS_DIR / part['name'])
        if (image_size[0], image_size[1]) != (int(crop_rect.width), int(crop_rect.height)):
            raise RuntimeError(
                f'PNG части {part_id} ({image_size[0]}×{image_size[1]}) не совпадает '
                f'с окном нарезки {int(crop_rect.width)}×{int(crop_rect.height)}'
            )
        joint_x, joint_y = joints[joint_name]
        bone_pivot = bone_pivots[bone_id]
        pivot_x = (joint_x - crop_rect.x) / crop_rect.width
        pivot_y = (joint_y - crop_rect.y) / crop_rect.height
        offset_x = (joint_x - bone_pivot[0]) / canvas_width
        offset_y = (joint_y - bone_pivot[1]) / canvas_height
        scale = image_size[0] / (canvas_width * PART_WIDTH_RATIO)
        before = part_snapshot(part)
        part['boneId'] = bone_id
        part['pivotX'] = pivot_x
        part['pivotY'] = pivot_y
        part['offsetX'] = offset_x
        part['offsetY'] = offset_y
        part['scale'] = scale
        part_changes.append({
            'id': part_id,
            'before': before,
            'after': part_snapshot(part),
            'joint': joint_name,
            'jointPx': [round(joint_x, 3), round(joint_y, 3)],
            'jointInsideCrop': (
                crop_rect.x <= joint_x <= crop_rect.right
                and crop_rect.y <= joint_y <= crop_rect.bottom
            ),
            'imageSize': [image_size[0], image_size[1]],
            'cropRect': {
                'x': round(crop_rect.x, 3),
                'y': round(crop_rect.y, 3),
                'width': round(crop_rect.width, 3),
                'height': round(crop_rect.height, 3),
            },
            'reason': reason,
            'source': crop_sources[part_id],
        })

    # Части, не нарезавшиеся заново: калибровка v1 переносится точно.
    for part_id in UNCHANGED_PARTS:
        part = v2_parts[part_id]
        source = v1_parts[part_id]
        before = part_snapshot(part)
        part['pivotX'] = source['pivotX']
        part['pivotY'] = source['pivotY']
        part['offsetX'] = source['offsetX']
        part['offsetY'] = source['offsetY']
        part['scale'] = source['scale']
        part_changes.append({
            'id': part_id,
            'before': before,
            'after': part_snapshot(part),
            'joint': 'v1',
            'jointPx': None,
            'jointInsideCrop': None,
            'imageSize': list(png_size(PARTS_DIR / part['name'])),
            'cropRect': None,
            'reason': (
                'часть не нарезалась заново: калибровка v1 уже верна, '
                'значения перенесены без округления'
            ),
            'source': f'калиброванный манифест v1: {v1_parts[part_id]["path"]}',
        })

    # Часть шеи: в v2 она переведена с кости корпуса на кость шеи, поэтому её
    # смещение обнуляется; pivot и масштаб остаются калиброванными v1.
    neck_part = v2_parts['neck']
    neck_before = part_snapshot(neck_part)
    neck_source = v1_parts['neck']
    neck_part['boneId'] = 'neck'
    neck_part['pivotX'] = neck_source['pivotX']
    neck_part['pivotY'] = neck_source['pivotY']
    neck_part['offsetX'] = 0.0
    neck_part['offsetY'] = 0.0
    neck_part['scale'] = neck_source['scale']
    part_changes.append({
        'id': 'neck',
        'before': neck_before,
        'after': part_snapshot(neck_part),
        'joint': 'neck',
        'jointPx': [round(joints['neck'][0], 3), round(joints['neck'][1], 3)],
        'jointInsideCrop': None,
        'imageSize': list(png_size(PARTS_DIR / neck_part['name'])),
        'cropRect': None,
        'reason': (
            'в v2 часть переведена с кости корпуса на кость шеи: смещение обнулено, '
            'anchor = pivot кости шеи; pivot и масштаб — калибровка v1'
        ),
        'source': f'калиброванный манифест v1: {neck_source["path"]}',
    })

    # Лицевые накладки: размеры совпадают с головой, калибровка та же.
    overlay_changes: list[dict] = []
    v1_overlays = {overlay['id']: overlay for overlay in v1_character.get('overlays', [])}
    v1_head = v1_parts['head']
    for overlay in v2_character.get('overlays', []):
        before = part_snapshot(overlay)
        overlay['boneId'] = 'head'
        overlay['pivotX'] = v1_head['pivotX']
        overlay['pivotY'] = v1_head['pivotY']
        overlay['offsetX'] = v1_head['offsetX']
        overlay['offsetY'] = v1_head['offsetY']
        overlay['scale'] = v1_head['scale']
        known = overlay['id'] in v1_overlays
        overlay_changes.append({
            'id': overlay['id'],
            'before': before,
            'after': part_snapshot(overlay),
            'reason': (
                'накладка вырезана из того же PNG головы: pivot, смещение и масштаб '
                '= калибровка головы v1'
            ),
            'source': (
                'калиброванный манифест v1: часть головы '
                + ('(накладка v1)' if known else '(накладки в v1 нет, размер = размер головы)')
            ),
        })

    facts = {
        'canvas': {'width': canvas_width, 'height': canvas_height},
        'partWidthRatio': PART_WIDTH_RATIO,
        'jointsPx': {
            name: [round(value[0], 3), round(value[1], 3)]
            for name, value in sorted(joints.items())
        },
        'v1PartRects': {
            part_id: {
                'x': round(rect.x, 3),
                'y': round(rect.y, 3),
                'width': round(rect.width, 3),
                'height': round(rect.height, 3),
            }
            for part_id, rect in sorted(v1_rects.items())
        },
        'v1NativeDeltaPx': native_deltas,
        'cropRects': {
            part_id: {
                'x': round(crop_rect.x, 3),
                'y': round(crop_rect.y, 3),
                'width': round(crop_rect.width, 3),
                'height': round(crop_rect.height, 3),
            }
            for part_id, crop_rect in sorted(crop_rects.items())
        },
    }
    return manifest, {
        'facts': facts,
        'bones': bone_changes,
        'parts': part_changes,
        'overlays': overlay_changes,
    }


def verify_calibration(
    manifest: dict,
    original: dict,
    reference: dict,
    report: dict,
) -> dict:
    """Проверяет откалиброванный манифест каноническими формулами."""
    v2_character = next(c for c in manifest['characters'] if c['characterId'] == 'miron')
    original_character = next(c for c in original['characters'] if c['characterId'] == 'miron')
    v1_character = next(c for c in reference['characters'] if c['characterId'] == 'miron')
    canvas_width = float(v2_character['canvas']['width'])
    canvas_height = float(v2_character['canvas']['height'])

    pivots = canonical_bone_pivots(v2_character['bones'], canvas_width, canvas_height)
    v1_pivots = canonical_bone_pivots(v1_character['bones'], canvas_width, canvas_height)
    v1_parts = {part['id']: part for part in v1_character['parts']}
    v1_sizes = {
        part_id: png_size(ART_ROOT / part['path'])
        for part_id, part in v1_parts.items()
    }
    v1_rects = {
        part_id: canonical_part_rect(
            part,
            v1_pivots[part['boneId']],
            v1_sizes[part_id],
            canvas_width,
            canvas_height,
        )
        for part_id, part in v1_parts.items()
    }

    errors: list[str] = []
    outside: list[str] = []
    rects: dict[str, dict] = {}
    for part in v2_character['parts']:
        bone_pivot = pivots.get(part['boneId'])
        if bone_pivot is None:
            errors.append(f'Часть «{part["id"]}» привязана к несуществующей кости.')
            continue
        size = png_size(PARTS_DIR / part['name'])
        rect = canonical_part_rect(part, bone_pivot, size, canvas_width, canvas_height)
        rects[part['id']] = {
            'x': round(rect.x, 3),
            'y': round(rect.y, 3),
            'width': round(rect.width, 3),
            'height': round(rect.height, 3),
        }
        if not rect.inside(canvas_width, canvas_height):
            outside.append(part['id'])
        for value in (
            part['pivotX'], part['pivotY'], part['offsetX'], part['offsetY'],
            part['scale'], part.get('rotation', 0), part.get('opacity', 1),
        ):
            if not math.isfinite(value):
                errors.append(f'Часть «{part["id"]}» содержит нечисловое значение.')

    for bone in v2_character['bones']:
        for value in (bone['offsetX'], bone['offsetY'], bone.get('rotation', 0)):
            if not math.isfinite(value):
                errors.append(f'Кость «{bone["id"]}» содержит нечисловое значение.')
        pivot = pivots[bone['id']]
        if not (0 <= pivot[0] <= canvas_width and 0 <= pivot[1] <= canvas_height):
            errors.append(
                f'Pivot кости «{bone["id"]}» вне холста: '
                f'({pivot[0]:.2f}, {pivot[1]:.2f})'
            )

    # Иерархия: без циклов, каждый родитель существует.
    parents = {bone['id']: bone.get('parentId') for bone in v2_character['bones']}
    for bone_id, parent_id in parents.items():
        visited = {bone_id}
        cursor = parent_id
        while cursor is not None:
            if cursor in visited:
                errors.append(f'Цикл в дереве костей, начинающийся с «{bone_id}».')
                break
            visited.add(cursor)
            cursor = parents.get(cursor)
        if parent_id is not None and parent_id not in parents:
            errors.append(
                f'Кость «{bone_id}» ссылается на несуществующего родителя «{parent_id}».'
            )

    # Геометрия частей v2 совпадает с геометрией частей v1: сборка не смещается.
    crop_by_part = report['facts']['cropRects']
    geometry_deltas: list[dict] = []
    max_delta = 0.0
    for part_id, crop in crop_by_part.items():
        if part_id not in rects:
            continue
        rect = rects[part_id]
        delta_x = abs(rect['x'] - crop['x'])
        delta_y = abs(rect['y'] - crop['y'])
        delta_w = abs(rect['width'] - crop['width'])
        delta_h = abs(rect['height'] - crop['height'])
        max_delta = max(max_delta, delta_x, delta_y, delta_w, delta_h)
        geometry_deltas.append({
            'id': part_id,
            'deltaXPx': round(delta_x, 4),
            'deltaYPx': round(delta_y, 4),
            'deltaWidthPx': round(delta_w, 4),
            'deltaHeightPx': round(delta_h, 4),
        })

    # Накладки лица совпадают с головой.
    head_rect = rects.get('head')
    overlay_deltas: list[dict] = []
    for overlay in v2_character.get('overlays', []):
        bone_pivot = pivots.get(overlay['boneId'])
        if bone_pivot is None or head_rect is None:
            continue
        size = png_size(PARTS_DIR / overlay['name'])
        rect = canonical_part_rect(overlay, bone_pivot, size, canvas_width, canvas_height)
        overlay_deltas.append({
            'id': overlay['id'],
            'deltaXPx': round(abs(rect.x - head_rect['x']), 4),
            'deltaYPx': round(abs(rect.y - head_rect['y']), 4),
        })

    # zIndex и прозрачность не менялись.
    z_index_changes: list[str] = []
    opacity_changes: list[str] = []
    before_parts = {part['id']: part for part in original_character['parts']}
    for part in v2_character['parts']:
        before = before_parts.get(part['id'])
        if before is None:
            continue
        if before['zIndex'] != part['zIndex']:
            z_index_changes.append(part['id'])
        if before.get('opacity', 1) != part.get('opacity', 1):
            opacity_changes.append(part['id'])
    before_overlays = {overlay['id']: overlay for overlay in original_character.get('overlays', [])}
    for overlay in v2_character.get('overlays', []):
        before = before_overlays.get(overlay['id'])
        if before is None:
            continue
        if before['zIndex'] != overlay['zIndex']:
            z_index_changes.append(overlay['id'])
        if before.get('opacity', 1) != overlay.get('opacity', 1):
            opacity_changes.append(overlay['id'])

    # Геру не трогаем.
    other_changed: list[str] = []
    original_others = {
        character['characterId']: character
        for character in original['characters']
        if character['characterId'] != 'miron'
    }
    for character in manifest['characters']:
        if character['characterId'] == 'miron':
            continue
        source = original_others.get(character['characterId'])
        if source is None or json.dumps(source, sort_keys=True) != json.dumps(character, sort_keys=True):
            other_changed.append(character['characterId'])

    return {
        'errors': errors,
        'partsOutsideCanvas': outside,
        'maxGeometryDeltaPx': round(max_delta, 4),
        'geometryDeltas': geometry_deltas,
        'overlayDeltas': overlay_deltas,
        'zIndexChanged': z_index_changes,
        'opacityChanged': opacity_changes,
        'otherCharactersChanged': other_changed,
        'partRects': rects,
        'bonePivots': {
            bone_id: [round(value[0], 3), round(value[1], 3)]
            for bone_id, value in pivots.items()
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--manifest', type=Path, default=MANIFEST_PATH)
    parser.add_argument('--reference', type=Path, default=REFERENCE_PATH)
    parser.add_argument('--out', type=Path, required=True)
    arguments = parser.parse_args()

    original = load_json(arguments.manifest)
    reference = load_json(arguments.reference)
    calibrated, report = build_calibration(json.loads(json.dumps(original)), reference)
    verification = verify_calibration(calibrated, original, reference, report)

    arguments.out.parent.mkdir(parents=True, exist_ok=True)
    arguments.out.write_text(
        json.dumps(calibrated, ensure_ascii=False, indent=2),
        encoding='utf-8',
    )

    payload = {
        'spec': 'SPEC 049, R2',
        'character': 'miron',
        'sourceManifest': str(arguments.manifest).replace('\\', '/'),
        'referenceManifest': str(arguments.reference).replace('\\', '/'),
        'outputManifest': str(arguments.out).replace('\\', '/'),
        'canonicalMath': {
            'bone': 'pivot = pivot родителя + R(угла родителя) · (offsetX · W · scale, offsetY · H · scale)',
            'part': 'anchor = pivot кости + R(угла кости) · (offsetX · W · scale, offsetY · H · scale)',
            'draw': 'ширина = W · 0.42 · scale части; высота по пропорциям PNG; поворот вокруг anchor',
            'units': 'offset кости и offset части — доли холста; pivot части — доли размера PNG',
        },
        **report,
        'verification': verification,
    }
    report_path = arguments.out.with_name('calibration-report.json')
    report_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    print(f'Откалиброванный манифест: {arguments.out}')
    print(f'Отчёт калибровки: {report_path}')
    print(
        'Проверка: ошибок — {errors}, частей вне холста — {outside}, '
        'максимальное расхождение геометрии — {delta} px, '
        'изменено zIndex — {z}, opacity — {o}'.format(
            errors=len(verification['errors']),
            outside=len(verification['partsOutsideCanvas']),
            delta=verification['maxGeometryDeltaPx'],
            z=len(verification['zIndexChanged']),
            o=len(verification['opacityChanged']),
        )
    )
    for error in verification['errors']:
        print(f'  ОШИБКА: {error}')


if __name__ == '__main__':
    main()
