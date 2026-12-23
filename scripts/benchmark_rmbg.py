#!/usr/bin/env python3
"""
SPEC-062 Benchmark: RMBG-2.0 background removal on all 8 test images.
Измеряет время, VRAM, качество результата.
"""

import json
import os
import time
import subprocess
import sys
import hashlib
from PIL import Image
import numpy as np

TEST_IMAGES_DIR = "E:/Projects/MiG-Studio/test-images"
RESULTS_DIR = "E:/Projects/MiG-Studio/test-results/rmbg_benchmark"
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

results = []

for img_name in TEST_IMAGES:
    input_path = os.path.join(TEST_IMAGES_DIR, img_name)
    img_dir = os.path.join(RESULTS_DIR, img_name.replace(".png", ""))
    os.makedirs(img_dir, exist_ok=True)

    print("\n=== Processing: %s ===" % img_name)

    # Get original info
    orig = Image.open(input_path)
    orig_w, orig_h = orig.size
    orig_size = os.path.getsize(input_path)

    start = time.time()
    result = subprocess.run(
        [sys.executable, "scripts/asset-pipeline/background-remove.py",
         "--input", input_path,
         "--output-dir", img_dir,
         "--model", "rmbg-2.0",
         "--preserve-edges", "1",
         "--output-json"],
        capture_output=True, text=True, timeout=300
    )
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
    print("  Removed area: %s%%" % output.get("removed_area_percent"))
    print("  VRAM peak: %s MB" % output.get("vram_peak_mb"))

    # Verify output
    result_path = os.path.join(img_dir, output["result_file"])
    mask_path = os.path.join(img_dir, output["mask_file"])

    result_img = Image.open(result_path)
    mask_img = Image.open(mask_path)

    result_w, result_h = result_img.size
    result_size = os.path.getsize(result_path)

    # Check alpha
    has_alpha = result_img.mode == "RGBA"
    transparent_pct = 0
    if has_alpha:
        arr = np.array(result_img)
        alpha = arr[:, :, 3]
        transparent_pct = round(int((alpha == 0).sum()) / alpha.size * 100, 2)

    results.append({
        "image": img_name,
        "original_size": [orig_w, orig_h],
        "original_bytes": orig_size,
        "result_size": [result_w, result_h],
        "result_bytes": result_size,
        "processing_time_s": round(elapsed, 2),
        "removed_area_percent": output.get("removed_area_percent"),
        "vram_peak_mb": output.get("vram_peak_mb"),
        "has_alpha": has_alpha,
        "transparent_percent": transparent_pct,
        "success": True,
    })

# Summary
print("\n" + "=" * 60)
print("RMBG-2.0 BENCHMARK SUMMARY")
print("=" * 60)
total_time = 0
for r in results:
    if r.get("success"):
        total_time += r["processing_time_s"]
        print("%-30s | %s | %s%% removed | %s VRAM | %ss" % (
            r["image"],
            "%dx%d" % tuple(r["result_size"]),
            r["removed_area_percent"],
            r["vram_peak_mb"],
            r["processing_time_s"],
        ))
    else:
        print("%-30s | FAILED: %s" % (r["image"], r.get("error")))

print("\nTotal processing time: %.2fs" % total_time)
print("Average time per image: %.2fs" % (total_time / len([r for r in results if r.get("success")])))

# Save results
with open(os.path.join(RESULTS_DIR, "benchmark.json"), "w") as f:
    json.dump(results, f, indent=2, ensure_ascii=False)

print("\nResults saved to %s/benchmark.json" % RESULTS_DIR)
