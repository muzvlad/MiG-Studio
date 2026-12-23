# Этап B — установка Wan 2.2 TI2V-5B

Дата: 15.12.2026  
Спецификация: `docs/specs/044-wan-2-2-ti2v-5b-video-generation.md`  
Продуктовая спецификация: SPEC-012  
Статус: **этап B закрыт, гейт B достигнут; дымовой прогон (B8) перенесён на решение владельца**

## 1. Итог одной строкой

ComfyUI `v0.49.0` (portable NVIDIA) установлен в `E:\Projects\MiG-Studio\tools\comfyui`
и работает на `127.0.0.1:8188`; три модели Wan 2.2 TI2V-5B (18 144 966 705 B)
скачаны, сверены по размеру и SHA-256 и видны загрузчикам ComfyUI; полный API-граф
принят валидатором в вариантах T2V и I2V. Ключевой непроверенный факт — реальное
сэмплирование Wan на RTX 4060 8 ГБ: прогон не выполнялся, потому что GPU был занят
сторонним процессом на 99%, а свободная физическая память составляла 1,24 GiB.
Код приложения на этапе B не менялся.

## 2. Установка ComfyUI

| Шаг | Результат |
|---|---|
| B1 | Каталог установки — `E:\Projects\MiG-Studio\tools\comfyui` (решение владельца). Каталог ComfyUI — `E:\Projects\MiG-Studio\tools\comfyui\ComfyUI`; значение записано в `app_settings.tool_paths.comfyui_root`, ключи `ffmpeg`, `piper`, `opentoonz` сохранены. Каталог `tools/` исключён из Git — модели вне репозитория |
| B2 | Показан объём: архив portable NVIDIA — 2 061 674 932 B (1,92 GiB), распакованный с PyTorch — порядка 6–7 GB. Подтверждение владельца получено |
| B3 | Установлен `ComfyUI_windows_portable_nvidia.7z`, релиз `v0.49.0` (размер сверен с GitHub Releases API). 7-Zip в системе отсутствует, распаковка выполнена штатным `bsdtar 3.8.9` с `--strip-components 1` |
| B3a | Запуск: `python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --port 8188 --listen 127.0.0.1`. `netstat` подтверждает прослушивание только `127.0.0.1:8188` (внешний доступ не открыт) |
| B4 | `GET /system_stats` → HTTP 200: ComfyUI `0.49.0`, Python `3.13.14` (embedded), PyTorch `2.14.1+cu130`, устройство `cuda:0 NVIDIA GeForce RTX 4060 Laptop GPU : cudaMallocAsync`, VRAM 8 585 216 000 B, свободно 7 451 181 056 B |

Итоговая структура:

```
E:\Projects\MiG-Studio\tools\comfyui\
├── ComfyUI\                 корень ComfyUI: models\, comfyui_version.py
├── python_embeded\          Python 3.13.14 + PyTorch 2.14.1+cu130
├── logs\                    перенаправленные stdout/stderr запущенного сервера
├── run_nvidia_gpu.bat
└── ComfyUI_windows_portable_nvidia.7z
```

Объём на диске `E`: ComfyUI без моделей — 6,23 GiB; с моделями — 23,13 GiB.
Свободно на `E` после установки — 343,11 GiB.

## 3. Проверка совместимости workflow

| Проверка | Метод | Результат |
|---|---|---|
| Наличие девяти обязательных классов узлов | `GET /object_info` | HTTP 200, найдены `UNETLoader`, `CLIPLoader`, `VAELoader`, `ModelSamplingSD3`, `KSampler`, `Wan22ImageToVideoLatent`, `VAEDecode`, `CreateVideo`, `SaveVideo` |
| Имена входов | сверка с §15.4.1 | совпали; `SaveVideo` и `CreateVideo` в 0.49.0 имеют дополнительные опциональные входы (`audio`, `bit_depth`, `color_space`, `chroma_subsampling`), в графе не передаются |
| Допустимые значения | `GET /object_info` | `weight_dtype` = `default`/`fp8_e4m3fn`/`fp8_e4m3fn_fast`/`fp8_e5m2`; `CLIPLoader.type` содержит `wan`; `sampler_name` содержит `uni_pc` и `uni_pc_bh2`; `scheduler` содержит `simple`; `SaveVideo.format` = `auto`/`mp4`/`mkv`/`webm`/`mov`; `CreateVideo.fps` — 1…120 |
| Валидация полного графа (T2V) | `POST /prompt` без моделей | сервер принял граф; ошибки только `value_not_in_list` по трём отсутствующим файлам |
| Валидация полного графа (I2V) | `POST /prompt` с реально загруженным ключевым кадром | HTTP 200, ошибок по узлам нет: подтверждены ветка `LoadImage → start_image`, `format: "mp4"`, `codec: "h264"`, `shift = 8`, `width/height` кратны 32, `length` кратна 4 |
| Формат результата | чтение `comfy_api/latest/_ui.py` установленной сборки | `SaveVideo` возвращает `ui.PreviewVideo`, его `as_dict()` отдаёт `{"images": [...], "animated": [true]}` — в `/history` видео лежит в ключе `images`, разбор истории image-адаптера менять не нужно |
| Скачивание результата | чтение `server.py` | `GET /view?filename=…&subfolder=…&type=output` отдаёт готовый MP4 по расширению |
| Отмена | чтение `server.py` | `POST /interrupt` принимает `{"prompt_id": …}`; при несовпадении `prompt_id` прерывания не происходит |

Граф, принятый сервером, зафиксирован в спецификации (§16.7) — он станет основой
версионируемого workflow в `packages/media-core` на этапе C.

## 4. Модели: загрузка и проверка целостности

Показ объёма и подтверждение владельца: 18 144 966 705 B (16,90 GiB), свободно
360,17 GiB на `E`. Загрузка — параллельно по трём файлам, `curl -C -` (возобновление),
8 попыток, повтор при любой сетевой ошибке.

| Файл | Каталог | Размер (B) | SHA-256 | Итог |
|---|---|---:|---|---|
| `wan2.2_ti2v_5B_fp16.safetensors` | `models/diffusion_models` | 9 999 658 848 | `456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e` | совпало |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `models/text_encoders` | 6 735 906 897 | `c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68` | совпало |
| `wan2.2_vae.safetensors` | `models/vae` | 1 409 400 960 | `e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156` | совпало |

Размер каждого файла сверен до байта с `content-length` ответа Hugging Face и с
метаданными LFS в API репозитория; SHA-256 сверен с LFS-метаданными. Ни один файл
не удалён, загрузка не прерывалась.

Обнаружение подтверждено на живом сервере: `UNETLoader.unet_name`,
`CLIPLoader.clip_name`, `VAELoader.vae_name` содержат ожидаемые имена файлов.

## 5. Инцидент: недокачанный файл попал в очередь (R-W14)

Файлы, которые `curl` пишет прямо в `models/`, немедленно видны ComfyUI — имя
файла появляется в списках загрузчиков до завершения загрузки. Случайная
постановка пробного графа была принята валидатором и попала в очередь.

Что произошло: задача упала на `VAELoader` за 0,09 с с сообщением
`The safetensors file is corrupt/incomplete` — ComfyUI отказался грузить обрезанный
safetensors. VRAM не была тронута, публикаций не было, очередь пуста.

Вывод, зафиксированный в спецификации как правило процесса:

1. **До прохождения проверки размера и SHA-256 ни одна задача в ComfyUI не ставится.**
2. Готовность модели в студии считается по собственной проверке файла, а не по
   спискам ComfyUI.
3. Ошибка ComfyUI о повреждённом файле — понятная и безопасная: ложного «успеха»
   не возникает, файл удалялся бы при несовпадении хеша.

## 6. Факты API ComfyUI 0.49.0, сверенные с установленным сервером

| Факт | Следствие для адаптера (этап C) |
|---|---|
| `POST /upload/image` — multipart: `image` (файл), опционально `type` (`input`/`output`/`temp`), `subfolder`, `overwrite`. Ответ: `{"name", "subfolder", "type", "asset"}` | имя файла для `LoadImage` берётся **из ответа**, а не из исходного: при совпадении имён ComfyUI дописывает `" (1)"` |
| `SaveVideo` → `ui.PreviewVideo` → `{"images": [...], "animated": [true]}` | видео в `/history` лежит в ключе `images`; меняется только проверка содержимого |
| `GET /view` отдаёт файл с типом по расширению (`video/mp4` для `.mp4`), если не заданы `preview` и `channel` | готовый MP4 скачивается тем же маршрутом, что и PNG |
| `POST /interrupt` требует точный `prompt_id` текущей попытки | при отмене передаётся `prompt_id` конкретной попытки, иначе отмена не сработает |
| `comfyui_workflow_templates_core` версии `0.3.425` (шаблон требует `0.3.45`) | требование к версии core выполнено |

## 7. Проверка штатным кодом студии

Собранные пакеты `@mig-studio/shared` и `@mig-studio/media-core` (baseline Node
24.23.0) использованы для проверки готовности тем же кодом, который применяет
студия:

```text
endpoint:       http://127.0.0.1:8188
resolvedRoot:   E:\Projects\MiG-Studio\tools\comfyui\ComfyUI
probe:          { available: true, reason: null, httpStatus: 200 }
comfyuiVersion: 0.49.0
checkpoints:    []  (listComfyUiCheckpoints сканирует только models/checkpoints)
```

Пустой список чекпойнтов подтверждает R-W08: Wan-файлы лежат в
`diffusion_models`/`text_encoders`/`vae` и в `models/checkpoints` не появятся —
нужен отдельный реестр видеомоделей, а не переиспользование списка чекпойнтов.

## 8. Что осталось непроверенным

| Пункт | Почему не выполнено | Когда |
|---|---|---|
| B8 — дымовой прогон: загрузка модели и сэмплирование | на момент проверки GPU занят сторонним процессом (World of Warcraft) на 99% и 2 585 MiB VRAM, свободно 5 372 MiB из 8 188 MiB; свободная физическая память — 1,24 GiB, пик файла подкачки уже 16,73 GiB при 23,42 GiB выделенных (режим автоматический, диск `D` — 35,64 GiB свободно). Прогон 10 ГБ fp16-модели конкурировал бы с игрой и упирался в подкачку | по решению владельца |
| Реальная совместимость Wan на целевой RTX 4060 8 ГБ | заявление документации ComfyUI («5B version should fit well on 8GB vram with the ComfyUI native offloading») не заменяет измерения | этап E (E2) |
| Регистрация набора в реестре студии | таблица `video_models` создаётся миграцией `0007` на этапе C | этап C (C3) |

## 9. Состояние рабочего дерева

Изменены только документы: спецификация `044` и этот отчёт. Код приложения,
миграции, интерфейс и данные не изменялись. Изменения БД — одна запись
`app_settings.tool_paths.comfyui_root` в `storage/database/mig-studio.db`
(рабочая база, вне Git). Коммитов не создавалось.

## 10. Решение, которое требуется от владельца

1. Разрешить ли дымовой прогон Wan (B8) сейчас — для него нужно освободить GPU
   (закрыть WoW/Steam) и иметь свободную физическую память; прогон минимальный:
   `512×320`, 9 кадров, 4 шага, служебная цель — доказать загрузку модели и работу
   сэмплера, не качество картинки.
2. Подтвердить переход к этапу C (backend integration) по плану §16.2.
