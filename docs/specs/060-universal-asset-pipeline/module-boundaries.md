# SPEC-060 — Module Boundaries: Границы модулей Universal Asset Production Pipeline

**Дата:** 19.12.2026  
**Статус:** В РАЗРАБОТКЕ  
**Объект:** Определение границ и ответственности модулей Universal Asset Production Pipeline

---

## 1. Цель документа

Определить границы ответственности, интерфейсы и форматы данных для каждого функционального направления системы. Каждый модуль должен быть независимым, заменяемым и легко тестируемым.

---

## 2. Общая схема взаимодействия модулей

```
Пользователь → UI → Input Validation → Generation → Segmentation → Extraction → Reconstruction → Edge Refinement → Quality Control → Asset Storage → Assembly
```

Каждый модуль принимает входные данные, выполняет свою функцию и передает результат следующему модулю. Между модулями передаются только сертифицированные форматы данных.

---

## 3. Направление A: Image Generation (Создание изображений)

### Ответственность
Генерация новых изображений по текстовому описанию с использованием локального ComfyUI сервера.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| modelId | string | Идентификатор модели генерации |
| prompt | string | Текстовое описание изображения |
| negativePrompt | string | Отрицательный промпт |
| width | number | Ширина изображения (кратно 8) |
| height | number | Высота изображения (кратно 8) |
| steps | number | Количество шагов диффузии |
| cfg | number | Коэффициент направленности |
| seed | number | Система случайных чисел |
| samplerName | string | Имя сэмплера |
| scheduler | string | Имя планировщика |
| category | string | Категория материала (backgrounds, props) |
| name | string | Имя ассета |
| description | string | Описание ассета |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| filePath | string | Абсолютный путь к сгенерированному PNG |
| width | number | Ширина изображения |
| height | number | Высота изображения |
| seed | number | Использованный seed |
| generationTime | number | Время генерации (мс) |
| checksum | string | SHA-256 файла |

### Зависимости
- @mig-studio/media-core (findFfmpeg, resolveComfyUiEndpoint)
- @mig-studio/contracts (generation schemas)

### Обработка ошибок
- GenerationFailure (код генерации)
- GenerationEndpointNotLocal (адрес не loopback)
- GenerationTimeout (превышено время ожидания)

### Критерии качества
- Размер изображения совпадает с заданным
- Изображение является валидным PNG
- Нет артефактов сжатия

---

## 4. Направление B: Object Segmentation (Выделение объектов)

### Ответственность
Автоматическое выделение объектов на изображении с помощью нейросетевых моделей.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к исходному изображению |
| modelId | string | Идентификатор модели сегментации (RMBG-2.0, SAM, rembg) |
| targetObjects | string[] | Список объектов для выделения (если применимо) |
| confidenceThreshold | number | Порог уверенности (0-1) |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| masks | Array<{ objectId, maskPath, boundingBox, confidence }> | Маски найденных объектов |
| totalObjects | number | Количество найденных объектов |
| processingTime | number | Время обработки (мс) |

### Зависимости
- Python (rembg, SAM, OpenCV)
- @mig-studio/media-core (обработка изображений)

### Обработка ошибок
- SegmentationFailure (не удалось выделить объект)
- ModelNotFound (модель не найдена)
- InsufficientVRAM (недостаточно видеопамяти)

### Критерии качества
- Точность границ объекта > 90%
- Отсутствие пустых масок
- Сохранение всех объектов на изображении

---

## 5. Направление C: Character Decomposition (Разделение персонажей на части)

### Ответственность
Разделение персонажа на анатомические части (голова, torso, руки, ноги и т.д.) для дальнейшей анимации.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к изображению персонажа |
| characterProfile | object | Документ профиля персонажа (кости, части, пивоты) |
| segmentationMask | string | Путь к маске сегментации (опционально) |
| manualCorrections | Array | Ручные коррекции масок (если есть) |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| parts | Array<{ partId, imagePath, pivotX, pivotY, offsetX, offsetY, scale, zIndex }> | Извлеченные части |
| manifest | object | Документ профиля персонажа с путями к частям |
| totalParts | number | Количество извлеченных частей |

### Зависимости
- @mig-studio/contracts (characterProfileDocumentSchema)
- @mig-studio/shared (キャラクタープレイスメント)

### Обработка ошибок
- PartExtractionFailed (не удалось извлечь часть)
- MissingProfile (профиль персонажа не найден)
- InvalidPivot (некорректный pivot)

### Критерии качества
- Каждая часть имеет непрозрачный центр
- Части не перекрываются некорректно
- Pivot точки находятся на анатомически корректных位циях

---

## 6. Направление D: Background Removal (Удаление фона)

### Ответственность
Автоматическое удаление фона с изображений, оставляя только объект на прозрачном фоне.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к исходному изображению |
| modelId | string | Идентификатор модели (RMBG-2.0, rembg) |
| preserveEdges | boolean | Сохранять ли детали краев |
| featherRadius | number | Радиус смягчения краев |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к результату с прозрачным фоном |
| maskPath | string | Путь к маске сегментации |
| removedArea | number | Процент удаленного фона |

### Зависимости
- Python (rembg, RMBG-2.0)
- @mig-studio/media-core

### Обработка ошибок
- BackgroundRemovalFailed (не удалось удалить фон)
- ModelNotFound (модель не найдена)

### Критерии качества
- Фон полностью удален (0 пикселей фона на объекте)
- Объект полностью сохранен (0 потерь пикселей объекта)
- Края объекта не имеют ореолов

---

## 7. Направление E: Image Reconstruction (Восстановление скрытых областей)

### Ответственность
Восстановление скрытых областей при разделении перекрывающихся объектов (инпейнтинг).

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к исходному изображению |
| maskPath | string | Путь к маске скрытой области |
| modelId | string | Идентификатор модели (LaMa, SD 1.5 Inpainting) |
| blendRadius | number | Радиус смешивания с окружающей областью |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к восстановленному изображению |
| restoredArea | number | Процент восстановленной области |
| confidence | number | Уверенность восстановления (0-1) |

### Зависимости
- Python (LaMa, SD 1.5 Inpainting, OpenCV)
- @mig-studio/media-core

### Обработка ошибок
- ReconstructionFailed (не удалось восстановить область)
- MaskInvalid (маска скрытой области некорректна)

### Критерии качества
- Восстановленная область не имеет видимых артефактов
- Текстура восстановленной области соответствует surrounds
- Граница восстановления невидима

---

## 8. Направление F: Edge Refinement (Обработка контуров и прозрачности)

### Ответственность
Обработка краев изображений: анти-алиasing, удаление ореолов, растяжение краёв для перекрытия.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к изображению |
| antiAliasLevel | number | Уровень анти-алиасинга (1-4x) |
| removeHalos | boolean | Удалять ли ореолы |
| overlapPixels | number | Пикселей перекрытия для суставов |
| materialType | string | Тип материала (hair, skin, fabric, metal, general) |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к обработанному изображению |
| edgeQuality | number | Оценка качества краев (0-1) |
| haloPixels | number | Количество удаленных ореольных пикселей |

### Зависимости
- Python (OpenCV, PIL, NumPy)
- @mig-studio/media-core

### Обработка ошибок
- EdgeProcessingFailed (не удалось обработать края)
- InvalidImageFormat (неподдерживаемый формат)

### Критерии качества
- Края не имеют зубцов
- Нет белых/чёрных ореолов
- Прозрачные пиксели имеют корректные значения альфы

---

## 9. Направление G: Asset Assembly (Сборка композиций)

### Ответственность
Сборка персонажей и сцен из отдельных частей с учетом рига, позы и анимации.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| characterProfile | object | Документ профиля персонажа (кости, части, пивоты) |
| parts | Array<{ partId, imagePath }> | Части персонажа |
| animationClip | object | Документ анимационного клипа |
| timeMs | number | Время в клипе (мс) |
| canvasSize | { width, height } | Размер холста |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к собранному кадру |
| rigState | object | Состояние рига после сборки |
| partsPlacement | Array<{ partId, anchorX, anchorY, angle, opacity }> | Размещение частей |

### Зависимости
- @mig-studio/shared (animation.ts, rig.ts)
- @mig-studio/contracts (character-production.ts, animation.ts)

### Обработка ошибок
- AssemblyFailed (не удалось собрать персонажа)
- MissingPart (отсутствует часть)
- InvalidProfile (некорректный профиль)

### Критерии качества
- Части не разрываются при движении
- Суставы соединены без зазоров
- Пропорции персонажа соответствуют профилю

---

## 10. Направление H: Quality Control (Автоматическая и визуальная проверка)

### Ответственность
Автоматическая и визуальная проверка качества ассетов на всех этапах конвейера.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| imagePath | string | Путь к изображению для проверки |
| referencePath | string | Путь к эталонному изображению (опционально) |
| checkTypes | string[] | Типы проверок (technical, motion, assembly, visual) |
| thresholds | object | Пороговые значения для каждой проверки |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| overallStatus | string | PASS / FAIL / NOT VERIFIED |
| checks | Array<{ name, status, details }> | Результаты отдельных проверок |
| defects | Array<{ type, location, severity, description }> | Обнаруженные дефекты |
| recommendations | string[] | Рекомендации по исправлению |

### Зависимости
- Python (OpenCV, PIL, NumPy)
- @mig-studio/contracts (схемы отчетов)

### Обработка ошибок
- QualityCheckFailed (не удалось выполнить проверку)
- InvalidThresholds (некорректные пороговые значения)

### Критерии качества
- Все автоматические проверки пройдены
- Визуальное качество подтверждено пользователем
- Дефекты документаризованы

---

## 10. Направление I: Asset Management (Версии, исходники, результаты и история обработки)

### Ответственность
Хранение, версионирование и отслеживание ассетов на всех этапах конвейера.

### Входные данные
| Поле | Тип | Описание |
|------|-----|----------|
| assetId | string | Уникальный идентификатор ассета |
| assetType | string | Тип ассета (character, part, background, overlay) |
| sourcePath | string | Путь к исходному файлу |
| processedPath | string | Путь к обработанному файлу |
| metadata | object | Метаданные ассета (размер, формат, дата создания) |
| version | string | Версия ассета |

### Выходные данные
| Поле | Тип | Описание |
|------|-----|----------|
| assetRecord | object | Запись об активе в хранилище |
| versionHistory | Array<{ version, timestamp, changes, author }> | История изменений |
| storagePath | string | Путь к хранящемуся ассету |

### Зависимости
- @mig-studio/contracts (схемы ассетов)
- Файловая система (локальное хранилище)

### Обработка ошибок
- AssetNotFound (ассет не найден)
- VersionConflict (конфликт версий)
- StorageError (ошибка хранилища)

### Критерии качества
- Каждый ассет имеет уникальный идентификатор
- Каждая версия имеет полную историю изменений
- Можно откатиться к любой предыдущей версии

---

## 11. Интерфейсы между модулями

### Формат передачи данных между модулями

Все модули обмениваются данными через JSON-структуры, определенные в контрактах (@mig-studio/contracts). Основные интерфейсы:

| Модуль → | Segmentation | Extraction | Reconstruction | Edge Refinement | Assembly | Quality Control |
|----------|-------------|------------|----------------|-----------------|----------|-----------------|
| **Generation** | ImagePath | ImagePath + Mask | ImagePath + Mask | ImagePath | N/A | ImagePath + Report |
| **Segmentation** | - | ImagePath + Mask | N/A | ImagePath + Mask | N/A | ImagePath + Report |
| **Extraction** | - | - | ImagePath + Parts | ImagePath + Parts | ImagePath + Parts | ImagePath + Report |
| **Reconstruction** | - | - | - | ImagePath + Parts | ImagePath + Parts | ImagePath + Report |
| **Edge Refinement** | - | - | - | - | ImagePath + Parts | ImagePath + Report |
| **Assembly** | - | - | - | - | - | ImagePath + RigState + Report |

### Формат промежуточного хранения

Все промежуточные результаты хранятся в каталоге `temp/` Attempt директории:
```
temp/
  attempt-{id}/
    input/
      original.png
    segmentation/
      masks/
        object-1.png
        object-2.png
    extraction/
      parts/
        head.png
        torso.png
        arm-l.png
        ...
    reconstruction/
      restored/
        torso-restored.png
    edge-refinement/
      refined/
        head-refined.png
        torso-refined.png
    assembly/
      composed/
        frame-001.png
        frame-002.png
    quality-control/
      report.json
      defects/
        defect-1.png
```

### Обработка ошибок между модулями

Каждый модуль возвращает результат в едином формате:
```json
{
  "status": "success" | "error" | "warning",
  "data": { ... },
  "errors": [ { "code", "message", "severity" } ],
  "warnings": [ { "code", "message", "severity" } ]
}
```

Если модуль возвращает ошибку, конвейер останавливается и возвращает ошибку пользователю.

---

## 11. Управление ресурсами

### VRAM управление
- Каждый модуль освобождает VRAM после завершения работы
- Генерация изображений (ComfyUI) освобождает VRAM после завершения
- Сегментация и восстановление выполняются последовательно, не параллельно

### RAM управление
- Промежуточные изображения кэшируются на диске, а не в памяти
- Большие изображения обрабатываются по частям (тайлинг), если превышают 2048×2048

### Временные файлы
- Все промежуточные файлы хранятся в `temp/attempt-{id}/`
- После успешного завершения конвейера temp-каталог может быть очищен
- При ошибке temp-каталог сохраняется для отладки

---

## 12. Связанные документы

| Документ | Путь | Роль |
|----------|------|------|
| technology-selection-matrix.md | `docs/specs/060-universal-asset-pipeline/technology-selection-matrix.md` | Выбор технологий |
| benchmark-results.md | `docs/specs/060-universal-asset-pipeline/benchmark-results.md` | Результаты тестирования |
| final-architecture.md | `docs/specs/060-universal-asset-pipeline/final-architecture.md` | Целевая архитектура |
| priority-matrix.md | `docs/specs/060-universal-asset-pipeline/priority-matrix.md` | Матрица приоритетов |
| implementation-specification.md | `docs/specs/060-universal-asset-pipeline/implementation-specification.md` | Техническая спецификация |
| final-implementation-roadmap.md | `docs/specs/060-universal-asset-pipeline/final-implementation-roadmap.md` | Дорожная карта |
