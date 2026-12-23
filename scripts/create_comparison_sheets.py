#!/usr/bin/env python3
"""
Создаёт BEFORE/AFTER comparison sheets для SPEC-062.
Показывает оригинал, результат RMBG, маску RMBG, результат SAM, маску SAM.
"""

import os
import json
from PIL import Image, ImageDraw, ImageFont

TEST_IMAGES_DIR = "E:/Projects/MiG-Studio/test-images"
RMBG_RESULTS_DIR = "E:/Projects/MiG-Studio/test-results/rmbg_benchmark"
SAM_RESULTS_DIR = "E:/Projects/MiG-Studio/test-results/sam_benchmark"
OUTPUT_DIR = "E:/Projects/MiG-Studio/test-results/comparison_sheets"
os.makedirs(OUTPUT_DIR, exist_ok=True)

TEST_IMAGES = [
    "01_character_solid_bg",
    "02_character_complex_bg",
    "03_multiple_objects",
    "04_thin_details",
    "05_transparent_elements",
    "06_overlapping_objects",
    "07_fine_edge_details",
    "08_uneven_lighting",
]

def load_or_blank(path, size=(256, 256)):
    """Загружает изображение или возвращает пустую заглушку."""
    if os.path.exists(path):
        img = Image.open(path).convert("RGB")
        img = img.resize(size, Image.LANCZOS)
        return img
    else:
        blank = Image.new("RGB", size, (200, 200, 200))
        d = ImageDraw.Draw(blank)
        d.text((10, 10), "MISSING", fill=(150, 0, 0))
        return blank

def load_mask_or_blank(path, size=(256, 256)):
    """Загружает маску как grayscale или возвращает пустую."""
    if os.path.exists(path):
        img = Image.open(path).convert("L")
        img = img.resize(size, Image.LANCZOS)
        # Make mask more visible: invert so white = object
        img = Image.eval(img, lambda x: 255 - x)
        return img.convert("RGB")
    else:
        blank = Image.new("RGB", size, (100, 100, 100))
        d = ImageDraw.Draw(blank)
        d.text((10, 10), "NO MASK", fill=(200, 200, 200))
        return blank

def add_label(img, text):
    """Добавляет подпись к изображению."""
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 16)
    except:
        font = ImageFont.load_default()
    # Draw text background
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    draw.rectangle([4, 4, 8 + tw, 8 + th], fill=(0, 0, 0, 128))
    draw.text((8, 6), text, fill=(255, 255, 255), font=font)
    return img

for name in TEST_IMAGES:
    print("Creating comparison sheet: %s" % name)
    
    orig_path = os.path.join(TEST_IMAGES_DIR, name + ".png")
    
    # RMBG results
    rmbg_dir = os.path.join(RMBG_RESULTS_DIR, name)
    rmbg_result = os.path.join(rmbg_dir, name + ".png") if os.path.exists(rmbg_dir) else None
    rmbg_mask = os.path.join(rmbg_dir, name + "_mask.png") if os.path.exists(rmbg_dir) else None
    
    # Check if rmbg result exists
    if rmbg_dir and os.path.isdir(rmbg_dir):
        files = os.listdir(rmbg_dir)
        png_files = [f for f in files if f.endswith(".png") and not f.endswith("_mask.png")]
        if png_files:
            rmbg_result = os.path.join(rmbg_dir, png_files[0])
        mask_files = [f for f in files if f.endswith("_mask.png")]
        if mask_files:
            rmbg_mask = os.path.join(rmbg_dir, mask_files[0])
    
    # SAM results
    sam_dir = os.path.join(SAM_RESULTS_DIR, name)
    sam_mask = None
    if os.path.isdir(sam_dir):
        files = os.listdir(sam_dir)
        mask_files = [f for f in files if f.endswith("_mask.png")]
        if mask_files:
            sam_mask = os.path.join(sam_dir, "masks", mask_files[0]) if "masks" in files else None
            # Check masks subdirectory
            masks_subdir = os.path.join(sam_dir, "masks")
            if os.path.isdir(masks_subdir):
                mask_files2 = [f for f in os.listdir(masks_subdir) if f.endswith(".png")]
                if mask_files2:
                    sam_mask = os.path.join(masks_subdir, mask_files2[0])
    
    # Load images
    orig = load_or_blank(orig_path)
    rmbg_img = load_or_blank(rmbg_result) if rmbg_result else load_or_blank(None)
    rmbg_mask_img = load_mask_or_blank(rmbg_mask) if rmbg_mask else Image.new("RGB", (256, 256), (150, 150, 150))
    sam_mask_img = load_mask_or_blank(sam_mask) if sam_mask else Image.new("RGB", (256, 256), (150, 150, 150))
    
    # Add labels
    orig = add_label(orig, "ОРИГИНАЛ")
    rmbg_img = add_label(rmbg_img, "RMBG-2.0 результат")
    rmbg_mask_img = add_label(rmbg_mask_img, "RMBG маска")
    sam_mask_img = add_label(sam_mask_img, "SAM маска")
    
    # Create sheet: 2x2 grid
    sheet = Image.new("RGB", (520, 560), (240, 240, 240))
    
    # Row 1: Original + RMBG result
    sheet.paste(orig, (10, 10))
    sheet.paste(rmbg_img, (260, 10))
    
    # Row 2: RMBG mask + SAM mask
    sheet.paste(rmbg_mask_img, (10, 270))
    sheet.paste(sam_mask_img, (260, 270))
    
    # Add status text at bottom
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("arial.ttf", 14)
    except:
        font = ImageFont.load_default()
    
    # Read benchmark results
    status_text = ""
    try:
        with open(os.path.join(RMBG_RESULTS_DIR, "benchmark.json")) as f:
            rmbg_bench = json.load(f)
        for r in rmbg_bench:
            if r.get("image") == name + ".png":
                if r.get("success"):
                    status_text += "RMBG: OK (%.1f%% removed, %ss)  " % (r.get("removed_area_percent", 0), r.get("processing_time_s", 0))
                else:
                    status_text += "RMBG: FAILED  "
    except:
        pass
    
    try:
        with open(os.path.join(SAM_RESULTS_DIR, "benchmark.json")) as f:
            sam_bench = json.load(f)
        for r in sam_bench:
            if r.get("image") == name + ".png":
                if r.get("success"):
                    status_text += "SAM: OK (%d objects, %ss)" % (r.get("total_objects", 0), r.get("processing_time_s", 0))
                else:
                    status_text += "SAM: FAILED"
    except:
        pass
    
    draw.text((10, 530), status_text[:100], fill=(0, 0, 0), font=font)
    
    sheet_path = os.path.join(OUTPUT_DIR, name + "_comparison.png")
    sheet.save(sheet_path)
    print("  Saved: %s" % sheet_path)

# Create combined overview sheet
print("\nCreating overview sheet...")
overview = Image.new("RGB", (1060, 1160), (240, 240, 240))

# Add title
draw = ImageDraw.Draw(overview)
try:
    font = ImageFont.truetype("arial.ttf", 24)
except:
    font = ImageFont.load_default()
draw.text((20, 10), "SPEC-062: Asset Processing - Comparison Sheets", fill=(0, 0, 0), font=font)

# Place all 8 comparison sheets in 2x4 grid
for i, name in enumerate(TEST_IMAGES):
    sheet_path = os.path.join(OUTPUT_DIR, name + "_comparison.png")
    if os.path.exists(sheet_path):
        sheet = Image.open(sheet_path).resize((520, 560))
        row = i // 2
        col = i % 2
        overview.paste(sheet, (10 + col * 530, 50 + row * 570))

overview_path = os.path.join(OUTPUT_DIR, "overview_all.png")
overview.save(overview_path)
print("Overview saved: %s" % overview_path)
print("\nAll comparison sheets created in:", OUTPUT_DIR)
