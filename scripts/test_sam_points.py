#!/usr/bin/env python3
"""Test SAM point-based segmentation."""
import sys
sys.path.insert(0, 'scripts/asset-pipeline')
from segment import segment_with_sam
import json

# Test point-based segmentation on character image
result = segment_with_sam(
    input_path='E:/Projects/MiG-Studio/test-images/01_character_solid_bg.png',
    output_dir='E:/Projects/MiG-Studio/test-results/sam_points',
    model='sam',
    confidence_threshold=0.5,
    positive_points=[{'x': 255, 'y': 275}],
)
print(json.dumps(result, indent=2, ensure_ascii=False))
