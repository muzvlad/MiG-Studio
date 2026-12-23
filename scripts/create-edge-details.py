#!/usr/bin/env python3
"""
SPEC-058-X: Create edge detail close-ups for problematic parts.
Zooms in on edges to show anti-aliasing quality and any halo artifacts.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PARTS_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
OUTPUT_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'deliverables' / 'stage5-final' / 'owner-acceptance'

# Problematic parts with their edge regions to zoom into
EDGE_DETAILS = [
    # Miron
    ('miron-head.png', 'head_top', (60, 0, 120, 60)),       # top of head
    ('miron-head.png', 'head_bottom', (50, 120, 130, 179)), # bottom where neck connects
    ('miron-torso.png', 'torso_top', (80, 150, 180, 220)),  # neck-shoulder area
    ('miron-torso.png', 'torso_bottom', (80, 350, 180, 404)), # bottom where legs connect
    ('miron-neck.png', 'neck_top', (30, 140, 80, 160)),     # top where head connects
    ('miron-neck.png', 'neck_bottom', (30, 180, 80, 200)),  # bottom where torso connects
    ('miron-shoulder-r.png', 'shoulder_top', (10, 0, 40, 20)),
    ('miron-upper-arm-r.png', 'elbow_top', (10, 0, 40, 30)),
    ('miron-forearm-r.png', 'wrist', (5, 20, 20, 50)),
    ('miron-hand-r.png', 'fingers', (100, 10, 130, 40)),
    ('miron-thigh-r.png', 'hip_top', (10, 0, 70, 30)),
    ('miron-knee-r.png', 'knee_joint', (10, 10, 70, 40)),
    ('miron-shin-r.png', 'shin_top', (10, 0, 40, 30)),
    ('miron-leg-r-foot.png', 'foot_ankle', (10, 10, 60, 40)),
    # Gera
    ('gera-head.png', 'head_top', (80, 0, 140, 60)),
    ('gera-head.png', 'head_bottom', (70, 120, 150, 183)),
    ('gera-torso.png', 'torso_top', (80, 180, 180, 240)),
    ('gera-neck.png', 'neck_top', (20, 190, 60, 220)),
    ('gera-shoulder-r.png', 'shoulder_top', (5, 0, 35, 20)),
    ('gera-upper-arm-r.png', 'elbow_top', (5, 0, 35, 30)),
    ('gera-forearm-r.png', 'wrist', (5, 10, 25, 40)),
    ('gera-hand-r.png', 'fingers', (80, 10, 110, 40)),
    ('gera-thigh-r.png', 'hip_top', (10, 0, 50, 30)),
    ('gera-knee-r.png', 'knee_joint', (10, 10, 50, 40)),
    ('gera-shin-r.png', 'shin_top', (10, 0, 40, 30)),
    ('gera-leg-r-foot.png', 'foot_ankle', (10, 10, 50, 40)),
]

# Problematic parts needing close inspection
PROBLEM_PARTS = [
    'miron-head.png', 'miron-torso.png', 'miron-neck.png',
    'gera-head.png', 'gera-torso.png', 'gera-neck.png',
    'miron-leg-l-foot.png', 'miron-leg-r-foot.png',
    'miron-knee-l.png', 'miron-knee-r.png',
    'gera-forearm-l.png',
]


def load_part(name: str) -> Image.Image:
    return Image.open(PARTS_DIR / name).convert('RGBA')


def make_transparent_bg(img: Image.Image, bg_color=(60, 60, 60, 255)):
    """Place RGBA image on a colored background for visibility."""
    bg = Image.new('RGBA', img.size, bg_color)
    bg.alpha_composite(img)
    return bg.convert('RGB')


def create_edge_detail(name: str, region_name: str, box: tuple, scale: int = 4):
    """Create a zoomed edge detail image."""
    img = load_part(PARTS_DIR / name)
    region = img.crop(box)
    region = make_transparent_bg(region)
    
    # Scale up for detail viewing
    detail = region.resize((region.width * scale, region.height * scale), Image.LANCZOS)
    
    # Add label
    draw = ImageDraw.Draw(detail)
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
    except:
        font = ImageFont.load_default()
    
    label = f'{name} - {region_name} ({box[0]},{box[1]}-{box[2]},{box[3]}) x{scale}'
    draw.rectangle((0, 0, detail.width, 25), fill=(0, 0, 0, 180))
    draw.text((5, 3), label, fill=(255, 255, 255), font=font)
    
    return detail


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    all_details = []
    
    for name, region_name, box in EDGE_DETAILS:
        try:
            detail = create_edge_detail(name, region_name, box)
            all_details.append(detail)
            print(f'Created edge detail: {name} - {region_name}')
        except Exception as e:
            print(f'ERROR creating {name} - {region_name}: {e}')
    
    # Create contact sheet of all edge details
    if all_details:
        cols = 4
        rows = (len(all_details) + cols - 1) // cols
        max_w = max(d.width for d in all_details)
        max_h = max(d.height for d in all_details)
        
        sheet = Image.new('RGB', (cols * max_w, rows * max_h), (230, 230, 230))
        
        for i, detail in enumerate(all_details):
            row = i // cols
            col = i % cols
            x = col * max_w
            y = row * max_h
            sheet.paste(detail, (x, y))
        
        sheet_path = OUTPUT_DIR / 'edge-details-contact-sheet.png'
        sheet.save(sheet_path, 'PNG')
        print(f'Created edge details contact sheet: {sheet_path} ({sheet.width}x{sheet.height})')
    
    # Create individual close-ups for problem parts
    for name in ['miron-head.png', 'miron-torso.png', 'miron-neck.png',
                 'gera-head.png', 'gera-torso.png', 'gera-neck.png']:
        img = load_part(PARTS_DIR / name)
        img = make_transparent_bg(img)
        img_path = OUTPUT_DIR / f'{name.replace(".png", "")}_full.png'
        img.save(img_path, 'PNG')
        print(f'Created full part: {img_path}')


if __name__ == '__main__':
    main()
