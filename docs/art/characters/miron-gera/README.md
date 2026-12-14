# Производные материалы «Мирон и Гера»

Каталог содержит производные от утверждённого исходника материалы. Единственный
визуальный источник истины — `docs/references/miron-gera-reference.jpg`:

- SHA-256: `b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54`;
- размер: `290406` байт;
- исходный файл не изменялся и не становится частью автоматического импорта.

Части в `parts/`, листы поз в `pose-sheets/`, фон в `scene/`, контрольные кадры
в `keyframes/` и файлы в `deliverables/` — производные материалы, а не новый
канон. В MiG Studio они импортированы как обычные ассеты с `canonical: false`,
`sourceReferenceAssetId`, `sourceReferenceSha256` и `derivedFromPath`.

## Состав

- `manifest.json` — размеры, pivots, шкалы, кости, части, landmarks и связь с исходником;
- `parts/` — отдельные прозрачные части тела и четыре накладки мимики каждого персонажа;
- `pose-sheets/` — пяти-позовые превью Мирона и Геры;
- `scene/playroom-background.png` — локально созданный фон 1920×1080;
- `keyframes/` — восемь финальных контрольных кадров и их contact sheet;
- `deliverables/miron-gera-fragment.mp4` — итоговый фрагмент на 18 секунд;
- `deliverables/miron-gera-animation-sample.mp4` — шестисекундный образец жеста и двух реплик;
- `deliverables/miron-gera-contact-sheet.jpg` — обзорный лист итогового фрагмента;
- `deliverables/voices/` — отдельные WAV реплик Мирона и Геры, их треки в тайминге сцены и манифест `voices.json`;
- `preview.html` — страница просмотра: видеоплееры, contact sheet и аудиоплееры голосов;
- `production-state.json` — IDs утверждённых профилей, голосов, клипов, реплик и итоговой задачи.

## Воспроизведение

```powershell
& "tools\character-prep-venv\Scripts\python.exe" "scripts\prepare-miron-gera-characters.py" --repo-root "." --session u2net
& "tools\character-prep-venv\Scripts\python.exe" "scripts\verify-miron-gera-art.py"
npm run build --workspace @mig-studio/media-worker
node "scripts\produce-miron-gera-fragment.mjs"
node "scripts\export-miron-gera-voices.mjs"
```

Подробные версии, лицензии, команды контроля и результаты проверки приведены в
`docs/reports/MIRON_GERA_FRAGMENT_REPORT.md`.
