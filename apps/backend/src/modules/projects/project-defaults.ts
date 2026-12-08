/**
 * Значения по умолчанию домена проекта.
 *
 * Это application constant `DEFAULT_OUTPUT_PROFILES` из `docs/ARCHITECTURE.md`
 * §7.6 и дефолты секций Bible и Production Settings из
 * `docs/DATABASE_SCHEMA.md` §4.2, §4.17. Seed-команда использует те же значения;
 * расхождение между ними закрывается тестом `backend-project-defaults.test.mjs`.
 */
import type { ReframePolicy, SubtitleSettings } from '@mig-studio/contracts';
import type {
  MasterAspectRatio,
  OutputProfileAspectRatio,
  OutputProfileCodec,
  OutputProfileContainer,
  OutputProfileRole,
} from '@mig-studio/shared';

/** Default секции `visualStyle` Bible. */
export const DEFAULT_BIBLE_VISUAL_STYLE: Readonly<Record<string, unknown>> = {
  coreStyle: '',
  lightingRules: '',
  colorPalette: [],
  sceneConstructionRules: '',
  characterRenderingRules: '',
  forbiddenVisualSolutions: [],
};

/** Default секции `scriptRules` Bible. */
export const DEFAULT_BIBLE_SCRIPT_RULES: Readonly<Record<string, unknown>> = {
  targetAudience: '',
  dialogueStyle: '',
  allowedHumor: '',
  lexiconConstraints: '',
  characterInteractionRules: '',
  episodeStructure: '',
};

/** Default секции `metadata` Bible. */
export const DEFAULT_BIBLE_METADATA: Readonly<Record<string, unknown>> = {};

/** Default технических настроек производства. */
export const DEFAULT_PRODUCTION_SETTINGS = {
  fps: 24,
  masterWidth: 1920,
  masterHeight: 1080,
  masterAspectRatio: '16:9',
  renderSettings: {
    quality: 'high',
    codec_preference: 'h264',
    threads: 0,
    timeout_seconds: 3600,
  },
  exportSettings: {
    default_container: 'mp4',
    default_subtitle_mode: 'none',
    output_directory_label: 'renders',
  },
  productionSettings: {
    safe_area: {
      top: 0.1,
      bottom: 0.1,
      left: 0.1,
      right: 0.1,
    },
  },
} as const satisfies {
  readonly fps: number;
  readonly masterWidth: number;
  readonly masterHeight: number;
  readonly masterAspectRatio: MasterAspectRatio;
  readonly renderSettings: Readonly<Record<string, unknown>>;
  readonly exportSettings: Readonly<Record<string, unknown>>;
  readonly productionSettings: Readonly<Record<string, unknown>>;
};

/**
 * Профили выдачи по умолчанию.
 *
 * Роль жёстко связана с соотношением сторон (ADR-044): `master` — только `16:9`,
 * `adapted` — только `9:16`. Растр master-профиля совпадает с рабочим холстом
 * `production_settings`.
 *
 * Тип сужает `aspectRatio` до allowlist'а схемы БД: значения по умолчанию
 * записываются в таблицу без проверки сервисом.
 */
export const DEFAULT_OUTPUT_PROFILES: readonly {
  readonly role: OutputProfileRole;
  readonly name: string;
  readonly aspectRatio: OutputProfileAspectRatio;
  readonly width: number;
  readonly height: number;
  readonly exportContainer: OutputProfileContainer;
  readonly codec: OutputProfileCodec;
  readonly bitrate: string;
  readonly subtitleSettings: SubtitleSettings;
  readonly reframePolicy: ReframePolicy;
}[] = [
  {
    role: 'master',
    name: 'Master 16:9',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '12M',
    subtitleSettings: {
      mode: 'none',
      fontFamily: 'Arial',
      fontSizePx: 48,
      marginPx: 24,
      language: 'ru-RU',
    },
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
  },
  {
    role: 'adapted',
    name: 'Adapted 9:16',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '8M',
    subtitleSettings: {
      mode: 'none',
      fontFamily: 'Arial',
      fontSizePx: 48,
      marginPx: 24,
      language: 'ru-RU',
    },
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
  },
];
