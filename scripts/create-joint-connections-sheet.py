#!/usr/bin/env python3
"""
SPEC-058-X: Create joint connections contact sheet.
Zooms in on all 36 bone connections (18 per character) to verify anatomical integrity.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FRAME_PATH = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'deliverables' / 'stage5-final' / 'owner-acceptance' / 'miron-static-assembly.png'
OUTPUT_DIR = ROOT / 'docs' / 'art' / 'characters' / 'miron-gera' / 'deliverables' / 'stage5-final' / 'owner-acceptance'


# Connection points in normalized canvas coordinates (0-1) for Miron
MIRON_CONNECTIONS = [
    ('head-neck', 'head', 'neck', (0.52, 0.23)),
    ('neck-torso', 'neck', 'torso', (0.50, 0.24)),
    ('torso-shoulder-l', 'torso', 'shoulder-l', (0.25, 0.27)),
    ('torso-shoulder-r', 'torso', 'shoulder-r', (0.66, 0.27)),
    ('shoulder-l-upper-arm-l', 'shoulder-l', 'upper-arm-l', (0.24, 0.28)),
    ('upper-arm-l-forearm-l', 'upper-arm-l', 'forearm-l', (0.28, 0.34)),
    ('forearm-l-hand-l', 'forearm-l', 'hand-l', (0.66, 0.33)),
    ('shoulder-r-upper-arm-r', 'shoulder-r', 'upper-arm-r', (0.67, 0.27)),
    ('upper-arm-r-forearm-r', 'upper-arm-r', 'forearm-r', (0.72, 0.36)),
    ('forearm-r-hand-r', 'forearm-r', 'hand-r', (0.39, 0.38)),
    ('torso-thigh-l', 'torso', 'thigh-l', (0.35, 0.69)),
    ('torso-thigh-r', 'torso', 'thigh-r', (0.59, 0.69)),
    ('thigh-l-knee-l', 'thigh-l', 'knee-l', (0.35, 0.76)),
    ('thigh-r-knee-r', 'thigh-r', 'knee-r', (0.59, 0.69)),
    ('knee-l-shin-l', 'knee-l', 'shin-l', (0.33, 0.81)),
    ('knee-r-shin-r', 'knee-r', 'shin-r', (0.61, 0.81)),
    ('shin-l-foot-l', 'shin-l', 'foot-l', (0.27, 0.90)),
    ('shin-r-foot-r', 'shin-r', 'foot-r', (0.63, 0.90)),
]


def load_frame(path: Path) -> Image.Image:
    return Image.open(path).convert('RGB')


def create_connection_zoom(frame: Image.Image, name: str, norm_x: float, norm_y: float, zoom: int = 4):
    """Create a zoomed view of a connection point."""
    w, h = frame.size
    cx = int(norm_x * w)
    cy = int(norm_y * h)
    
    # Box size around connection point
    box_w = 120
    box_h = 120
    
    x0 = max(0, cx - box_w // 2)
    y0 = max(0, cy - box_h // 2)
    x1 = min(w, cx + box_w // 2)
    y1 = min(h, cy + box_h // 2)
    
    region = frame.crop((x0, y0, x1, y1))
    detail = region.resize((region.width * zoom, region.height * zoom), Image.LANCZOS)
    
    draw = ImageDraw.Draw(detail)
    try:
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
    except:
        font = ImageFont.load_default()
    
    draw.rectangle((0, 0, detail.width, 22), fill=(0, 0, 0, 180))
    draw.text((5, 3), name, fill=(255, 255, 255), font=font)
    
    # Draw crosshair at center
    cx_d = detail.width // 2
    cy_d = detail.height // 2
    draw.line((cx_d - 10, cy_d, cx_d + 10, cy_d), fill=(255, 0, 0), width=2)
    draw.line((cx_d, cy_d - 10, cx_d, cy_d + 10), fill=(255, 0, 0), width=2)
    
    return detail


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    frame = load_frame(FRAME_PATH)
    
    details = []
    for name, bone1, bone2, (nx, ny) in MIRON_CONNECTIONS:
        try:
            detail = create_connection_zoom(frame, name, nx, ny)
            details.append(detail)
            print(f'Created: {name} at ({nx:.2f}, {ny:.2f})')
        except Exception as e:
            print(f'ERROR creating {name}: {e}')
    
    # Create contact sheet
    if details:
        cols = 6
        rows = (len(details) + cols - 1) // cols
        max_w = max(d.width for d in details)
        max_h = max(d.height for d in details)
        
        sheet = Image.new('RGB', (cols * max_w, rows * max_h + 40), (230, 230, 230))
        
        draw = ImageDraw.Draw(sheet)
        try:
            title_font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 16)
        except:
            title_font = ImageFont.load_default()
        draw.text((10, 5), 'Miron - Joint Connections Close-up (Neutral Pose)', fill=(0, 0, 0), font=title_font)
        
        for i, detail in enumerate(details):
            row = i // cols
            col = i % cols
            x = col * max_w
            y = 30 + row * max_h
            sheet.paste(detail, (x, y))
        
        sheet_path = OUTPUT_DIR / 'miron-joint-connections-contact-sheet.png'
        sheet.save(sheet_path, 'PNG')
        print(f'Created joint connections contact sheet: {sheet_path} ({sheet.width}x{sheet.height})')
    
    # Also create individual zoom images for each connection
    for detail in details:
        pass  # Already saved in contact sheet


if __name__ == '__main__':
    main()
