#!/usr/bin/env python3
"""
SPEC-058-X: Create static assembly of Miron and Gera characters.
Renders both characters in neutral pose using the improved parts.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
PARTS_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'parts'
OUTPUT_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'deliverables' / 'stage5-final' / 'owner-acceptance'


def load_part(path: Path) -> Image.Image:
    return Image.open(path).convert('RGBA')


def load_manifest():
    import json
    manifest_path = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'manifest.json'
    with open(manifest_path) as f:
        return json.load(f)


def create_character_assembly(character_key: str, canvas_width: int = 400, canvas_height: int = 700):
    """
    Assemble a character from its parts using the manifest rig data.
    Returns an RGBA image of the assembled character.
    """
    import json
    manifest_path = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'manifest.json'
    with open(manifest_path) as f:
        manifest = json.load(f)
    
    # Find character definition
    char_def = None
    for c in manifest['characters']:
        if c['characterId'] == character_key:
            char_def = c
            break
    
    if char_def is None:
        raise ValueError(f'Character {character_key} not found in manifest')
    
    # Canvas scale factor
    canvas_w = char_def['canvas']['width']
    canvas_h = char_def['canvas']['height']
    scale_x = canvas_width / canvas_w
    scale_y = canvas_height / canvas_h
    
    # Create canvas
    canvas = Image.new('RGBA', (canvas_width, canvas_height), (0, 0, 0, 0))
    
    # Sort parts by zIndex
    parts = sorted(char_def['parts'], key=lambda p: p['zIndex'])
    
    for part in parts:
        part_path = PARTS_DIR / part['path']
        if not part_path.exists():
            print(f'WARNING: Part file not found: {part_path}')
            continue
        
        img = load_part(part_path)
        
        # Scale part
        new_w = max(1, int(img.width * part['scale'] * scale_x))
        new_h = max(1, int(img.height * part['scale'] * scale_y))
        img = img.resize((new_w, new_h), Image.LANCZOS)
        
        # Calculate position based on bone pivot
        # The part's anchor in canvas coordinates
        anchor_x = part['offsetX'] * canvas_w + canvas_w / 2
        anchor_y = part['offsetY'] * canvas_h + canvas_h / 2
        
        # Scale pivot
        pivot_x = part['pivotX'] * new_w
        pivot_y = part['pivotY'] * new_h
        
        # Position: anchor - pivot
        paste_x = int(anchor_x - pivot_x)
        paste_y = int(anchor_y - pivot_y)
        
        # Composite
        canvas.alpha_composite(img, (paste_x, paste_y))
    
    return canvas


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    # Miron assembly
    miron = create_character_assembly('miron', 400, 700)
    miron_path = OUTPUT_DIR / 'miron-static-assembly.png'
    miron.save(miron_path, 'PNG')
    print(f'Created: {miron_path} ({miron.width}x{miron.height})')
    
    # Gera assembly
    gera = create_character_assembly('gera', 400, 700)
    gera_path = OUTPUT_DIR / 'gera-static-assembly.png'
    gera.save(gera_path, 'PNG')
    print(f'Created: {gera_path} ({gera.width}x{gera.height})')
    
    # Both together side by side
    combined = Image.new('RGBA', (850, 750), (230, 230, 230))
    combined.paste(miron, (50, 50))
    combined.paste(gera, (450, 50))
    
    # Add labels
    draw = ImageDraw.Draw(combined)
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 18)
    except:
        font = ImageFont.load_default()
    draw.text((50, 20), 'Miron', fill=(0, 0, 0), font=font)
    draw.text((450, 20), 'Gera', fill=(0, 0, 0), font=font)
    draw.text((50, 730), 'Neutral Pose - Improved Parts', fill=(0, 0, 0), font=font)
    
    combined_path = OUTPUT_DIR / 'both-characters-static-assembly.png'
    combined.save(combined_path, 'PNG')
    print(f'Created: {combined_path} ({combined.width}x{combined.height})')
    
    # Reference comparison
    ref_path = ROOT / 'docs' / 'references' / 'miron-gera-reference.jpg'
    if ref_path.exists():
        ref = Image.open(ref_path).convert('RGB')
        
        # Scale reference to match canvas height
        ref_scale = 700 / ref.height
        ref_w = int(ref.width * ref_scale)
        ref = ref.resize((ref_w, 700), Image.LANCZOS)
        
        # Scale miron to match reference height
        miron_rgb = miron.convert('RGB')
        miron_w = int(miron.width * ref_scale)
        miron_r = miron_rgb.resize((miron_w, 700), Image.LANCZOS)
        
        # Side by side
        comp = Image.new('RGB', (ref_w + miron_w + 20, 700), (230, 230, 230))
        comp.paste(ref, (0, 0))
        comp.paste(miron_r, (ref_w + 20, 0))
        
        draw = ImageDraw.Draw(comp)
        draw.text((10, 10), 'Reference', fill=(0, 0, 0), font=font)
        draw.text((ref_w + 30, 10), 'Assembled (Improved Parts)', fill=(0, 0, 0), font=font)
        
        comp_path = OUTPUT_DIR / 'reference-comparison.png'
        comp.save(comp_path, 'PNG')
        print(f'Created: {comp_path} ({comp.width}x{comp.height})')


if __name__ == '__main__':
    main()
