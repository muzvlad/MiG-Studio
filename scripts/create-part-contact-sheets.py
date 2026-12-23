#!/usr/bin/env python3
"""
SPEC-058-X: Create visual contact sheets for all character parts.
Creates side-by-side comparisons: original vs improved.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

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
]

GERA_PARTS = [
    'gera-head.png', 'gera-torso.png', 'gera-neck.png',
    'gera-shoulder-l.png', 'gera-upper-arm-l.png', 'gera-forearm-l.png', 'gera-hand-l.png',
    'gera-shoulder-r.png', 'gera-upper-arm-r.png', 'gera-forearm-r.png', 'gera-hand-r.png',
    'gera-thigh-l.png', 'gera-knee-l.png', 'gera-shin-l.png', 'gera-leg-l-foot.png',
    'gera-thigh-r.png', 'gera-knee-r.png', 'gera-shin-r.png', 'gera-leg-r-foot.png',
]

OVERLAY_PARTS = [
    'miron-blink.png', 'miron-blink-stage-1.png', 'miron-blink-stage-2.png', 'miron-blink-stage-3.png',
    'miron-eyes-open.png', 'miron-mouth-open.png', 'miron-mouth-closed.png',
    'miron-expression-happy.png', 'miron-expression-sad.png', 'miron-expression-surprise.png',
    'miron-expression-displeased.png', 'miron-eyebrow-question.png',
    'gera-blink.png', 'gera-blink-stage-1.png', 'gera-blink-stage-2.png', 'gera-blink-stage-3.png',
    'gera-eyes-open.png', 'gera-mouth-open.png', 'gera-mouth-closed.png',
    'gera-expression-happy.png', 'gera-expression-sad.png', 'gera-expression-surprise.png',
    'gera-expression-displeased.png', 'gera-eyebrow-question.png'
]


def load_part(name: str) -> Image.Image:
    return Image.open(PARTS_DIR / name).convert('RGBA')


def make_transparent_bg(img: Image.Image, bg_color=(60, 60, 60, 255)):
    """Place RGBA image on a colored background for visibility."""
    bg = Image.new('RGBA', img.size, bg_color)
    bg.alpha_composite(img)
    return bg.convert('RGB')


def create_contact_sheet(parts_list, output_name, title, max_cols=4, max_size=120):
    """Create a contact sheet with label under each part."""
    images = []
    labels = []
    
    for name in parts_list:
        try:
            img = load_part(PARTS_DIR / name)
            img = make_transparent_bg(img)
            images.append(img)
            labels.append(name)
        except FileNotFoundError:
            print(f'WARNING: {name} not found')
    
    if not images:
        print(f'No images for {output_name}')
        return None
    
    # Resize all to max_size
    resized = []
    for img in images:
        img.thumbnail((max_size, max_size), Image.LANCZOS)
        resized.append(img)
    
    cols = min(max_cols, len(resized))
    rows = (len(resized) + cols - 1) // cols
    
    cell_w = max(img.width for img in resized) + 20  # space for label
    cell_h = max(img.height for img in resized) + 30  # space for label
    
    sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (230, 230, 230))
    draw = ImageDraw.Draw(sheet)
    
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 10)
    except:
        font = ImageFont.load_default()
    
    title_font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
    draw.text((10, 5), title, fill=(0, 0, 0), font=title_font)
    
    for i, (img, label) in enumerate(zip(resized, labels)):
        row = i // cols
        col = i % cols
        x = col * cell_w + (cell_w - img.width) // 2
        y = row * cell_h + 25  # space for title
        sheet.paste(img, (x, y))
        draw.text((x, y + img.height + 2), label, fill=(0, 0, 0), font=font)
    
    output_path = OUTPUT_DIR / output_name
    sheet.save(output_path, 'PNG')
    print(f'Created: {output_path} ({sheet.width}x{sheet.height})')
    return output_path


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    # Miron body parts
    create_contact_sheet(
        MIRON_PARTS,
        'miron-parts-contact-sheet.png',
        'Miron - Body Parts (Improved)',
        max_cols=4,
        max_size=150
    )
    
    # Gera body parts
    create_contact_sheet(
        GERA_PARTS,
        'gera-parts-contact-sheet.png',
        'Gera - Body Parts (Improved)',
        max_cols=4,
        max_size=150
    )
    
    # Overlay parts
    create_contact_sheet(
        OVERLAY_PARTS,
        'overlay-parts-contact-sheet.png',
        'Overlay Parts (Blink, Eyes, Mouth, Expressions)',
        max_cols=5,
        max_size=120
    )
    
    print('\nAll contact sheets created.')


if __name__ == '__main__':
    main()
