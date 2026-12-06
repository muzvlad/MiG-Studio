# storage

Корневой каталог пользовательских данных студии. Содержимое не коммитится: в Git
попадают только этот README и `.gitkeep`.

Планируемая раскладка (архитектура §10.2, ADR-018):

```text
storage/
├── database/                    mig-studio.db и WAL/backup
├── projects/<project-id>/       episodes/scenes, source, previews, renders
├── canonical/                   <canonical-asset-id>/<version-id>/
├── assets/                      обычные импортированные материалы
├── renders/                     финальные и промежуточные рендеры
├── quarantine/<operation-id>/   payload операции удаления
└── temp/                        staging-операции и temp-каталоги попыток
```

Правила:

- пользовательские данные отделены от исполняемых файлов приложения и переживают переустановку;
- фактический storage root задаётся переменной `MIG_STORAGE_ROOT`; default хранится в конфигурации backend;
- автоочистка карантина не выполняется, пока владелец не назначит срок хранения и квоту (ADR-046);
- файлы, попавшие в карантин, физически не удаляются до явной операции purge.

На этапе 1 (workspace и toolchain base) подкаталоги не создаются: они появляются вместе
с data foundation и Asset Manager.
