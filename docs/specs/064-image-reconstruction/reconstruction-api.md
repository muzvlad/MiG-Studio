# SPEC-064 — Reconstruction API: API документация реконструкции

**Дата:** 20.12.2026  
**Статус:** ЗАВЕРШЁН  
**Объект:** API для конвейера восстановления скрытых областей (Inpainting).

---

## 1. Базовый URL

Все маршруты доступны по адресу: `http://<host>:<port>/api/v1/asset-pipeline/`

Все запросы требуют заголовок `X-Mig-Request: 1`.

---

## 2. Маршруты

### 2.1 POST /api/v1/asset-pipeline/reconstruct

Восстанавливает скрытые области изображения (инпейнтинг).

**Запрос:**
```json
{
  "assetId": "string",
  "imagePath": "string",
  "maskPath": "string",
  "maskId": "string",
  "modelId": "opencv-telea" | "opencv-ns" | "lama",
  "operationType": "object-removal" | "hidden-area" | "object-completion" | "region-repair",
  "blendRadius": 0-20
}
```

**Ответ (успех):**
```json
{
  "assetId": "string",
  "maskId": "string",
  "resultPath": "string",
  "restoredAreaPercent": 0-100,
  "processingTimeMs": number,
  "modelId": "string",
  "vramPeakMb": number (опционально),
  "versionId": "string"
}
```

**Ответ (ошибка):**
```json
{
  "error": {
    "code": "MODEL_UNAVAILABLE" | "RECONSTRUCTION_FAILED",
    "message": "string",
    "requestId": "string"
  }
}
```

---

### 2.2 POST /api/v1/asset-pipeline/save-mask

Сохраняет отредактированную маску как PNG-файл.

**Запрос:**
```json
{
  "assetId": "string",
  "maskId": "string",
  "maskName": "string",
  "maskData": "string (base64 PNG)",
  "originalImagePath": "string"
}
```

**Ответ (успех):**
```json
{
  "assetId": "string",
  "maskId": "string",
  "maskName": "string",
  "maskPath": "string",
  "width": number,
  "height": number,
  "sizeBytes": number,
  "checksumSha256": "string"
}
```

---

### 2.3 POST /api/v1/asset-pipeline/export-masked-object

Экспортирует объект с прозрачностью (композитинг оригинала с маской).

**Запрос:**
```json
{
  "assetId": "string",
  "maskId": "string",
  "outputName": "string",
  "originalImagePath": "string",
  "maskPath": "string"
}
```

**Ответ (успех):**
```json
{
  "assetId": "string",
  "maskId": "string",
  "exportPath": "string",
  "width": number,
  "height": number,
  "sizeBytes": number,
  "checksumSha256": "string",
  "versionId": "string"
}
```

---

### 2.4 GET /api/v1/asset-pipeline/models

Возвращает доступность всех моделей реконструкции.

**Ответ:**
```json
[
  {
    "modelId": "rmbg-2.0",
    "available": boolean,
    "vramRequiredMb": number,
    "errorMessage": "string (опционально)"
  },
  {
    "modelId": "sam",
    "available": boolean,
    "vramRequiredMb": number,
    "errorMessage": "string (опционально)"
  },
  {
    "modelId": "opencv-telea",
    "available": boolean,
    "vramRequiredMb": 0,
    "errorMessage": null
  },
  {
    "modelId": "opencv-ns",
    "available": boolean,
    "vramRequiredMb": 0,
    "errorMessage": null
  },
  {
    "modelId": "lama",
    "available": boolean,
    "vramRequiredMb": number,
    "errorMessage": "string (опционально)"
  }
]
```

---

## 3. Коды ошибок

| Код | HTTP | Описание |
|-----|------|----------|
| `MODEL_UNAVAILABLE` | 409 | Запрашиваемая модель не установлена |
| `RECONSTRUCTION_FAILED` | 500 | Ошибка выполнения инпейнтинга |
| `ASSET_EXPORT_FAILED` | 500 | Ошибка экспорта результата |
| `ANIMATION_CLIP_INVALID` | 422 | Файл не найден или некорректный |

---

## 4. Пример использования

```bash
# 1. Проверить доступность моделей
curl -X GET http://localhost:3000/api/v1/asset-pipeline/models \
  -H "X-Mig-Request: 1"

# 2. Восстановить скрытую область
curl -X POST http://localhost:3000/api/v1/asset-pipeline/reconstruct \
  -H "X-Mig-Request: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "assetId": "asset_abc123",
    "imagePath": "assets/asset_abc123/working.png",
    "maskPath": "assets/asset_abc123/masks/mask_xyz.png",
    "maskId": "mask_xyz",
    "modelId": "opencv-telea",
    "operationType": "object-removal",
    "blendRadius": 3
  }'

# 3. Экспортировать восстановленный объект
curl -X POST http://localhost:3000/api/v1/asset-pipeline/export-masked-object \
  -H "X-Mig-Request: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "assetId": "asset_abc123",
    "maskId": "mask_xyz",
    "outputName": "restored_object",
    "originalImagePath": "assets/asset_abc123/working.png",
    "maskPath": "assets/asset_abc123/masks/mask_xyz.png"
  }'
```

---
