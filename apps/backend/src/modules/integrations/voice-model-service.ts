/**
 * Сервис voice-моделей (Stage 9, ADR-036).
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

import type {
  VoiceModelCreateRequest,
  VoiceModelListQuery,
  VoiceModelListResponse,
  VoiceModelResponse,
  VoiceModelUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import { requireActiveProject, readProjectStatus } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { VoiceModelRecord, VoiceModelRepository } from './voice-model-repository.js';

export interface VoiceModelServiceOptions {
  readonly client: DatabaseClient;
  readonly voices: VoiceModelRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  readonly storageRoot: string;
  readonly generateId?: () => string;
}

export interface VoiceModelService {
  list(query: VoiceModelListQuery): VoiceModelListResponse;
  create(input: VoiceModelCreateRequest): VoiceModelResponse;
  update(voiceId: string, input: VoiceModelUpdateRequest): VoiceModelResponse;
}

export function createVoiceModelService(options: VoiceModelServiceOptions): VoiceModelService {
  const generateId = options.generateId ?? randomUUID;

  function toResponse(record: VoiceModelRecord): VoiceModelResponse {
    const availability = isModelFileAvailable(options.storageRoot, record.voicesRootLabel, record.modelFileName)
      ? 'available'
      : 'missing';
    return {
      id: record.id,
      projectId: record.projectId ?? null,
      name: record.name,
      provider: record.provider,
      language: record.language,
      version: record.version,
      modelFileName: record.modelFileName,
      voicesRootLabel: record.voicesRootLabel,
      modelCardAssetId: record.modelCardAssetId,
      datasetLicense: record.datasetLicense,
      baseModel: record.baseModel,
      trainingChain: safeJsonObject(record.trainingChainJson),
      commercialUseStatus: record.commercialUseStatus,
      status: record.status,
      availability,
      createdAt: toIsoTimestamp(record.createdAt),
      updatedAt: toIsoTimestamp(record.updatedAt),
    };
  }

  function assertProjectIfNeeded(projectId: string | null | undefined): string | null {
    if (projectId === undefined || projectId === null) return null;
    return withTransaction(options.client, (tx) => {
      requireActiveProject(options.projects, tx, projectId);
      return projectId;
    });
  }

  return {
    list(query: VoiceModelListQuery): VoiceModelListResponse {
      const projectId = query.projectId;
      if (projectId !== undefined) {
        withTransaction(options.client, (tx) => {
          // project must exist; archived is readable
          readProjectStatus(options.projects, tx, projectId);
        });
      }
      const items = withTransaction(options.client, (tx) =>
        options.voices.list(tx, {
          ...(projectId === undefined ? {} : { projectId }),
          ...(query.includeGlobal === undefined ? {} : { includeGlobal: query.includeGlobal }),
          ...(query.status === undefined ? {} : { status: query.status }),
        }),
      ).map(toResponse);
      return { items };
    },

    create(input: VoiceModelCreateRequest): VoiceModelResponse {
      const now = options.clock.now();
      const projectId = assertProjectIfNeeded(input.projectId ?? null);
      const id = generateId();
      try {
        return withTransaction(options.client, (tx) => {
          options.voices.insert(tx, {
            id,
            projectId,
            name: input.name,
            provider: input.provider,
            language: input.language,
            version: input.version,
            modelFileName: input.modelFileName,
            voicesRootLabel: input.voicesRootLabel,
            modelCardAssetId: input.modelCardAssetId,
            datasetLicense: input.datasetLicense,
            baseModel: input.baseModel,
            trainingChainJson: JSON.stringify(input.trainingChain ?? {}),
            commercialUseStatus: input.commercialUseStatus,
            status: input.status,
            createdAt: now,
            updatedAt: now,
          });
          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'voice_model.created',
              entityType: 'voice_model',
              entityId: id,
              summary: 'Voice-модель зарегистрирована',
              details: { provider: input.provider, scope: projectId ? 'project' : 'global' },
            },
            tx,
          );
          const record = options.voices.findById(tx, id);
          if (!record) throw new DomainError('VOICE_MODEL_NOT_FOUND');
          return toResponse(record);
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DomainError('VOICE_MODEL_DUPLICATE');
        }
        throw error;
      }
    },

    update(voiceId: string, input: VoiceModelUpdateRequest): VoiceModelResponse {
      const now = options.clock.now();
      try {
        return withTransaction(options.client, (tx) => {
          const existing = options.voices.findById(tx, voiceId);
          if (!existing) {
            throw new DomainError('VOICE_MODEL_NOT_FOUND');
          }
          // if project-scoped model is attached to archived project, block mutation except? keep simple: block
          if (existing.projectId) {
            requireActiveProject(options.projects, tx, existing.projectId);
          }

          options.voices.update(tx, voiceId, {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.language === undefined ? {} : { language: input.language }),
            ...(input.version === undefined ? {} : { version: input.version }),
            ...(input.modelFileName === undefined ? {} : { modelFileName: input.modelFileName }),
            ...(input.voicesRootLabel === undefined ? {} : { voicesRootLabel: input.voicesRootLabel }),
            ...(input.modelCardAssetId === undefined ? {} : { modelCardAssetId: input.modelCardAssetId }),
            ...(input.datasetLicense === undefined ? {} : { datasetLicense: input.datasetLicense }),
            ...(input.baseModel === undefined ? {} : { baseModel: input.baseModel }),
            ...(input.trainingChain === undefined ? {} : { trainingChainJson: JSON.stringify(input.trainingChain) }),
            ...(input.commercialUseStatus === undefined ? {} : { commercialUseStatus: input.commercialUseStatus }),
            ...(input.status === undefined ? {} : { status: input.status }),
            updatedAt: now,
          });

          options.audit.record(
            {
              projectId: existing.projectId ?? null,
              actor: 'local_user',
              action: 'voice_model.updated',
              entityType: 'voice_model',
              entityId: voiceId,
              summary: 'Voice-модель обновлена',
              details: { fields: Object.keys(input) },
            },
            tx,
          );

          const updated = options.voices.findById(tx, voiceId);
          if (!updated) throw new DomainError('VOICE_MODEL_NOT_FOUND');
          return toResponse(updated);
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DomainError('VOICE_MODEL_DUPLICATE');
        }
        throw error;
      }
    },
  };
}

function safeJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return {};
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /UNIQUE constraint failed/i.test(error.message);
}

function isModelFileAvailable(storageRoot: string, voicesRootLabel: string, modelFileName: string): boolean {
  // Безопасное вычисление пути: только внутри storage/voices/<label>/<file>.
  if (!isSafePathSegment(voicesRootLabel) || !isSafePathSegment(modelFileName)) return false;
  const voicesRoot = resolve(join(storageRoot, 'voices'));
  const full = resolve(join(voicesRoot, voicesRootLabel, modelFileName));
  const prefix = voicesRoot.endsWith(sep) ? voicesRoot : `${voicesRoot}${sep}`;
  if (!full.startsWith(prefix)) return false;
  return existsSync(full);
}

function isSafePathSegment(value: string): boolean {
  return value.length > 0 && !value.includes('/') && !value.includes('\\') && !value.includes('..');
}
