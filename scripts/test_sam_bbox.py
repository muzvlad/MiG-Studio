#!/usr/bin/env python3
"""Test SAM bounding box segmentation."""
import sys
sys.path.insert(0, 'scripts/asset-pipeline')
from segment import segment_with_sam
import json

# Test bbox-based segmentation
result = segment_with_sam(
    input_path='E:/Projects/MiG-Studio/test-images/03_multiple_objects.png',
    output_dir='E:/Projects/MiG-Studio/test-results/sam_bbox',
    model='sam',
    confidence_threshold=0.5,
    bounding_box={'x': 90, 'y': 190, 'width': 100, 'height': 100},
)
print(json.dumps(result, indent=2, ensure_ascii=False))
