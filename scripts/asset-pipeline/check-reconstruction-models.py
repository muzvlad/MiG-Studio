#!/usr/bin/env python3
"""
Проверка доступности моделей реконструкции (SPEC-064).

Проверяет:
- OpenCV inpaint (Telea/NS) — всегда доступен, BSD лицензия
- LaMa (Large Mask Inpainting) — нейросеть, MIT лицензия, требует PyTorch + веса

Возвращает JSON со статусом каждой модели.
"""

import json
import sys
import os


def check_opencv_inpaint() -> dict:
    """Проверяет доступность rembg (RMBG-2.0 через rembg)."""
    try:
        import rembg
        return {
            'modelId': 'rmbg-2.0',
            'available': True,
            'vramRequiredMb': 4096,
            'errorMessage': None,
        }
    except ImportError:
        return {
            'modelId': 'rmbg-2.0',
            'available': False,
            'vramRequiredMb': 4096,
            'errorMessage': 'rembg не установлен. Установите: pip install rembg',
        }


def check_sam() -> dict:
    """Проверяет доступность SAM (segment-anything)."""
    try:
        import segment_anything
        return {
            'modelId': 'sam',
            'available': True,
            'vramRequiredMb': 6144,
            'errorMessage': None,
        }
    except ImportError:
        return {
            'modelId': 'sam',
            'available': False,
            'vramRequiredMb': 6144,
            'errorMessage': 'segment-anything не установлен. Установите: pip install git+https://github.com/facebookresearch/segment-anything.git',
        }


def check_opencv_inpaint() -> dict:
    """Проверяет доступность OpenCV inpaint (Telea/NS)."""
    try:
        import cv2
        available = hasattr(cv2, 'inpaint')
        return {
            'modelId': 'opencv-telea',
            'available': available,
            'vramRequiredMb': 0,
            'errorMessage': None if available else 'OpenCV inpaint не доступен',
            'method': 'telea',
        }, {
            'modelId': 'opencv-ns',
            'available': available,
            'vramRequiredMb': 0,
            'errorMessage': None if available else 'OpenCV inpaint не доступен',
            'method': 'ns',
        }
    except ImportError:
        return {
            'modelId': 'opencv-telea',
            'available': False,
            'vramRequiredMb': 0,
            'errorMessage': 'OpenCV не установлен',
            'method': 'telea',
        }, {
            'modelId': 'opencv-ns',
            'available': False,
            'vramRequiredMb': 0,
            'errorMessage': 'OpenCV не установлен',
            'method': 'ns',
        }


def check_lama() -> dict:
    """Проверяет доступность LaMa (Large Mask Inpainting)."""
    import torch
    import safetensors.torch

    model_path = os.path.join(os.path.dirname(__file__), 'models', 'lama', 'big-lama.safetensors')

    if not os.path.exists(model_path):
        return {
            'modelId': 'lama',
            'available': False,
            'vramRequiredMb': 4096,
            'errorMessage': 'Веса LaMa не найдены: ' + model_path,
        }

    try:
        with safetensors.safe_open(model_path, framework='pt') as f:
            keys = list(f.keys())
            if len(keys) > 0:
                return {
                    'modelId': 'lama',
                    'available': True,
                    'vramRequiredMb': 4096,
                    'errorMessage': None,
                }
            else:
                return {
                    'modelId': 'lama',
                    'available': False,
                    'vramRequiredMb': 4096,
                    'errorMessage': 'Веса LaMa повреждены (пустой чекпоинт)',
                }
    except Exception as e:
        return {
            'modelId': 'lama',
            'available': False,
            'vramRequiredMb': 4096,
            'errorMessage': f'Ошибка загрузки LaMa весов: {e}',
        }


def main():
    if len(sys.argv) < 3:
        print('Использование: check-reconstruction-models.py --model <rmbg-2.0|sam|opencv-telea|opencv-ns|lama> --output-json',
              file=sys.stderr)
        sys.exit(1)

    model_id = None
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--model' and i + 1 < len(sys.argv):
            model_id = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-json':
            output_json = True
            i += 1
        else:
            i += 1

    if not model_id:
        print('Необходимо указать --model', file=sys.stderr)
        sys.exit(1)

    if model_id == 'rmbg-2.0':
        result = check_rmbg()
    elif model_id == 'sam':
        result = check_sam()
    elif model_id in ('opencv-telea', 'opencv-ns'):
        teal_result, ns_result = check_opencv_inpaint()
        result = teal_result if model_id == 'opencv-telea' else ns_result
    elif model_id == 'lama':
        result = check_lama()
    else:
        result = {
            'modelId': model_id,
            'available': False,
            'vramRequiredMb': 0,
            'errorMessage': f'Неизвестная модель: {model_id}',
        }

    if output_json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
