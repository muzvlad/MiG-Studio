/**
 * REST-маршруты voice-моделей.
 */
import {
  voiceModelCreateRequestSchema,
  voiceModelListQuerySchema,
  voiceModelUpdateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { VoiceModelService } from './voice-model-service.js';

export interface VoiceRoutesOptions {
  readonly voices: VoiceModelService;
}

export function registerVoiceRoutes(app: BackendApp, options: VoiceRoutesOptions): void {
  app.get('/api/v1/voices', async (request) => {
    const query = parseDomainBody(voiceModelListQuerySchema, request.query ?? {});
    return options.voices.list(query);
  });

  app.post('/api/v1/voices', async (request, reply) => {
    const input = parseDomainBody(voiceModelCreateRequestSchema, request.body);
    const created = options.voices.create(input);
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/voices/:voiceId', async (request) => {
    const voiceId = parseIdParam(request.params, 'voiceId');
    const input = parseDomainBody(voiceModelUpdateRequestSchema, request.body);
    return options.voices.update(voiceId, input);
  });
}
