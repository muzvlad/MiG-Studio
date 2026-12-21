#!/usr/bin/env python3
"""
SPEC-065 Benchmark: Neurоная сегментация (LaMa) на 8 тестовых изображениях.
Сравнение с OpenCV Telea и NS.
"""

import json
import os
import time
import subprocess
import sys
from PIL import Image
import numpy as np
import cv2

TEST_IMAGES_DIR = "E:/Projects/MiG-Studio/test-images"
RESULTS_DIR = "E:/Projects/MiG-Studio/test-results/spec065_benchmark"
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

    orig = Image.open(input_path)
    orig_w, orig_h = orig.size
    orig_size = os.path.getsize(input_path)

    # Create circular mask in center
    mask_path = os.path.join(img_dir, img_name.replace(".png", "_mask.png"))
    if not os.path.exists(mask_path):
        mask = np.zeros((orig_h, orig_w), dtype=np.uint8)
        cv2.circle(mask, (orig_w // 2, orig_h // 2), min(orig_w, orig_h) // 4, 255, -1)
        cv2.imwrite(mask_path, mask)

    results_entry = {
        "image": img_name,
        "original_size": [orig_w, orig_h],
        "original_bytes": orig_size,
    }

    # Test OpenCV Telea
    print("  OpenCV Telea...")
    start = time.time()
    r1 = subprocess.run(
        [sys.executable, "scripts/asset-pipeline/reconstruct.py",
         "--input", input_path,
         "--mask", mask_path,
         "--output", os.path.join(img_dir, img_name.replace(".png", "_telea.png")),
         "--model", "opencv-telea",
         "--output-json"],
        capture_output=True, text=True, timeout=300
    )
    t_telea = time.time() - start

    if r1.returncode == 0:
        r1_data = json.loads(r1.stdout)
        results_entry["opencv_telea"] = {
            "time_s": round(t_telea, 2),
            "result_file": r1_data.get("result_file"),
            "removed_area_percent": r1_data.get("restored_area_percent"),
        }
        print(f"    Time: {t_telea:.2f}s, Removed: {r1_data.get('restored_area_percent')}%")
    else:
        print(f"    Error: {r1.stderr[:200]}")
        results_entry["opencv_telea"] = {"error": r1.stderr[:200]}

    # Test OpenCV NS
    print("  OpenCV NS...")
    start = time.time()
    r2 = subprocess.run(
        [sys.executable, "scripts/asset-pipeline/reconstruct.py",
         "--input", input_path,
         "--mask", mask_path,
         "--output", os.path.join(img_dir, img_name.replace(".png", "_ns.png")),
         "--model", "opencv-ns",
         "--output-json"],
        capture_output=True, text=True, timeout=300
    )
    t_ns = time.time() - start

    if r2.returncode == 0:
        r2_data = json.loads(r2.stdout)
        results_entry["opencv_ns"] = {
            "time_s": round(t_ns, 2),
            "result_file": r2_data.get("result_file"),
            "removed_area_percent": r2_data.get("restored_area_percent"),
        }
        print(f"    Time: {t_ns:.2f}s, Removed: {r2_data.get('restored_area_percent')}%")
    else:
        print(f"    Error: {r2.stderr[:200]}")
        results_entry["opencv_ns"] = {"error": r2.stderr[:200]}

    # Test LaMa
    print("  LaMa...")
    start = time.time()
    r3 = subprocess.run(
        [sys.executable, "scripts/asset-pipeline/reconstruct.py",
         "--input", input_path,
         "--mask", mask_path,
         "--output", os.path.join(img_dir, img_name.replace(".png", "_lama.png")),
         "--model", "lama",
         "--output-json"],
        capture_output=True, text=True, timeout=300
    )
    t_lama = time.time() - start

    if r3.returncode == 0:
        r3_data = json.loads(r3.stdout)
        results_entry["lama"] = {
            "time_s": round(t_lama, 2),
            "result_file": r3_data.get("result_file"),
            "removed_area_percent": r3_data.get("restored_area_percent"),
            "ram_peak_mb": r3_data.get("ram_peak_mb"),
        }
        print(f"    Time: {t_lama:.2f}s, Removed: {r3_data.get('restored_area_percent')}%, RAM: {r3_data.get('ram_peak_mb')} MB")
    else:
        print(f"    Error: {r3.stderr[:200]}")
        results_entry["lama"] = {"error": r3.stderr[:200]}

    results.append(results_entry)

# Summary
print("\n" + "=" * 60)
print("SPEC-065 BENCHMARK SUMMARY")
print("=" * 60)

for r in results:
    print(f"\n{r['image']} ({r['original_size'][0]}x{r['original_size'][1]}):")
    if "opencv_telea" in r and "error" not in r["opencv_telea"]:
        print(f"  Telea: {r['opencv_telea']['time_s']}s, {r['opencv_telea']['removed_area_percent']}% removed")
    if "opencv_ns" in r and "error" not in r["opencv_ns"]:
        print(f"  NS:    {r['opencv_ns']['time_s']}s, {r['opencv_ns']['removed_area_percent']}% removed")
    if "lama" in r and "error" not in r["lama"]:
        print(f"  LaMa:  {r['lama']['time_s']}s, {r['lama']['removed_area_percent']}% removed, RAM: {r['lama']['ram_peak_mb']} MB")

# Save results
with open(os.path.join(RESULTS_DIR, "benchmark.json"), "w") as f:
    json.dump(results, f, indent=2, ensure_ascii=False)

print(f"\nResults saved to {RESULTS_DIR}/benchmark.json")
