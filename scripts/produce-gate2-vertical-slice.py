#!/usr/bin/env python3
"""Производство Gate 2: вертикальный срез сцен 3-4 Episode 001.

Скрипт локально собирает коробку и SFX, генерирует временную озвучку Piper,
рисует 600 кадров 1920x1080 из утверждённых PNG-частей и кодирует MP4.
Основной production pipeline не изменяется.
"""

from __future__ import annotations

import hashlib
import json
import math
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera'
EPISODE = ROOT / 'episodes' / 'episode-001'
BOX_DIR = EPISODE / 'assets' / 'box'
AUDIO_DIR = EPISODE / 'audio' / 'gate2'
RENDER_DIR = EPISODE / 'renders' / 'gate2'
FRAMES_DIR = RENDER_DIR / 'frames'
QUALITY_DIR = EPISODE / 'quality' / 'gate2'
RECOVERED_DIR = QUALITY_DIR / 'recovered'

WIDTH = 1920
HEIGHT = 1080
FPS = 24
DURATION = 25.0
FRAME_COUNT = int(DURATION * FPS)
SAMPLE_RATE = 22050

PIPER_PY = ROOT / 'tools' / 'piper-venv' / 'Scripts' / 'python.exe'
PIPER_VOICES = ROOT / 'tools' / 'piper-voices'
VOICE_MODELS = {
    'miron': PIPER_VOICES / 'ru_RU-dmitri-medium' / 'ru_RU-dmitri-medium.onnx',
    'gera': PIPER_VOICES / 'ru_RU-irina-medium' / 'ru_RU-irina-medium.onnx',
}
VOICE_NAMES = {
    'miron': 'ru_RU-dmitri-medium',
    'gera': 'ru_RU-irina-medium',
}

FFMPEG = ROOT / 'tools' / 'ffmpeg-dist' / 'ffmpeg-9.1-essentials_build' / 'bin' / 'ffmpeg.exe'
FFPROBE = ROOT / 'tools' / 'ffmpeg-dist' / 'ffmpeg-9.1-essentials_build' / 'bin' / 'ffprobe.exe'

MANIFEST = json.loads((ART / 'manifest.json').read_text(encoding='utf-8'))
CHARACTERS = {c['characterId']: c for c in MANIFEST['characters']}

DIALOGUE: list[dict[str, Any]] = [
    {'id': 'g1', 'character': 'gera', 'start': 2.50, 'text': 'Ой. Там что-то стукнуло.'},
    {'id': 'm1', 'character': 'miron', 'start': 4.05, 'text': 'Видишь? Это робот проснулся.'},
    {'id': 'g2', 'character': 'gera', 'start': 6.10, 'text': 'А если это не робот?..'},
    {'id': 'm2', 'character': 'miron', 'start': 7.22, 'text': 'Тогда... это динозавр!'},
    {'id': 'g3', 'character': 'gera', 'start': 9.20, 'text': 'Динозавр?! Ладно. Открываем вместе.'},
    {'id': 'm3', 'character': 'miron', 'start': 12.00, 'text': 'Готов?'},
    {'id': 'g4', 'character': 'gera', 'start': 13.03, 'text': 'Готов.'},
]

# Позы заданы в градусах; отсутствующие кости наследуют предыдущий кадр.
MIRON_KEYS: list[dict[str, Any]] = [
    {'time': 0.00, 'bones': {}, 'root_dx': 0, 'root_dy': 0},
    {'time': 1.20, 'bones': {'shoulder-r': -8, 'upper-arm-r': -8, 'forearm-r': -4, 'head': 4}, 'root_dy': 2},
    {'time': 2.40, 'bones': {'shoulder-r': -6, 'upper-arm-r': -6, 'head': 3}, 'root_dy': 0},
    {'time': 3.60, 'bones': {'body': -5, 'neck': -4, 'head': -7, 'shoulder-l': 9, 'shoulder-r': -18, 'upper-arm-r': -12}, 'root_dy': -10},
    {'time': 4.05, 'bones': {'body': 1, 'neck': 2, 'head': 7, 'shoulder-l': 2, 'shoulder-r': -12, 'upper-arm-r': -7, 'forearm-r': -3}, 'root_dy': 1},
    {'time': 5.10, 'bones': {'head': 10, 'shoulder-r': -9}, 'root_dy': 0},
    {'time': 6.10, 'bones': {'head': 8, 'shoulder-r': -10}, 'root_dy': 0},
    {'time': 7.16, 'bones': {'head': 9, 'shoulder-r': -28, 'upper-arm-r': -18, 'forearm-r': 12, 'hand-r': -6}, 'root_dx': 4},
    {'time': 8.21, 'bones': {'head': 7, 'shoulder-r': -14, 'upper-arm-r': -8, 'forearm-r': 4}, 'root_dx': 0},
    {'time': 9.20, 'bones': {'head': 4, 'shoulder-r': -8}, 'root_dy': 0},
    {'time': 10.20, 'bones': {'body': -2, 'head': 5, 'shoulder-l': 5, 'shoulder-r': -10, 'upper-arm-l': -6, 'upper-arm-r': -8, 'forearm-r': -4}, 'root_dy': 6},
    {'time': 12.00, 'bones': {'body': -3, 'head': 4, 'shoulder-l': 6, 'shoulder-r': -11, 'upper-arm-l': -7, 'upper-arm-r': -9, 'forearm-l': -3, 'forearm-r': -5}, 'root_dy': 8},
    {'time': 14.10, 'bones': {'body': -2, 'head': 5, 'shoulder-r': -11}, 'root_dy': 6},
    {'time': 17.00, 'bones': {'body': -3, 'head': 3, 'shoulder-l': 7, 'shoulder-r': -12, 'upper-arm-l': -8, 'upper-arm-r': -10}, 'root_dy': 9},
    {'time': 20.00, 'bones': {'body': -4, 'head': 3, 'shoulder-l': 8, 'shoulder-r': -14, 'upper-arm-l': -9, 'upper-arm-r': -12, 'forearm-l': -5, 'forearm-r': -8, 'hand-r': -5}, 'root_dy': 11},
    {'time': 25.00, 'bones': {'body': -4, 'head': 3, 'shoulder-l': 8, 'shoulder-r': -14, 'upper-arm-l': -9, 'upper-arm-r': -12, 'forearm-l': -5, 'forearm-r': -8, 'hand-r': -5}, 'root_dy': 11},
]

GERA_KEYS: list[dict[str, Any]] = [
    {'time': 0.00, 'bones': {}, 'root_dx': 0, 'root_dy': 0},
    {'time': 1.00, 'bones': {'body': 3, 'head': 4, 'shoulder-l': -12, 'upper-arm-l': -10, 'forearm-l': -5, 'shoulder-r': 12, 'upper-arm-r': 10, 'forearm-r': 5}, 'root_dy': 5},
    {'time': 2.40, 'bones': {'body': 3, 'head': 3, 'shoulder-l': -12, 'upper-arm-l': -10, 'forearm-l': -5, 'shoulder-r': 12, 'upper-arm-r': 10, 'forearm-r': 5}, 'root_dy': 5},
    {'time': 3.60, 'bones': {'body': 1, 'head': -3, 'shoulder-l': -8, 'shoulder-r': 8}, 'root_dy': 0},
    {'time': 5.10, 'bones': {'body': 0, 'head': -10, 'shoulder-l': -4, 'shoulder-r': 4}, 'root_dx': 16},
    {'time': 6.10, 'bones': {'head': -12, 'shoulder-r': -6, 'upper-arm-r': -6}, 'root_dx': 16},
    {'time': 7.16, 'bones': {'head': -8, 'shoulder-r': -16, 'upper-arm-r': -10, 'forearm-r': 8}, 'root_dx': 14},
    {'time': 8.21, 'bones': {'body': -1, 'head': 5, 'shoulder-l': -6, 'shoulder-r': 6}, 'root_dx': 8},
    {'time': 9.20, 'bones': {'body': 2, 'head': 5, 'shoulder-l': -10, 'shoulder-r': 10}, 'root_dx': 4, 'root_dy': 4},
    {'time': 10.20, 'bones': {'body': 3, 'head': 4, 'shoulder-l': -11, 'upper-arm-l': -8, 'shoulder-r': 11, 'upper-arm-r': 8, 'forearm-r': 4}, 'root_dx': 0, 'root_dy': 6},
    {'time': 12.00, 'bones': {'body': 3, 'head': 4, 'shoulder-l': -11, 'upper-arm-l': -8, 'forearm-l': -4, 'shoulder-r': 11, 'upper-arm-r': 8, 'forearm-r': 4}, 'root_dy': 7},
    {'time': 14.10, 'bones': {'body': 2, 'head': 5}, 'root_dy': 5},
    {'time': 17.00, 'bones': {'body': 3, 'head': 3, 'shoulder-l': -11, 'upper-arm-l': -8, 'shoulder-r': 11, 'upper-arm-r': 8}, 'root_dy': 7},
    {'time': 20.00, 'bones': {'body': 3, 'head': 2, 'shoulder-l': -12, 'upper-arm-l': -9, 'forearm-l': -5, 'shoulder-r': 12, 'upper-arm-r': 9, 'forearm-r': 5}, 'root_dy': 8},
    {'time': 25.00, 'bones': {'body': 3, 'head': 2, 'shoulder-l': -12, 'upper-arm-l': -9, 'forearm-l': -5, 'shoulder-r': 12, 'upper-arm-r': 9, 'forearm-r': 5}, 'root_dy': 8},
]

CHAR_LAYOUT = {
    'miron': {'center_x': 880, 'center_y': 500, 'scale': 1.15, 'keys': MIRON_KEYS},
    'gera': {'center_x': 1100, 'center_y': 500, 'scale': 1.00, 'keys': GERA_KEYS},
}

BOX = {'x': 990, 'y': 840, 'width': 220, 'height': 140}

FACE_KEYS = {
    'miron': [
        {'time': 0.0, 'expression': None, 'eyebrow': False},
        {'time': 3.55, 'expression': 'expression-surprise', 'eyebrow': False},
        {'time': 4.05, 'expression': 'expression-displeased', 'eyebrow': True},
        {'time': 8.21, 'expression': 'expression-displeased', 'eyebrow': True},
        {'time': 9.20, 'expression': None, 'eyebrow': False},
        {'time': 20.00, 'expression': None, 'eyebrow': False},
    ],
    'gera': [
        {'time': 0.0, 'expression': None, 'eyebrow': False},
        {'time': 2.42, 'expression': 'expression-surprise', 'eyebrow': False},
        {'time': 4.20, 'expression': 'eyebrow-question', 'eyebrow': True},
        {'time': 8.21, 'expression': 'expression-surprise', 'eyebrow': False},
        {'time': 9.20, 'expression': None, 'eyebrow': False},
        {'time': 12.00, 'expression': None, 'eyebrow': False},
    ],
}

BLINK_WINDOWS = {
    'miron': [(3.62, 0.18), (10.55, 0.18), (16.45, 0.18)],
    'gera': [(2.48, 0.18), (8.28, 0.18), (15.10, 0.18)],
}


def ensure_dirs() -> None:
    for path in (BOX_DIR, AUDIO_DIR, RENDER_DIR, FRAMES_DIR, QUALITY_DIR, RECOVERED_DIR):
        path.mkdir(parents=True, exist_ok=True)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def ease_ratio(value: float) -> float:
    value = min(1.0, max(0.0, value))
    return value * value * (3 - 2 * value)


def normalize_keys(keys: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    bones: dict[str, float] = {}
    root_dx = 0
    root_dy = 0
    for key in keys:
        bones = {**bones, **key['bones']}
        root_dx = key.get('root_dx', root_dx)
        root_dy = key.get('root_dy', root_dy)
        result.append({
            'time': float(key['time']),
            'bones': dict(bones),
            'root_dx': root_dx,
            'root_dy': root_dy,
        })
    return result


def sample_keys(keys: list[dict[str, Any]], time: float) -> dict[str, Any]:
    if time <= keys[0]['time']:
        return {k: v for k, v in keys[0].items() if k != 'time'}
    for index in range(len(keys) - 1):
        left, right = keys[index], keys[index + 1]
        if left['time'] <= time <= right['time']:
            span = right['time'] - left['time']
            ratio = ease_ratio((time - left['time']) / span) if span > 0 else 1.0
            bones = {}
            for name, left_value in left['bones'].items():
                right_value = right['bones'].get(name, left_value)
                bones[name] = left_value + (right_value - left_value) * ratio
            return {
                'bones': bones,
                'root_dx': left['root_dx'] + (right['root_dx'] - left['root_dx']) * ratio,
                'root_dy': left['root_dy'] + (right['root_dy'] - left['root_dy']) * ratio,
            }
    return {k: v for k, v in keys[-1].items() if k != 'time'}


def sample_face(keys: list[dict[str, Any]], time: float) -> dict[str, Any]:
    current = keys[0]
    for key in keys:
        if key['time'] <= time:
            current = key
        else:
            break
    return current


def blink_stage(character: str, time: float) -> int:
    for center, length in BLINK_WINDOWS[character]:
        if center <= time <= center + length:
            position = (time - center) / length
            if position < 0.25:
                return 1
            if position < 0.5:
                return 2
            if position < 0.75:
                return 3
            return 4
    return 0


def load_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), 'rb') as handle:
        raw = handle.readframes(handle.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def write_wav(path: Path, samples: np.ndarray) -> None:
    clipped = np.clip(samples, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), 'wb') as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(pcm.tobytes())


def generate_voices() -> dict[str, Any]:
    info: dict[str, Any] = {}
    for line in DIALOGUE:
        slug = f"{line['id']}-{line['character']}"
        path = AUDIO_DIR / f'{slug}.wav'
        command = [
            str(PIPER_PY), '-m', 'piper', '-m', str(VOICE_MODELS[line['character']]),
            '-f', str(path), '--length-scale', '1.35', '--sentence-silence', '0.08', '-q',
        ]
        result = subprocess.run(command, input=(line['text'] + '\n').encode('utf-8'), capture_output=True)
        if result.returncode != 0:
            raise RuntimeError(f"Piper failed for {slug}: {result.stderr[-500:]!r}")
        samples = load_wav(path)
        info[line['id']] = {
            'character': line['character'],
            'text': line['text'],
            'voiceModel': VOICE_NAMES[line['character']],
            'startSeconds': line['start'],
            'durationSeconds': len(samples) / SAMPLE_RATE,
            'endSeconds': line['start'] + len(samples) / SAMPLE_RATE,
            'file': str(path.relative_to(ROOT)).replace('\\', '/'),
            'temporary': True,
        }
    return info


def generate_sfx() -> None:
    rng = np.random.default_rng(46)
    length = int(SAMPLE_RATE * 1.2)
    noise = rng.normal(0, 0.22, length)
    envelope = np.sin(np.linspace(0, math.pi, length)) ** 2
    shake = noise * envelope
    write_wav(AUDIO_DIR / 'sfx-shake.wav', shake)

    length = int(SAMPLE_RATE * 0.45)
    t = np.arange(length) / SAMPLE_RATE
    knock = np.sin(2 * math.pi * 92 * t) * np.exp(-t * 16)
    knock += 0.35 * np.sin(2 * math.pi * 210 * t) * np.exp(-t * 24)
    write_wav(AUDIO_DIR / 'sfx-knock.wav', knock)

    length = int(SAMPLE_RATE * 1.0)
    t = np.arange(length) / SAMPLE_RATE
    creak = np.sin(2 * math.pi * (180 - 70 * t) * t) * np.exp(-t * 4) * 0.22
    creak += rng.normal(0, 0.03, length) * np.exp(-t * 5)
    write_wav(AUDIO_DIR / 'sfx-open.wav', creak)


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    name = 'arialbd.ttf' if bold else 'arial.ttf'
    path = Path('C:/Windows/Fonts') / name
    if path.exists():
        return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def create_box_assets() -> None:
    width, height = BOX['width'], BOX['height']
    label = 'НЕ ОТКРЫВАТЬ'

    base = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(base)
    draw.rounded_rectangle((2, 30, width - 2, height - 2), radius=10, fill=(196, 141, 76, 255), outline=(92, 58, 30, 255), width=4)
    draw.polygon([(8, 34), (width - 8, 34), (width - 18, 58), (18, 58)], fill=(174, 119, 58, 255))
    draw.line((width // 2, 34, width // 2, height - 4), fill=(168, 112, 55, 160), width=3)
    draw.rectangle((26, 78, width - 26, 116), fill=(244, 226, 184, 255), outline=(92, 58, 30, 255), width=3)
    draw.text((width // 2, 97), label, font=font(17), fill=(168, 42, 38, 255), anchor='mm')
    base.save(BOX_DIR / 'box-closed.png')

    open_base = base.copy()
    draw = ImageDraw.Draw(open_base)
    draw.polygon([(10, 32), (width - 10, 32), (width - 22, 64), (22, 64)], fill=(54, 35, 24, 255))
    open_base.save(BOX_DIR / 'box-open-base.png')

    lid = Image.new('RGBA', (width, 58), (0, 0, 0, 0))
    draw = ImageDraw.Draw(lid)
    draw.rounded_rectangle((2, 2, width - 2, 52), radius=8, fill=(210, 154, 86, 255), outline=(92, 58, 30, 255), width=4)
    draw.rectangle((width // 2 - 30, 4, width // 2 + 30, 16), fill=(226, 182, 116, 255), outline=(92, 58, 30, 255), width=2)
    lid.save(BOX_DIR / 'box-lid.png')


class PartCache:
    """Кэш утверждённых PNG-частей, масштабированных под размер сцены."""

    def __init__(self, character: str, scale: float) -> None:
        self.character = character
        self.scale = scale
        document = CHARACTERS[character]
        self.images: dict[str, Image.Image] = {}
        self.meta: dict[str, dict[str, Any]] = {}
        for item in document['parts'] + document['overlays']:
            part_id = item['id']
            path = ART / 'parts' / item['name']
            if not path.exists():
                continue
            image = Image.open(path).convert('RGBA')
            if scale != 1.0:
                size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
                image = image.resize(size, Image.Resampling.LANCZOS)
            self.images[part_id] = image
            self.meta[part_id] = item

    def draw(
        self,
        canvas: Image.Image,
        part_id: str,
        bone_positions: dict[str, tuple[float, float]],
        bone_angles: dict[str, float],
        opacity: float = 1.0,
        override_position: tuple[float, float] | None = None,
        override_angle: float | None = None,
    ) -> tuple[float, float] | None:
        image = self.images.get(part_id)
        meta = self.meta.get(part_id)
        if image is None or meta is None:
            return None
        bone_id = meta['boneId']
        if bone_id not in bone_positions and override_position is None:
            return None
        angle = override_angle if override_angle is not None else bone_angles.get(bone_id, 0.0)
        pivot_x = image.width * meta['pivotX']
        pivot_y = image.height * meta['pivotY']
        rotated = image.rotate(-angle, resample=Image.Resampling.BICUBIC, expand=False) if angle else image
        bx, by = override_position if override_position is not None else bone_positions[bone_id]
        x = bx - pivot_x
        y = by - pivot_y
        if opacity < 1.0:
            alpha = rotated.getchannel('A').point(lambda value: int(value * opacity))
            rotated = rotated.copy()
            rotated.putalpha(alpha)
        canvas.paste(rotated, (int(round(x)), int(round(y))), rotated)
        return (float(x + pivot_x), float(y + pivot_y))


CACHE = {
    'miron': PartCache('miron', CHAR_LAYOUT['miron']['scale']),
    'gera': PartCache('gera', CHAR_LAYOUT['gera']['scale']),
}


def bone_positions_for(character: str, pose: dict[str, Any]) -> tuple[dict[str, tuple[float, float]], dict[str, float]]:
    document = CHARACTERS[character]
    layout = CHAR_LAYOUT[character]
    canvas_w = document['canvas']['width']
    canvas_h = document['canvas']['height']
    angles = {bone['id']: 0.0 for bone in document['bones']}
    for bone_id, value in pose['bones'].items():
        if bone_id in angles:
            angles[bone_id] = value

    positions: dict[str, tuple[float, float]] = {}
    accumulated: dict[str, float] = {}

    def calc(bone_id: str, parent_position: tuple[float, float] | None, parent_angle: float) -> None:
        bone = next(item for item in document['bones'] if item['id'] == bone_id)
        angle = angles.get(bone_id, 0.0) + parent_angle
        accumulated[bone_id] = angle
        if parent_position is None:
            x = canvas_w * bone['offsetX']
            y = canvas_h * bone['offsetY']
        else:
            offset_x = canvas_w * bone['offsetX'] * 0.3
            offset_y = canvas_h * bone['offsetY'] * 0.3
            radians = math.radians(parent_angle)
            x = parent_position[0] + offset_x * math.cos(radians) - offset_y * math.sin(radians)
            y = parent_position[1] + offset_x * math.sin(radians) + offset_y * math.cos(radians)
        world_x = layout['center_x'] + pose['root_dx'] + (x - canvas_w / 2) * layout['scale']
        world_y = layout['center_y'] + pose['root_dy'] + (y - canvas_h / 2) * layout['scale']
        positions[bone_id] = (world_x, world_y)
        for child in document['bones']:
            if child['parentId'] == bone_id:
                calc(child['id'], (x, y), angle)

    calc('body', None, 0.0)
    return positions, accumulated


def box_state(time: float) -> dict[str, Any]:
    shake_dx = 0.0
    shake_rot = 0.0
    if 1.20 <= time < 2.40:
        progress = (time - 1.20) / 1.20
        shake_dx = math.sin(progress * math.pi * 6) * 9 * (1 - progress * 0.25)
        shake_rot = math.sin(progress * math.pi * 6) * 1.4
    lid_angle = 0.0
    if time >= 20.0:
        lid_angle = min(1.0, (time - 20.0) / 5.0) * 18.0
    return {
        'x': BOX['x'] + shake_dx,
        'y': BOX['y'],
        'rotation': shake_rot,
        'lidAngle': lid_angle,
        'shaking': 1.20 <= time < 2.40,
    }


def draw_shadow(frame: Image.Image, center_x: float, center_y: float, width: int, height: int, opacity: int) -> None:
    shadow = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(shadow)
    draw.ellipse((4, 4, width - 4, height - 4), fill=(30, 22, 18, opacity))
    shadow = shadow.filter(ImageFilter.GaussianBlur(12))
    frame.paste(shadow, (int(center_x - width / 2), int(center_y - height / 2)), shadow)


def draw_box(frame: Image.Image, state: dict[str, Any]) -> None:
    x, y = state['x'], state['y']
    width, height = BOX['width'], BOX['height']
    base_name = 'box-open-base.png' if state['lidAngle'] > 0 else 'box-closed.png'
    base = Image.open(BOX_DIR / base_name).convert('RGBA')
    if state['rotation']:
        base = base.rotate(-state['rotation'], resample=Image.Resampling.BICUBIC, expand=False)
    frame.paste(base, (int(x - width / 2), int(y - height / 2)), base)

    if state['lidAngle'] <= 0:
        return
    lid = Image.open(BOX_DIR / 'box-lid.png').convert('RGBA')
    pivot_x, pivot_y = lid.width / 2, lid.height - 4
    lid = lid.rotate(-state['lidAngle'], resample=Image.Resampling.BICUBIC, expand=False)
    frame.paste(lid, (int(x - pivot_x), int(y - height / 2 + 17 - pivot_y)), lid)


def speech_open(line_id: str, time: float) -> bool:
    for line in DIALOGUE:
        if line['id'] != line_id:
            continue
        path = AUDIO_DIR / f"{line['id']}-{line['character']}.wav"
        if not path.exists():
            return False
        samples = load_wav(path)
        offset = int((time - line['start']) * SAMPLE_RATE)
        if offset < 0 or offset >= len(samples):
            return False
        window = samples[max(0, offset - 220):offset + 220]
        if window.size == 0:
            return False
        rms = float(np.sqrt(np.mean(window ** 2)))
        return rms > 0.035
    return False


def draw_character(
    frame: Image.Image,
    character: str,
    time: float,
    box: dict[str, Any],
) -> dict[str, Any]:
    layout = CHAR_LAYOUT[character]
    pose = sample_keys(normalize_keys(layout['keys']), time)
    positions, angles = bone_positions_for(character, pose)
    cache = CACHE[character]

    pin_hands: dict[str, tuple[float, float, float]] = {}
    if character == 'gera':
        if 0.95 <= time <= 3.70:
            pin_hands['hand-l'] = (box['x'] - 92, box['y'] - 48, -12)
            pin_hands['hand-r'] = (box['x'] + 92, box['y'] - 48, 12)
        elif 9.40 <= time <= 25.0:
            pin_hands['hand-l'] = (box['x'] - 96, box['y'] - 30, -10)
            pin_hands['hand-r'] = (box['x'] + 96, box['y'] - 30, 10)
    else:
        if 10.00 <= time <= 25.0:
            pin_hands['hand-l'] = (box['x'] - 56, box['y'] - 58 + box['lidAngle'] * 0.8, -6)
            pin_hands['hand-r'] = (box['x'] + 56, box['y'] - 58 + box['lidAngle'] * 0.8, 6)

    hidden_parts = set(pin_hands)
    for item in CHARACTERS[character]['parts']:
        part_id = item['id']
        if part_id in hidden_parts:
            continue
        cache.draw(frame, part_id, positions, angles)

    face = sample_face(FACE_KEYS[character], time)
    stage = blink_stage(character, time)
    active_line = next((line for line in DIALOGUE if line['character'] == character and line['start'] <= time <= line['start'] + 1.3), None)
    mouth = 'mouth-open' if active_line and speech_open(active_line['id'], time) else 'mouth-closed'
    overlays: list[str] = []
    if stage:
        overlays.append(f'blink-stage-{stage}' if stage < 4 else 'blink')
    else:
        if face.get('expression') and face['expression'] != 'eyebrow-question':
            overlays.append(face['expression'])
        if face.get('eyebrow'):
            overlays.append('eyebrow-question')
    overlays.append(mouth)
    for overlay in overlays:
        cache.draw(frame, overlay, positions, angles)

    for part_id, (px, py, angle) in pin_hands.items():
        cache.draw(frame, part_id, positions, angles, override_position=(px, py), override_angle=angle)

    return {
        'pose': pose,
        'headAngle': angles.get('head', 0.0),
        'bodyAngle': angles.get('body', 0.0),
        'expression': face.get('expression'),
        'mouth': mouth,
        'blinkStage': stage,
        'pinnedHands': sorted(pin_hands),
    }


def render_frame(index: int) -> dict[str, Any]:
    time = index / FPS
    frame = Image.new('RGBA', (WIDTH, HEIGHT), (0, 0, 0, 255))
    background = Image.open(ART / 'scene' / 'playroom-background.png').convert('RGBA')
    frame.paste(background, (0, 0))

    box = box_state(time)
    draw_shadow(frame, 880, 920, 300, 80, 70)
    draw_shadow(frame, 1100, 915, 270, 76, 70)
    draw_shadow(frame, box['x'], 928, 300, 70, 90)
    draw_box(frame, box)

    miron = draw_character(frame, 'miron', time, box)
    gera = draw_character(frame, 'gera', time, box)

    frame.convert('RGB').save(FRAMES_DIR / f'{index:04d}.png', optimize=True)
    return {
        'frame': index,
        'timeSeconds': round(time, 4),
        'box': {key: round(value, 3) if isinstance(value, float) else value for key, value in box.items()},
        'miron': {key: (round(value, 3) if isinstance(value, float) else value) for key, value in miron.items() if key != 'pose'},
        'gera': {key: (round(value, 3) if isinstance(value, float) else value) for key, value in gera.items() if key != 'pose'},
    }


def mix_audio(voice_info: dict[str, Any]) -> None:
    total = int(DURATION * SAMPLE_RATE)
    mix = np.zeros(total, dtype=np.float32)
    for line_id, info in voice_info.items():
        samples = load_wav(Path(ROOT) / info['file'])
        start = int(info['startSeconds'] * SAMPLE_RATE)
        end = min(total, start + len(samples))
        mix[start:end] += samples[:end - start] * 0.9

    for file_name, start_seconds, gain in [
        ('sfx-shake.wav', 1.20, 0.45),
        ('sfx-knock.wav', 2.42, 0.70),
        ('sfx-open.wav', 20.00, 0.35),
    ]:
        samples = load_wav(AUDIO_DIR / file_name)
        start = int(start_seconds * SAMPLE_RATE)
        end = min(total, start + len(samples))
        mix[start:end] += samples[:end - start] * gain

    peak = float(np.max(np.abs(mix))) if mix.size else 0.0
    if peak > 0.98:
        mix = mix * (0.98 / peak)
    write_wav(AUDIO_DIR / 'gate2-mix.wav', mix)


def encode_video() -> dict[str, Any]:
    output = RENDER_DIR / 'gate2-vertical-slice.mp4'
    command = [
        str(FFMPEG), '-y', '-v', 'error',
        '-framerate', str(FPS), '-i', str(FRAMES_DIR / '%04d.png'),
        '-i', str(AUDIO_DIR / 'gate2-mix.wav'),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
        '-shortest', '-movflags', '+faststart', str(output),
    ]
    result = subprocess.run(command, capture_output=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg failed: {result.stderr[-1000:]!r}")

    probe = subprocess.run(
        [str(FFPROBE), '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(output)],
        capture_output=True, text=True,
    )
    if probe.returncode != 0:
        raise RuntimeError(f"FFprobe failed: {probe.stderr[-1000:]}")
    data = json.loads(probe.stdout)
    (QUALITY_DIR / 'ffprobe.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    return {'path': str(output.relative_to(ROOT)).replace('\\', '/'), 'sizeBytes': output.stat().st_size, 'probe': data}


def write_timelines(voice_info: dict[str, Any], frame_log: list[dict[str, Any]]) -> None:
    timelines = {
        'characterAnimation': {
            'durationSeconds': DURATION,
            'fps': FPS,
            'miron': {'layout': CHAR_LAYOUT['miron'], 'keyframes': MIRON_KEYS},
            'gera': {'layout': CHAR_LAYOUT['gera'], 'keyframes': GERA_KEYS},
        },
        'box': {
            'durationSeconds': DURATION,
            'object': BOX,
            'events': [
                {'time': 0.95, 'event': 'hands approach'},
                {'time': 1.20, 'event': 'shake start'},
                {'time': 2.40, 'event': 'shake end and knock'},
                {'time': 10.20, 'event': 'preparation hands on box'},
                {'time': 20.00, 'event': 'lid starts lifting'},
                {'time': 25.00, 'event': 'cut before reveal'},
            ],
        },
        'faceGaze': {
            'expressionKeys': FACE_KEYS,
            'blinkWindows': BLINK_WINDOWS,
            'gazeRule': 'Поворот головы задаётся костью head; отдельные глазные яблоки не используются.',
        },
        'voiceSync': voice_info,
    }
    for name, data in timelines.items():
        (QUALITY_DIR / f'{name}-timeline.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')

    (QUALITY_DIR / 'frame-log.json').write_text(json.dumps(frame_log, ensure_ascii=False, indent=2), encoding='utf-8')


def write_asset_list() -> None:
    assets: list[dict[str, Any]] = []
    for document in MANIFEST['characters']:
        for item in document['parts'] + document['overlays']:
            path = ART / 'parts' / item['name']
            if path.exists():
                assets.append({'path': str(path.relative_to(ROOT)).replace('\\', '/'), 'role': item['id'], 'character': document['characterId']})
    assets.append({'path': str((ART / 'scene' / 'playroom-background.png').relative_to(ROOT)).replace('\\', '/'), 'role': 'background'})
    for path in sorted(BOX_DIR.glob('*.png')):
        assets.append({'path': str(path.relative_to(ROOT)).replace('\\', '/'), 'role': 'box-prop'})
    for path in sorted(AUDIO_DIR.glob('*.wav')):
        assets.append({'path': str(path.relative_to(ROOT)).replace('\\', '/'), 'role': 'audio'})
    for item in assets:
        path = ROOT / item['path']
        if path.exists():
            item['sha256'] = sha256(path)
    (QUALITY_DIR / 'asset-list.json').write_text(json.dumps(assets, ensure_ascii=False, indent=2), encoding='utf-8')


def copy_recovered_docs() -> None:
    source = Path(r'C:\Users\user\AppData\Local\Temp\opencode\recovered')
    mapping = {
        'SCRIPT.md.0.md': 'SCRIPT.recovered.md',
        'SCENE_BREAKDOWN.md.0.md': 'SCENE_BREAKDOWN.recovered.md',
        'STORYBOARD.md.0.md': 'STORYBOARD.recovered.md',
    }
    for source_name, target_name in mapping.items():
        path = source / source_name
        if path.exists():
            (RECOVERED_DIR / target_name).write_text(path.read_text(encoding='utf-8'), encoding='utf-8')
    note = (
        '# Восстановленные тексты Gate 1\n\n'
        'Файлы на диске повреждены заменой кириллицы на `?`. Копии ниже восстановлены '
        'из журнала сессии OpenCode и использованы только как источник утверждённых реплик.\n'
    )
    (RECOVERED_DIR / 'README.md').write_text(note, encoding='utf-8')


def write_report(voice_info: dict[str, Any], encode_info: dict[str, Any]) -> None:
    probe = encode_info['probe']
    video_stream = next(stream for stream in probe['streams'] if stream['codec_type'] == 'video')
    format_info = probe['format']
    lines = [
        '# SPEC 047 — Gate 2 report',
        '',
        '## TECHNICAL STATUS',
        '',
        f"- Видео: `{encode_info['path']}`",
        f"- Размер: {video_stream.get('width')}x{video_stream.get('height')}, {video_stream.get('r_frame_rate')}, H.264, {format_info.get('duration')} с",
        f"- Кадры: {FRAME_COUNT} PNG в `episodes/episode-001/renders/gate2/frames/`",
        '- Аудио: 7 временных реплик Piper + 3 локальных SFX, сведены в `gate2-mix.wav`',
        '- Использованы manifest v2, 62 PNG-части, boneRoles, playroom background',
        '- Коробка — отдельный объект с таймлайном тряски, контакта и начала открытия',
        '- Проверка ffprobe: `quality/gate2/ffprobe.json`',
        '- Тесты и линтеры основного репозитория не изменяются; Gate 2 использует отдельный локальный рендер',
        '',
        '## ARTISTIC STATUS: ожидает оценки владельца',
        '',
        '## KNOWN LIMITATIONS',
        '',
        '- Голоса Piper временные и используются только для тайминга, лип-синка и монтажа.',
        '- Лип-синк работает через оверлеи mouth-open/mouth-closed; язык и зубы не выделены.',
        '- Выражения surprise/displeased процедурные, унаследованы от SPEC 045.',
        '- Контакт рук с коробкой реализован через привязку кистей к точкам предмета; основная система рига production pipeline не изменялась.',
        '- Финальный кадр останавливается на начале открытия; носок и реакция на него не показываются.',
        '- Исходные документы Gate 1 на диске повреждены кодировкой; восстановленные копии лежат в `quality/gate2/recovered/`.',
        '',
    ]
    (QUALITY_DIR / 'GATE2_REPORT.md').write_text('\n'.join(lines), encoding='utf-8')


def main() -> None:
    ensure_dirs()
    copy_recovered_docs()
    create_box_assets()
    generate_sfx()
    voice_info = generate_voices()
    mix_audio(voice_info)

    frame_log: list[dict[str, Any]] = []
    for index in range(FRAME_COUNT):
        frame_log.append(render_frame(index))
        if (index + 1) % 120 == 0:
            print(f"frames {index + 1}/{FRAME_COUNT}")

    write_timelines(voice_info, frame_log)
    write_asset_list()
    encode_info = encode_video()
    write_report(voice_info, encode_info)
    print(json.dumps({'video': encode_info['path'], 'bytes': encode_info['sizeBytes'], 'frames': FRAME_COUNT}, ensure_ascii=False))


if __name__ == '__main__':
    main()
