#!/usr/bin/env python3
"""
Создаёт 8 тестовых изображений для SPEC-062ベンчмарка.
Реалистичные сцены, а не только геометрические примитивы.
"""

import os
import math
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = "E:/Projects/MiG-Studio/test-images"
os.makedirs(OUT, exist_ok=True)

def save(img, name):
    path = os.path.join(OUT, name)
    img.save(path, "PNG")
    print(f"  Created: {name} ({img.size[0]}x{img.size[1]}, {os.path.getsize(path)/1024:.1f} KB)")

# 1. Персонаж на однотонном фоне
# "Персонаж" - упрощённая фигурка с головой, телом, руками, ногами на синем фоне
img = Image.new("RGB", (512, 512), (70, 130, 180))  # steelblue фон
d = ImageDraw.Draw(img)
# Тело
d.ellipse([200, 220, 310, 380], fill=(220, 200, 180))
# Голова
d.ellipse([220, 130, 290, 220], fill=(240, 220, 200))
# Волосы
d.ellipse([215, 120, 295, 180], fill=(40, 30, 20))
# Глаза
d.ellipse([235, 155, 245, 165], fill=(20, 20, 20))
d.ellipse([255, 155, 265, 165], fill=(20, 20, 20))
# Руки
d.ellipse([170, 240, 205, 320], fill=(220, 200, 180))
d.ellipse([305, 240, 340, 320], fill=(220, 200, 180))
# Ноги
d.ellipse([220, 350, 260, 430], fill=(200, 180, 160))
d.ellipse([260, 350, 300, 430], fill=(200, 180, 160))
save(img, "01_character_solid_bg.png")

# 2. Персонаж на сложном фоне (городской пейзаж)
img = Image.new("RGB", (512, 512), (100, 150, 200))
d = ImageDraw.Draw(img)
# Здание
d.rectangle([50, 200, 200, 450], fill=(120, 100, 90))
d.rectangle([220, 180, 350, 450], fill=(140, 120, 110))
d.rectangle([370, 150, 480, 450], fill=(100, 90, 80))
# Окна
for wx in range(60, 190, 30):
    for wy in range(210, 440, 40):
        d.rectangle([wx, wy, wx+15, wy+20], fill=(255, 220, 150))
# Персонаж на фоне зданий
d.ellipse([320, 250, 390, 340], fill=(240, 220, 200))
d.ellipse([330, 270, 350, 290], fill=(20, 20, 20))
d.ellipse([360, 270, 380, 290], fill=(20, 20, 20))
d.rectangle([325, 300, 385, 390], fill=(220, 200, 180))
d.rectangle([310, 330, 345, 410], fill=(220, 200, 180))
d.rectangle([365, 330, 400, 410], fill=(220, 200, 180))
save(img, "02_character_complex_bg.png")

# 3. Несколько объектов в одном изображении
img = Image.new("RGB", (600, 400), (240, 240, 240))
d = ImageDraw.Draw(img)
# Яблоко
d.ellipse([100, 200, 180, 280], fill=(200, 30, 30))
d.ellipse([120, 190, 160, 230], fill=(20, 120, 40))  # листик
# Банан
d.ellipse([250, 150, 350, 250], fill=(230, 220, 40))
# Апельсин
d.ellipse([400, 220, 500, 320], fill=(240, 130, 40))
# Груша
d.ellipse([450, 100, 520, 180], fill=(180, 200, 60))
d.ellipse([455, 100, 515, 130], fill=(40, 140, 40))
save(img, "03_multiple_objects.png")

# 4. Предмет с тонкими деталями (сетчатая корзина)
img = Image.new("RGB", (400, 400), (220, 220, 200))
d = ImageDraw.Draw(img)
# Корзина
d.rectangle([150, 150, 250, 300], fill=(140, 100, 60), width=0)
d.rectangle([155, 155, 245, 295], fill=(220, 220, 200))  # отверстие
# Сетка
for x in range(165, 245, 15):
    d.line([x, 160, x, 290], fill=(120, 90, 50), width=2)
for y in range(165, 295, 15):
    d.line([155, y, 245, y], fill=(120, 90, 50), width=2)
save(img, "04_thin_details.png")

# 5. Объект с полупрозрачными элементами (стеклянная ваза с водой)
img = Image.new("RGB", (400, 400), (230, 240, 250))
d = ImageDraw.Draw(img)
# Ваза (полупрозрачное стекло - симулируем через наложение)
d.ellipse([150, 180, 250, 300], fill=(180, 200, 220))  # передняя стенка
d.ellipse([160, 160, 240, 280], fill=(200, 210, 230))  # задняя стенка (видна сквозь)
# Вода
d.rectangle([155, 200, 245, 280], fill=(120, 160, 200))
# Цветок
d.ellipse([170, 130, 230, 190], fill=(240, 80, 80))
d.ellipse([175, 140, 225, 170], fill=(20, 120, 200))
save(img, "05_transparent_elements.png")

# 6. Перекрывающиеся объекты (две кружки)
img = Image.new("RGB", (500, 400), (200, 200, 200))
d = ImageDraw.Draw(img)
# Первая кружка (сзади)
d.rectangle([120, 200, 200, 350], fill=(220, 80, 80))
d.ellipse([115, 190, 205, 210], fill=(180, 60, 60))  # верх
# Вторая кружка (впереди, перекрывает первую)
d.rectangle([180, 180, 260, 330], fill=(80, 140, 200))
d.ellipse([175, 170, 265, 190], fill=(60, 120, 180))  # верх
save(img, "06_overlapping_objects.png")

# 7. Объект с мелкими деталями по краям (цветок с тонкими лепестками)
img = Image.new("RGB", (500, 500), (255, 255, 240))
d = ImageDraw.Draw(img)
# Центр цветка
d.ellipse([230, 230, 270, 270], fill=(200, 150, 40))
# Тонкие лепестки
for i in range(12):
    angle = i * 30
    rad = math.radians(angle)
    x1 = 250 + int(60 * math.cos(rad))
    y1 = 250 + int(60 * math.sin(rad))
    x2 = 250 + int(90 * math.cos(rad))
    y2 = 250 + int(90 * math.sin(rad))
    d.line([x1, y1, x2, y2], fill=(240, 100, 100), width=3)
save(img, "07_fine_edge_details.png")

# 8. Изображение с неоднородным освещением (виньетка)
base = Image.new("RGB", (600, 600), (120, 80, 60))
d = ImageDraw.Draw(base)
# Объект в центре
d.ellipse([250, 250, 350, 350], fill=(200, 180, 160))
# Н uneven освещение - виньетка через градиентный слой
gradient = Image.new("L", (600, 600), 0)
gd = ImageDraw.Draw(gradient)
for r in range(300, 0, -5):
    alpha = int(255 * (1.0 - r / 300))
    gd.ellipse([300-r, 300-r, 300+r, 300+r], fill=alpha)
gradient = gradient.filter(ImageFilter.GaussianBlur(30))
# Накладываем градиент как маску освещения
img = Image.composite(base, Image.new("RGB", (600, 600), (30, 20, 15)), gradient)
save(img, "08_uneven_lighting.png")

print("\nВсе 8 тестовых изображений созданы в", OUT)
