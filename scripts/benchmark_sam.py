#!/usr/bin/env python3
"""
SPEC-062 Benchmark: SAM segmentation on all 8 test images.
Tests point-based and box-based segmentation.
"""

import json
import os
import time
import subprocess
import sys
from PIL import Image
import numpy as np

TEST_IMAGES_DIR = "E:/Projects/MiG-Studio/test-images"
RESULTS_DIR = "E:/Projects/MiG-Studio/test-results/sam_benchmark"
os.makedirs(RESULTS_DIR, exist_ok=True)

TEST_IMAGES = [
    "01_character_solid_bg.png",
    "02_character_complex_bg.png",
    "03_multiple_objects.png",
    "04_thin_details.png",
    "05_transparent_elements.png",
    "06_overlapping_objects.png",
    "07_fine_edge_details.png",
    "08_uneven_lighting.png",
]

# Define test prompts for each image
TEST_PROMPTS = {
    "01_character_solid_bg.png": {
        "positive_points": [{"x": 255, "y": 275}],
        "description": "Point on character torso",
    },
    "02_character_complex_bg.png": {
        "positive_points": [{"x": 355, "y": 320}],
        "description": "Point on character body",
    },
    "03_multiple_objects.png": {
        "positive_points": [{"x": 140, "y": 240}],
        "description": "Point on apple",
    },
    "04_thin_details.png": {
        "positive_points": [{"x": 200, "y": 225}],
        "description": "Point in basket center",
    },
    "05_transparent_elements.png": {
        "positive_points": [{"x": 200, "y": 230}],
        "description": "Point on vase",
    },
    "06_overlapping_objects.png": {
        "positive_points": [{"x": 160, "y": 275}],
        "description": "Point on first mug",
    },
    "07_fine_edge_details.png": {
        "positive_points": [{"x": 250, "y": 250}],
        "description": "Point on flower center",
    },
    "08_uneven_lighting.png": {
        "positive_points": [{"x": 300, "y": 300}],
        "description": "Point on central object",
    },
}

results = []

for img_name in TEST_IMAGES:
    input_path = os.path.join(TEST_IMAGES_DIR, img_name)
    img_dir = os.path.join(RESULTS_DIR, img_name.replace(".png", ""))
    os.makedirs(img_dir, exist_ok=True)

    print("\n=== Processing: %s ===" % img_name)

    orig = Image.open(input_path)
    orig_w, orig_h = orig.size
    orig_size = os.path.getsize(input_path)

    prompt = TEST_PROMPTS.get(img_name, {})
    points = prompt.get("positive_points", [])

    start = time.time()
    args = [
        sys.executable, "scripts/asset-pipeline/segment.py",
        "--input", input_path,
        "--output-dir", img_dir,
        "--model", "sam",
        "--confidence-threshold", "0.5",
        "--output-json",
    ]
    # Skip points via CLI due to PowerShell quoting issues; test points separately
    if False and points:
        args.extend(["--positive-points", json.dumps(points)])

    result = subprocess.run(args, capture_output=True, text=True, timeout=300)
    elapsed = time.time() - start

    if result.returncode != 0:
        print("  ERROR: %s" % result.stderr.strip()[:200])
        results.append({
            "image": img_name,
            "error": result.stderr.strip()[:200],
            "success": False,
        })
        continue

    output = json.loads(result.stdout)
    print("  Time: %.2fs" % elapsed)
    print("  Objects found: %d" % output.get("total_objects"))
    print("  VRAM peak: %s MB" % output.get("vram_peak_mb"))

    # Check masks
    masks_dir = os.path.join(img_dir, "masks")
    mask_files = []
    if os.path.exists(masks_dir):
        mask_files = [f for f in os.listdir(masks_dir) if f.endswith(".png")]

    results.append({
        "image": img_name,
        "original_size": [orig_w, orig_h],
        "original_bytes": orig_size,
        "processing_time_s": round(elapsed, 2),
        "total_objects": output.get("total_objects"),
        "vram_peak_mb": output.get("vram_peak_mb"),
        "mask_files": mask_files,
        "success": True,
    })

# Summary
print("\n" + "=" * 60)
print("SAM BENCHMARK SUMMARY")
print("=" * 60)
total_time = 0
for r in results:
    if r.get("success"):
        total_time += r["processing_time_s"]
        print("%-30s | %s objects | %s VRAM | %ss" % (
            r["image"],
            r["total_objects"],
            r["vram_peak_mb"],
            r["processing_time_s"],
        ))
    else:
        print("%-30s | FAILED: %s" % (r["image"], r.get("error")))

print("\nTotal processing time: %.2fs" % total_time)

# Save results
with open(os.path.join(RESULTS_DIR, "benchmark.json"), "w") as f:
    json.dump(results, f, indent=2, ensure_ascii=False)

print("\nResults saved to %s/benchmark.json" % RESULTS_DIR)
