import cv2
import numpy as np

# Compare Telea vs LaMa on image 01
telea = cv2.imread('E:/Projects/MiG-Studio/test-results/spec065_benchmark/01_character_solid_bg/01_character_solid_bg_telea.png')
lama = cv2.imread('E:/Projects/MiG-Studio/test-results/spec065_benchmark/01_character_solid_bg/01_character_solid_bg_lama.png')

if telea is not None and lama is not None:
    diff = cv2.absdiff(telea, lama)
    print(f'Telea vs LaMa - Mean abs diff: {np.mean(diff):.2f}, Max diff: {np.max(diff)}')
    print(f'Telea shape: {telea.shape}, Lama shape: {lama.shape}')
else:
    print('One or both images not found')
    print(f'Telea exists: {cv2.imread("E:/Projects/MiG-Studio/test-results/spec065_benchmark/01_character_solid_bg/01_character_solid_bg_telea.png") is not None}')
    print(f'Lama exists: {cv2.imread("E:/Projects/MiG-Studio/test-results/spec065_benchmark/01_character_solid_bg/01_character_solid_bg_lama.png") is not None}')
