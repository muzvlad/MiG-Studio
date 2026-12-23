#!/usr/bin/env python3
"""Генерация поз-листов и контактных листов для SPEC 045."""

from pathlib import Path
import json

from PIL import Image, ImageDraw, ImageFont

ART_ROOT = Path(__file__).resolve().parents[1] / 'docs' / 'art' / 'characters' / 'miron-gera'
PARTS_DIR = ART_ROOT / 'parts'
MANIFEST_PATH = ART_ROOT / 'manifest.json'
PREVIEWS_DIR = ART_ROOT / 'previews'
PREVIEWS_DIR.mkdir(exist_ok=True)


def load_manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))


def load_part(char_key: str, part_id: str) -> Image.Image | None:
    part_path = PARTS_DIR / f'{char_key}-{part_id}.png'
    if not part_path.exists():
        return None
    return Image.open(part_path).convert('RGBA')


def get_char_data(manifest: dict, char_key: str) -> dict:
    return next(c for c in manifest['characters'] if c['characterId'] == char_key)


def compose_character(
    char_data: dict,
    parts_dict: dict[str, Image.Image],
    pose: str = 'neutral',
) -> Image.Image:
    """Собирает персонажа в заданной позе."""
    canvas_w = char_data['canvas']['width']
    canvas_h = char_data['canvas']['height']
    canvas = Image.new('RGBA', (canvas_w, canvas_h), (0, 0, 0, 0))
    
    # Углы для поз
    angles = {bone['id']: 0.0 for bone in char_data['bones']}
    
    if pose == 'neutral':
        pass
    elif pose == 'left_arm_up':
        angles['shoulder-l'] = -60
        angles['upper-arm-l'] = -20
        angles['forearm-l'] = 10
        angles['hand-l'] = 5
    elif pose == 'right_arm_up':
        angles['shoulder-r'] = 60
        angles['upper-arm-r'] = 20
        angles['forearm-r'] = -10
        angles['hand-r'] = -5
    elif pose == 'both_arms_up':
        angles['shoulder-l'] = -60
        angles['upper-arm-l'] = -20
        angles['forearm-l'] = 10
        angles['hand-l'] = 5
        angles['shoulder-r'] = 60
        angles['upper-arm-r'] = 20
        angles['forearm-r'] = -10
        angles['hand-r'] = -5
    elif pose == 'head_turn_left':
        angles['head'] = -15
    elif pose == 'head_turn_right':
        angles['head'] = 15
    elif pose == 'head_tilt':
        angles['head'] = 10
        angles['neck'] = 5
    elif pose == 'left_leg_bend':
        angles['thigh-l'] = 45
        angles['knee-l'] = 45
        angles['shin-l'] = 0
    elif pose == 'right_leg_bend':
        angles['thigh-r'] = -45
        angles['knee-r'] = 45
        angles['shin-r'] = 0
    elif pose == 'combined':
        angles['shoulder-l'] = -45
        angles['upper-arm-l'] = -15
        angles['head'] = -10
        angles['thigh-r'] = -30
        angles['knee-r'] = 30
    elif pose == 'blink':
        # Будет обработано отдельно через overlays
        pass
    
    # Вычисляем позиции боунсов (упрощённо)
    bone_positions = {}
    bone_angles = {}
    
    def compute_bone_pos(bone_id: str, parent_pos: tuple[float, float] | None, parent_angle: float = 0.0):
        bone = next(b for b in char_data['bones'] if b['id'] == bone_id)
        angle = angles.get(bone_id, 0.0) + parent_angle
        bone_angles[bone_id] = angle
        
        if parent_pos is None:
            # Корневой боунс
            pos = (canvas_w * bone['offsetX'], canvas_h * bone['offsetY'])
        else:
            # Относительно родителя - упрощённо используем offset как вектор
            # В реальности нужны длины костей, но для превью приблизим
            pos = (
                parent_pos[0] + canvas_w * bone['offsetX'] * 0.3,
                parent_pos[1] + canvas_h * bone['offsetY'] * 0.3,
            )
        bone_positions[bone_id] = pos
        
        for child in char_data['bones']:
            if child['parentId'] == bone_id:
                compute_bone_pos(child['id'], pos, angle)
    
    compute_bone_pos('body', None)
    
    # Порядок отрисовки по zIndex
    all_items = []
    for part in char_data['parts']:
        all_items.append(('part', part))
    for overlay in char_data['overlays']:
        all_items.append(('overlay', overlay))
    
    all_items.sort(key=lambda x: x[1]['zIndex'])
    
    for item_type, item in all_items:
        part_id = item['id']
        if part_id not in parts_dict:
            continue
        img = parts_dict[part_id]
        bone_id = item['boneId']
        
        if bone_id not in bone_positions:
            continue
        
        # Поворот части
        angle = bone_angles.get(bone_id, 0.0)
        if angle != 0:
            # Поворот вокруг пивота
            pivot_x = img.width * item['pivotX']
            pivot_y = img.height * item['pivotY']
            img = rotate_about_pivot(img, (pivot_x, pivot_y), angle)
        
        # Позиция на холсте
        pos = bone_positions[bone_id]
        pivot_x = img.width * item['pivotX']
        pivot_y = img.height * item['pivotY']
        canvas.alpha_composite(
            img,
            (int(pos[0] - pivot_x), int(pos[1] - pivot_y))
        )
    
    return canvas


def rotate_about_pivot(image: Image.Image, pivot: tuple[float, float], angle: float) -> Image.Image:
    """Поворачивает RGBA-изображение вокруг указанной точки."""
    import numpy as np
    import cv2
    
    radians = np.deg2rad(angle)
    matrix = np.array([
        [np.cos(radians), np.sin(radians), 0.0],
        [-np.sin(radians), np.cos(radians), 0.0],
    ], dtype=np.float64)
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


def build_contact_sheet(char_key: str, char_data: dict, parts_dict: dict) -> Image.Image:
    """Создаёт контактный лист со всеми частями тела."""
    poses = [
        ('Neutral', 'neutral'),
        ('Left Arm Up', 'left_arm_up'),
        ('Right Arm Up', 'right_arm_up'),
        ('Both Arms Up', 'both_arms_up'),
        ('Head Turn Left', 'head_turn_left'),
        ('Head Turn Right', 'head_turn_right'),
        ('Head Tilt', 'head_tilt'),
        ('Left Leg Bend', 'left_leg_bend'),
        ('Right Leg Bend', 'right_leg_bend'),
        ('Combined', 'combined'),
    ]
    
    cell_w = char_data['canvas']['width']
    cell_h = char_data['canvas']['height']
    cols = 5
    rows = (len(poses) + cols - 1) // cols
    sheet_w = cell_w * cols
    sheet_h = cell_h * rows + 60 * rows  # место для подписей
    
    sheet = Image.new('RGBA', (sheet_w, sheet_h), (240, 236, 226, 255))
    draw = ImageDraw.Draw(sheet)
    
    # Загрузка шрифта
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 16)
    except:
        font = ImageFont.load_default()
    
    for idx, (title, pose) in enumerate(poses):
        col = idx % cols
        row = idx // cols
        x = col * cell_w
        y = row * (cell_h + 60)
        
        # Сетка для прозрачности
        checker = Image.new('RGBA', (cell_w, cell_h), (0, 0, 0, 0))
        checker_draw = ImageDraw.Draw(checker)
        for cy in range(0, cell_h, 20):
            for cx in range(0, cell_w, 20):
                color = (220, 220, 220, 255) if (cx // 20 + cy // 20) % 2 == 0 else (240, 240, 240, 255)
                checker_draw.rectangle((cx, cy, cx + 19, cy + 19), fill=color)
        
        char_img = compose_character(char_data, parts_dict, pose)
        checker.alpha_composite(char_img)
        sheet.paste(checker.convert('RGBA'), (x, y + 40), checker)
        
        # Подпись
        draw.text((x + 10, y + 10), title, fill=(40, 44, 52, 255), font=font)
    
    return sheet


def build_parts_map(char_key: str, char_data: dict, parts_dict: dict) -> Image.Image:
    """Создаёт карту всех частей тела (раскладка)."""
    parts_list = char_data['parts']
    cell_w = 120
    cell_h = 120
    cols = 6
    rows = (len(parts_list) + cols - 1) // cols
    sheet_w = cell_w * cols + 40
    sheet_h = cell_h * rows + 40
    
    sheet = Image.new('RGBA', (sheet_w, sheet_h), (240, 236, 226, 255))
    draw = ImageDraw.Draw(sheet)
    
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 12)
    except:
        font = ImageFont.load_default()
    
    for idx, part in enumerate(parts_list):
        part_id = part['id']
        if part_id not in parts_dict:
            continue
        img = parts_dict[part_id]
        
        col = idx % cols
        row = idx // cols
        x = 20 + col * cell_w
        y = 20 + row * cell_h
        
        # Масштабируем для превью
        scale = min(cell_w / img.width, cell_h / img.height) * 0.9
        new_w = int(img.width * scale)
        new_h = int(img.height * scale)
        thumb = img.resize((new_w, new_h), Image.LANCZOS)
        
        # Центрируем в ячейке
        paste_x = x + (cell_w - new_w) // 2
        paste_y = y + (cell_h - new_h) // 2
        
        # Проверка на прозрачность
        checker = Image.new('RGBA', (new_w, new_h), (0, 0, 0, 0))
        checker_draw = ImageDraw.Draw(checker)
        for cy in range(0, new_h, 10):
            for cx in range(0, new_w, 10):
                color = (220, 220, 220, 255) if (cx // 10 + cy // 10) % 2 == 0 else (240, 240, 240, 255)
                checker_draw.rectangle((cx, cy, cx + 9, cy + 9), fill=color)
        checker.alpha_composite(thumb)
        sheet.paste(checker, (paste_x, paste_y), checker)
        
        # Подпись
        draw.text((x, y + cell_h - 18), part_id, fill=(40, 44, 52, 255), font=font)
    
    return sheet


def build_face_map(char_key: str, char_data: dict, parts_dict: dict) -> Image.Image:
    """Создаёт карту лицевых элементов."""
    overlays = [o for o in char_data['overlays'] if o['id'] in parts_dict]
    cell_w = 160
    cell_h = 180
    cols = 4
    rows = (len(overlays) + cols - 1) // cols
    sheet_w = cell_w * cols + 40
    sheet_h = cell_h * rows + 40
    
    sheet = Image.new('RGBA', (sheet_w, sheet_h), (240, 236, 226, 255))
    draw = ImageDraw.Draw(sheet)
    
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 12)
    except:
        font = ImageFont.load_default()
    
    for idx, overlay in enumerate(overlays):
        part_id = overlay['id']
        img = parts_dict[part_id]
        
        col = idx % cols
        row = idx // cols
        x = 20 + col * cell_w
        y = 20 + row * cell_h
        
        scale = min(cell_w / img.width, cell_h / img.height) * 0.9
        new_w = int(img.width * scale)
        new_h = int(img.height * scale)
        thumb = img.resize((new_w, new_h), Image.LANCZOS)
        
        paste_x = x + (cell_w - new_w) // 2
        paste_y = y + (cell_h - new_h) // 2
        
        checker = Image.new('RGBA', (new_w, new_h), (0, 0, 0, 0))
        checker_draw = ImageDraw.Draw(checker)
        for cy in range(0, new_h, 10):
            for cx in range(0, new_w, 10):
                color = (220, 220, 220, 255) if (cx // 10 + cy // 10) % 2 == 0 else (240, 240, 240, 255)
                checker_draw.rectangle((cx, cy, cx + 9, cy + 9), fill=color)
        checker.alpha_composite(thumb)
        sheet.paste(checker, (paste_x, paste_y), checker)
        
        draw.text((x, y + cell_h - 18), part_id, fill=(40, 44, 52, 255), font=font)
    
    return sheet


def main():
    manifest = load_manifest()
    
    for char_key in ('miron', 'gera'):
        print(f'\nProcessing {char_key}...')
        char_data = get_char_data(manifest, char_key)
        
        # Загружаем все части
        parts_dict = {}
        for part in char_data['parts']:
            img = load_part(char_key, part['id'])
            if img:
                parts_dict[part['id']] = img
        for overlay in char_data['overlays']:
            img = load_part(char_key, overlay['id'])
            if img:
                parts_dict[overlay['id']] = img
        
        print(f'  Loaded {len(parts_dict)} parts/overlays')
        
        # 1. Поз-лист (10 поз)
        print('  Generating pose sheet...')
        pose_sheet = build_contact_sheet(char_key, char_data, parts_dict)
        pose_sheet.save(PREVIEWS_DIR / f'{char_key}-poses.png')
        print(f'    Saved: {char_key}-poses.png')
        
        # 2. Карта частей тела
        print('  Generating parts map...')
        parts_map = build_parts_map(char_key, char_data, parts_dict)
        parts_map.save(PREVIEWS_DIR / f'{char_key}-parts-map.png')
        print(f'    Saved: {char_key}-parts-map.png')
        
        # 3. Карта лицевых элементов
        print('  Generating face map...')
        face_map = build_face_map(char_key, char_data, parts_dict)
        face_map.save(PREVIEWS_DIR / f'{char_key}-face-map.png')
        print(f'    Saved: {char_key}-face-map.png')
        
        # 4. Сборка в нейтральной позе для сравнения с референсом
        neutral = compose_character(char_data, parts_dict, 'neutral')
        # Добавляем фон для наглядности
        bg = Image.new('RGBA', neutral.size, (240, 236, 226, 255))
        bg.alpha_composite(neutral)
        bg.save(PREVIEWS_DIR / f'{char_key}-neutral.png')
        print(f'    Saved: {char_key}-neutral.png')
    
    print('\nAll previews generated in:', PREVIEWS_DIR)


if __name__ == '__main__':
    main()