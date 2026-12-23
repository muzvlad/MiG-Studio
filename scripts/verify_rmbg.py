#!/usr/bin/env python3
"""Verify RMBG-2.0 output and check model location."""
from PIL import Image
import os
import glob
import numpy as np

# Check output
img = Image.open('E:/Projects/MiG-Studio/test-results/01_rmbg_test.png')
print('Output mode:', img.mode, 'size:', img.size)
print('Has alpha:', img.mode == 'RGBA')

# Check transparent pixels
if img.mode == 'RGBA':
    arr = np.array(img)
    alpha = arr[:, :, 3]
    transparent = int((alpha == 0).sum())
    total = alpha.size
    print('Transparent pixels: %d/%d (%.1f%%)' % (transparent, total, transparent/total*100))

# Check where rembg downloaded model
for root, dirs, files in os.walk(os.path.expanduser('~')):
    for f in files:
        if f.endswith('.onnx') or 'u2net' in f.lower() or 'rmbg' in f.lower():
            fp = os.path.join(root, f)
            print('Model file: %s (%.1f MB)' % (fp, os.path.getsize(fp)/1024/1024))
