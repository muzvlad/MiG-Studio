#!/usr/bin/env python3
"""Обновление manifest.json для SPEC 045 с новой иерархией суставов."""

import json
from pathlib import Path

MANIFEST_PATH = Path(__file__).resolve().parents[1] / 'docs' / 'art' / 'characters' / 'miron-gera' / 'manifest.json'
PARTS_DIR = MANIFEST_PATH.parent / 'parts'


def load_manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))


def get_part_info(char_key: str, part_id: str) -> dict | None:
    """Получает информацию о части из файла."""
    part_path = PARTS_DIR / f'{char_key}-{part_id}.png'
    if not part_path.exists():
        return None
    from PIL import Image
    img = Image.open(part_path)
    return {
        'width': img.width,
        'height': img.height,
    }


def build_new_manifest(old: dict) -> dict:
    new = old.copy()
    
    # Новая иерархия боунсов для SPEC 045
    # Root -> Torso -> (Neck -> Head, Shoulders -> Arms, Hips -> Legs)
    
    new_bones_miron = [
        {"id": "body", "name": "Корпус", "parentId": None, "offsetX": 0.5, "offsetY": 0.52, "rotation": 0},
        {"id": "head", "name": "Голова", "parentId": "neck", "offsetX": 0.033, "offsetY": -0.288, "rotation": 0},
        {"id": "neck", "name": "Шея", "parentId": "body", "offsetX": -0.021, "offsetY": -0.283, "rotation": 0},
        
        # Left arm: shoulder -> upper_arm -> forearm -> hand
        {"id": "shoulder-l", "name": "Левое плечо", "parentId": "body", "offsetX": -0.264, "offsetY": -0.247, "rotation": 0},
        {"id": "upper-arm-l", "name": "Левое плечо (верх)", "parentId": "shoulder-l", "offsetX": 0.0, "offsetY": 0.3, "rotation": 0},
        {"id": "forearm-l", "name": "Левое предплечье", "parentId": "upper-arm-l", "offsetX": 0.0, "offsetY": 0.7, "rotation": 0},
        {"id": "hand-l", "name": "Левая кисть", "parentId": "forearm-l", "offsetX": 0.0, "offsetY": 0.8, "rotation": 0},
        
        # Right arm
        {"id": "shoulder-r", "name": "Правое плечо", "parentId": "body", "offsetX": 0.167, "offsetY": -0.247, "rotation": 0},
        {"id": "upper-arm-r", "name": "Правое плечо (верх)", "parentId": "shoulder-r", "offsetX": 0.0, "offsetY": 0.3, "rotation": 0},
        {"id": "forearm-r", "name": "Правое предплечье", "parentId": "upper-arm-r", "offsetX": 0.0, "offsetY": 0.7, "rotation": 0},
        {"id": "hand-r", "name": "Правая кисть", "parentId": "forearm-r", "offsetX": 0.0, "offsetY": 0.8, "rotation": 0},
        
        # Left leg: thigh -> knee -> shin -> foot
        {"id": "thigh-l", "name": "Левое бедро", "parentId": "body", "offsetX": -0.148, "offsetY": 0.173, "rotation": 0},
        {"id": "knee-l", "name": "Левое колено", "parentId": "thigh-l", "offsetX": -0.018, "offsetY": 0.5, "rotation": 0},
        {"id": "shin-l", "name": "Левая голень", "parentId": "knee-l", "offsetX": -0.058, "offsetY": 0.5, "rotation": 0},
        {"id": "foot-l", "name": "Левая стопа", "parentId": "shin-l", "offsetX": 0.0, "offsetY": 0.5, "rotation": 0},
        
        # Right leg
        {"id": "thigh-r", "name": "Правое бедро", "parentId": "body", "offsetX": 0.091, "offsetY": 0.173, "rotation": 0},
        {"id": "knee-r", "name": "Правое колено", "parentId": "thigh-r", "offsetX": 0.021, "offsetY": 0.5, "rotation": 0},
        {"id": "shin-r", "name": "Правая голень", "parentId": "knee-r", "offsetX": 0.018, "offsetY": 0.5, "rotation": 0},
        {"id": "foot-r", "name": "Правая стопа", "parentId": "shin-r", "offsetX": 0.0, "offsetY": 0.5, "rotation": 0},
    ]
    
    new_bones_gera = [
        {"id": "body", "name": "Корпус", "parentId": None, "offsetX": 0.43, "offsetY": 0.576, "rotation": 0},
        {"id": "head", "name": "Голова", "parentId": "neck", "offsetX": 0.0, "offsetY": -0.27, "rotation": 0},
        {"id": "neck", "name": "Шея", "parentId": "body", "offsetX": 0.0, "offsetY": -0.262, "rotation": 0},
        
        {"id": "shoulder-l", "name": "Левое плечо", "parentId": "body", "offsetX": -0.207, "offsetY": -0.235, "rotation": 0},
        {"id": "upper-arm-l", "name": "Левое плечо (верх)", "parentId": "shoulder-l", "offsetX": 0.0, "offsetY": 0.3, "rotation": 0},
        {"id": "forearm-l", "name": "Левое предплечье", "parentId": "upper-arm-l", "offsetX": 0.0, "offsetY": 0.7, "rotation": 0},
        {"id": "hand-l", "name": "Левая кисть", "parentId": "forearm-l", "offsetX": 0.0, "offsetY": 0.8, "rotation": 0},
        
        {"id": "shoulder-r", "name": "Правое плечо", "parentId": "body", "offsetX": 0.215, "offsetY": -0.239, "rotation": 0},
        {"id": "upper-arm-r", "name": "Правое плечо (верх)", "parentId": "shoulder-r", "offsetX": 0.0, "offsetY": 0.3, "rotation": 0},
        {"id": "forearm-r", "name": "Правое предплечье", "parentId": "upper-arm-r", "offsetX": 0.0, "offsetY": 0.7, "rotation": 0},
        {"id": "hand-r", "name": "Правая кисть", "parentId": "forearm-r", "offsetX": 0.0, "offsetY": 0.8, "rotation": 0},
        
        {"id": "thigh-l", "name": "Левое бедро", "parentId": "body", "offsetX": -0.111, "offsetY": 0.197, "rotation": 0},
        {"id": "knee-l", "name": "Левое колено", "parentId": "thigh-l", "offsetX": 0.0, "offsetY": 0.5, "rotation": 0},
        {"id": "shin-l", "name": "Левая голень", "parentId": "knee-l", "offsetX": -0.015, "offsetY": 0.5, "rotation": 0},
        {"id": "foot-l", "name": "Левая стопа", "parentId": "shin-l", "offsetX": 0.0, "offsetY": 0.5, "rotation": 0},
        
        {"id": "thigh-r", "name": "Правое бедро", "parentId": "body", "offsetX": 0.126, "offsetY": 0.197, "rotation": 0},
        {"id": "knee-r", "name": "Правое колено", "parentId": "thigh-r", "offsetX": 0.037, "offsetY": 0.5, "rotation": 0},
        {"id": "shin-r", "name": "Правая голень", "parentId": "knee-r", "offsetX": 0.007, "offsetY": 0.5, "rotation": 0},
        {"id": "foot-r", "name": "Правая стопа", "parentId": "shin-r", "offsetX": 0.0, "offsetY": 0.5, "rotation": 0},
    ]
    
    # Части для Мирона
    miron_parts = [
        # Основные части тела
        {"id": "head", "name": "miron-head.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 40, "opacity": 1},
        {"id": "torso", "name": "miron-torso.png", "boneId": "body", "pivotX": 0.520, "pivotY": 0.557, "offsetX": 0.0, "offsetY": -0.011, "scale": 1.414, "zIndex": 20, "opacity": 1},
        {"id": "neck", "name": "miron-neck.png", "boneId": "neck", "pivotX": 0.506, "pivotY": 0.603, "offsetX": -0.021, "offsetY": -0.283, "scale": 0.628, "zIndex": 35, "opacity": 1},
        
        # Левая рука
        {"id": "shoulder-l", "name": "miron-shoulder-l.png", "boneId": "shoulder-l", "pivotX": 0.5, "pivotY": 0.5, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 30, "opacity": 1},
        {"id": "upper-arm-l", "name": "miron-upper-arm-l.png", "boneId": "upper-arm-l", "pivotX": 0.5, "pivotY": 0.2, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 31, "opacity": 1},
        {"id": "forearm-l", "name": "miron-forearm-l.png", "boneId": "forearm-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 32, "opacity": 1},
        {"id": "hand-l", "name": "miron-hand-l.png", "boneId": "hand-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 33, "opacity": 1},
        
        # Правая рука
        {"id": "shoulder-r", "name": "miron-shoulder-r.png", "boneId": "shoulder-r", "pivotX": 0.5, "pivotY": 0.5, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 30, "opacity": 1},
        {"id": "upper-arm-r", "name": "miron-upper-arm-r.png", "boneId": "upper-arm-r", "pivotX": 0.5, "pivotY": 0.2, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 31, "opacity": 1},
        {"id": "forearm-r", "name": "miron-forearm-r.png", "boneId": "forearm-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 32, "opacity": 1},
        {"id": "hand-r", "name": "miron-hand-r.png", "boneId": "hand-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 33, "opacity": 1},
        
        # Левая нога
        {"id": "thigh-l", "name": "miron-thigh-l.png", "boneId": "thigh-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 10, "opacity": 1},
        {"id": "knee-l", "name": "miron-knee-l.png", "boneId": "knee-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 11, "opacity": 1},
        {"id": "shin-l", "name": "miron-shin-l.png", "boneId": "shin-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 12, "opacity": 1},
        {"id": "foot-l", "name": "miron-leg-l-foot.png", "boneId": "foot-l", "pivotX": 0.924, "pivotY": 0.209, "offsetX": 0.0, "offsetY": 0.0, "scale": 0.570, "zIndex": 13, "opacity": 1},
        
        # Правая нога
        {"id": "thigh-r", "name": "miron-thigh-r.png", "boneId": "thigh-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 10, "opacity": 1},
        {"id": "knee-r", "name": "miron-knee-r.png", "boneId": "knee-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 11, "opacity": 1},
        {"id": "shin-r", "name": "miron-shin-r.png", "boneId": "shin-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 12, "opacity": 1},
        {"id": "foot-r", "name": "miron-leg-r-foot.png", "boneId": "foot-r", "pivotX": 0.149, "pivotY": 0.209, "offsetX": 0.0, "offsetY": 0.0, "scale": 0.534, "zIndex": 13, "opacity": 1},
    ]
    
    miron_overlays = [
        {"id": "blink-stage-1", "name": "miron-blink-stage-1.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 50, "opacity": 0},
        {"id": "blink-stage-2", "name": "miron-blink-stage-2.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 50, "opacity": 0},
        {"id": "blink-stage-3", "name": "miron-blink-stage-3.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 50, "opacity": 0},
        {"id": "blink", "name": "miron-blink.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 50, "opacity": 0},
        {"id": "mouth-open", "name": "miron-mouth-open.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 53, "opacity": 0},
        {"id": "mouth-closed", "name": "miron-mouth-closed.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 52, "opacity": 0},
        {"id": "eyes-open", "name": "miron-eyes-open.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 51, "opacity": 0},
        {"id": "expression-happy", "name": "miron-expression-happy.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 51, "opacity": 0},
        {"id": "expression-surprise", "name": "miron-expression-surprise.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 51, "opacity": 0},
        {"id": "expression-sad", "name": "miron-expression-sad.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 51, "opacity": 0},
        {"id": "expression-displeased", "name": "miron-expression-displeased.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 51, "opacity": 0},
        {"id": "eyebrow-question", "name": "miron-eyebrow-question.png", "boneId": "head", "pivotX": 0.375, "pivotY": 0.972, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.097, "zIndex": 52, "opacity": 0},
    ]
    
    # Части для Геры
    gera_parts = [
        {"id": "head", "name": "gera-head.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 40, "opacity": 1},
        {"id": "torso", "name": "gera-torso.png", "boneId": "body", "pivotX": 0.465, "pivotY": 0.573, "offsetX": 0.0, "offsetY": 0.021, "scale": 1.746, "zIndex": 20, "opacity": 1},
        {"id": "neck", "name": "gera-neck.png", "boneId": "neck", "pivotX": 0.406, "pivotY": 0.278, "offsetX": 0.0, "offsetY": -0.262, "scale": 0.564, "zIndex": 35, "opacity": 1},
        
        {"id": "shoulder-l", "name": "gera-shoulder-l.png", "boneId": "shoulder-l", "pivotX": 0.5, "pivotY": 0.5, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 30, "opacity": 1},
        {"id": "upper-arm-l", "name": "gera-upper-arm-l.png", "boneId": "upper-arm-l", "pivotX": 0.5, "pivotY": 0.2, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 31, "opacity": 1},
        {"id": "forearm-l", "name": "gera-forearm-l.png", "boneId": "forearm-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 32, "opacity": 1},
        {"id": "hand-l", "name": "gera-hand-l.png", "boneId": "hand-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 33, "opacity": 1},
        
        {"id": "shoulder-r", "name": "gera-shoulder-r.png", "boneId": "shoulder-r", "pivotX": 0.5, "pivotY": 0.5, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 30, "opacity": 1},
        {"id": "upper-arm-r", "name": "gera-upper-arm-r.png", "boneId": "upper-arm-r", "pivotX": 0.5, "pivotY": 0.2, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 31, "opacity": 1},
        {"id": "forearm-r", "name": "gera-forearm-r.png", "boneId": "forearm-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 32, "opacity": 1},
        {"id": "hand-r", "name": "gera-hand-r.png", "boneId": "hand-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 33, "opacity": 1},
        
        {"id": "thigh-l", "name": "gera-thigh-l.png", "boneId": "thigh-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 10, "opacity": 1},
        {"id": "knee-l", "name": "gera-knee-l.png", "boneId": "knee-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 11, "opacity": 1},
        {"id": "shin-l", "name": "gera-shin-l.png", "boneId": "shin-l", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 12, "opacity": 1},
        {"id": "foot-l", "name": "gera-leg-l-foot.png", "boneId": "foot-l", "pivotX": 1.375, "pivotY": 0.45, "offsetX": 0.0, "offsetY": 0.0, "scale": 0.282, "zIndex": 13, "opacity": 1},
        
        {"id": "thigh-r", "name": "gera-thigh-r.png", "boneId": "thigh-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 10, "opacity": 1},
        {"id": "knee-r", "name": "gera-knee-r.png", "boneId": "knee-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 11, "opacity": 1},
        {"id": "shin-r", "name": "gera-shin-r.png", "boneId": "shin-r", "pivotX": 0.5, "pivotY": 0.1, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.0, "zIndex": 12, "opacity": 1},
        {"id": "foot-r", "name": "gera-leg-r-foot.png", "boneId": "foot-r", "pivotX": 0.288, "pivotY": 0.45, "offsetX": 0.0, "offsetY": 0.0, "scale": 0.644, "zIndex": 13, "opacity": 1},
    ]
    
    gera_overlays = [
        {"id": "blink-stage-1", "name": "gera-blink-stage-1.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 50, "opacity": 0},
        {"id": "blink-stage-2", "name": "gera-blink-stage-2.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 50, "opacity": 0},
        {"id": "blink-stage-3", "name": "gera-blink-stage-3.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 50, "opacity": 0},
        {"id": "blink", "name": "gera-blink.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 50, "opacity": 0},
        {"id": "mouth-open", "name": "gera-mouth-open.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 53, "opacity": 0},
        {"id": "mouth-closed", "name": "gera-mouth-closed.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 52, "opacity": 0},
        {"id": "eyes-open", "name": "gera-eyes-open.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 51, "opacity": 0},
        {"id": "expression-happy", "name": "gera-expression-happy.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 51, "opacity": 0},
        {"id": "expression-surprise", "name": "gera-expression-surprise.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 51, "opacity": 0},
        {"id": "expression-sad", "name": "gera-expression-sad.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 51, "opacity": 0},
        {"id": "expression-displeased", "name": "gera-expression-displeased.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 51, "opacity": 0},
        {"id": "eyebrow-question", "name": "gera-eyebrow-question.png", "boneId": "head", "pivotX": 0.549, "pivotY": 0.951, "offsetX": 0.0, "offsetY": 0.0, "scale": 1.429, "zIndex": 52, "opacity": 0},
    ]
    
    # Обновляем персонажей
    for char in new['characters']:
        if char['characterId'] == 'miron':
            char['bones'] = new_bones_miron
            char['parts'] = miron_parts
            char['overlays'] = miron_overlays
            # Обновляем boneRoles
            char['boneRoles'] = {
                "body": "body",
                "head": "head",
                "neck": "neck",
                "arm_l": "shoulder-l",
                "arm_l_upper": "upper-arm-l",
                "arm_l_forearm": "forearm-l",
                "arm_l_hand": "hand-l",
                "arm_r": "shoulder-r",
                "arm_r_upper": "upper-arm-r",
                "arm_r_forearm": "forearm-r",
                "arm_r_hand": "hand-r",
                "leg_l": "thigh-l",
                "leg_l_lower": "knee-l",
                "leg_l_shin": "shin-l",
                "leg_l_foot": "foot-l",
                "leg_r": "thigh-r",
                "leg_r_lower": "knee-r",
                "leg_r_shin": "shin-r",
                "leg_r_foot": "foot-r",
            }
        elif char['characterId'] == 'gera':
            char['bones'] = new_bones_gera
            char['parts'] = gera_parts
            char['overlays'] = gera_overlays
            char['boneRoles'] = {
                "body": "body",
                "head": "head",
                "neck": "neck",
                "arm_l": "shoulder-l",
                "arm_l_upper": "upper-arm-l",
                "arm_l_forearm": "forearm-l",
                "arm_l_hand": "hand-l",
                "arm_r": "shoulder-r",
                "arm_r_upper": "upper-arm-r",
                "arm_r_forearm": "forearm-r",
                "arm_r_hand": "hand-r",
                "leg_l": "thigh-l",
                "leg_l_lower": "knee-l",
                "leg_l_shin": "shin-l",
                "leg_l_foot": "foot-l",
                "leg_r": "thigh-r",
                "leg_r_lower": "knee-r",
                "leg_r_shin": "shin-r",
                "leg_r_foot": "foot-r",
            }
    
    new['version'] = 2
    return new


def main():
    old = load_manifest()
    new = build_new_manifest(old)
    MANIFEST_PATH.write_text(json.dumps(new, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Manifest updated: {MANIFEST_PATH}')
    print(f'Version: {new["version"]}')
    for char in new['characters']:
        print(f"  {char['characterId']}: {len(char['bones'])} bones, {len(char['parts'])} parts, {len(char['overlays'])} overlays")


if __name__ == '__main__':
    main()