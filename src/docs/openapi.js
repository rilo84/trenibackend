import { config } from '../config/index.js';

/**
 * Hand-written OpenAPI 3.0 description of the Treni backend.
 *
 * Kept in sync with the routes by hand (the surface is small). Served as
 * interactive docs at `GET /docs` and as raw JSON at `GET /docs.json`.
 */
export const openapiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Treni Backend API',
    version: '0.1.0',
    description:
      'Backend-for-frontend that syncs training data from FitnessSyncer ' +
      '(Garmin data) and serves it to the Treni React app.\n\n' +
      '**Auth:** the app is single-user for now, so no credentials are needed ' +
      'to call these endpoints. Connect a FitnessSyncer account once before ' +
      'using `/api/activities/sync`:\n\n' +
      '1. Open `/auth/fitnesssyncer` in a browser and authorize.\n' +
      '2. **Personal app** (redirect hard-coded to personal.fitnesssyncer.com): ' +
      'copy the `code` query parameter from the URL you land on and send it to ' +
      '`POST /auth/fitnesssyncer/code`.\n' +
      '3. **Standard app**: the redirect hits `/auth/fitnesssyncer/callback` ' +
      'automatically.',
  },
  servers: [
    { url: `http://localhost:${config.port}`, description: 'Local dev' },
  ],
  tags: [
    { name: 'Health', description: 'Liveness and configuration status' },
    { name: 'Auth', description: 'FitnessSyncer OAuth 2.0 connection flow' },
    { name: 'Activities', description: 'Training activities' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness check',
        responses: {
          200: {
            description: 'Service is up',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthStatus' },
              },
            },
          },
        },
      },
    },

    '/auth/fitnesssyncer': {
      get: {
        tags: ['Auth'],
        summary: 'Start the FitnessSyncer OAuth flow',
        description:
          'Redirects (302) to the FitnessSyncer consent screen. Open this in a ' +
          'browser rather than from "Try it out" — it needs to follow the ' +
          'redirect and come back to the callback.',
        responses: {
          302: { description: 'Redirect to FitnessSyncer' },
          400: {
            description: 'OAuth is not configured',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/auth/fitnesssyncer/callback': {
      get: {
        tags: ['Auth'],
        summary: 'OAuth redirect target',
        description:
          'FitnessSyncer redirects here with `code` and `state`. The backend ' +
          'exchanges the code for tokens, stores them, and redirects back to ' +
          'the frontend. Not meant to be called manually.',
        parameters: [
          {
            name: 'code',
            in: 'query',
            required: true,
            schema: { type: 'string' },
          },
          {
            name: 'state',
            in: 'query',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          302: { description: 'Redirect back to the frontend' },
          400: {
            description: 'Missing/invalid code or state',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/auth/fitnesssyncer/code': {
      post: {
        tags: ['Auth'],
        summary: 'Submit an authorization code out-of-band (personal apps)',
        description:
          'For FitnessSyncer personal applications, whose redirect URL is ' +
          'hard-coded and never reaches this server. Paste the `code` you got ' +
          'in the browser after authorizing.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['code'],
                properties: { code: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Account connected; tokens stored',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'object',
                      properties: { connected: { type: 'boolean' } },
                    },
                  },
                },
              },
            },
          },
          400: {
            description: 'Missing code',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
          502: {
            description: 'Token exchange with FitnessSyncer failed',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/api/activities': {
      get: {
        tags: ['Activities'],
        summary: 'List activities',
        description:
          'Reads from local storage. Populated by the background sync job or ' +
          'an explicit `POST /api/activities/sync`.',
        parameters: [
          {
            name: 'type',
            in: 'query',
            description: 'Normalised sport, e.g. `run`, `ride`, `swim`.',
            schema: { type: 'string' },
          },
          {
            name: 'from',
            in: 'query',
            description: 'Only activities started at or after this ISO 8601 time.',
            schema: { type: 'string', format: 'date-time' },
          },
          {
            name: 'to',
            in: 'query',
            description: 'Only activities started at or before this ISO 8601 time.',
            schema: { type: 'string', format: 'date-time' },
          },
          {
            name: 'limit',
            in: 'query',
            schema: {
              type: 'integer',
              minimum: 1,
              maximum: 200,
              default: 50,
            },
          },
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0, default: 0 },
          },
        ],
        responses: {
          200: {
            description: 'A page of activities, newest first',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data', 'count'],
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Activity' },
                    },
                    count: { type: 'integer' },
                  },
                },
              },
            },
          },
          400: {
            description: 'Invalid query parameters',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/api/activities/summary': {
      get: {
        tags: ['Activities'],
        summary: 'Trimmed activity list for the frontend',
        description:
          'Every activity with `startedAt >= from` (all of them if `from` is ' +
          'omitted), newest first, reduced to `id`, `startedAt`, `type`, ' +
          '`name` and `durationMin` (duration rounded to whole minutes). No ' +
          'pagination.',
        parameters: [
          {
            name: 'from',
            in: 'query',
            description:
              'ISO 8601 timestamp or bare date (YYYY-MM-DD). Lower bound on ' +
              '`startedAt`, inclusive.',
            schema: { type: 'string', example: '2026-08-01T00:00:00Z' },
          },
          {
            name: 'type',
            in: 'query',
            description: 'Optional sport filter, e.g. `run`.',
            schema: { type: 'string' },
          },
        ],
        responses: {
          200: {
            description: 'Activity summaries, newest first',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data', 'count'],
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/ActivitySummary' },
                    },
                    count: { type: 'integer' },
                  },
                },
              },
            },
          },
          400: {
            description: 'Invalid query parameters',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/api/activities/stream': {
      get: {
        tags: ['Activities'],
        summary: 'Live stream of new activities (Server-Sent Events)',
        description:
          'Long-lived `text/event-stream`. Emits one `activity` event per newly ' +
          'synced activity, with the same payload as ' +
          '`/api/activities/summary` items. Consume with the browser ' +
          '`EventSource` API — it reconnects automatically and replays missed ' +
          'events via `Last-Event-ID`. Keep-alive comments (`: ping`) are sent ' +
          'every 25s.\n\n' +
          'Example event on the wire:\n\n' +
          '```\nid: 7\nevent: activity\n' +
          'data: {"id":"fs_123","startedAt":"2026-08-31T10:22:47.000Z",' +
          '"type":"run","name":"Running","durationMin":34}\n\n```',
        responses: {
          200: {
            description: 'The event stream (stays open)',
            content: {
              'text/event-stream': {
                schema: { type: 'string' },
              },
            },
          },
        },
      },
    },

    '/api/activities/{id}': {
      get: {
        tags: ['Activities'],
        summary: 'Get one activity',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
            example: 'fs_123',
          },
        ],
        responses: {
          200: {
            description: 'The activity',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data'],
                  properties: {
                    data: { $ref: '#/components/schemas/Activity' },
                  },
                },
              },
            },
          },
          404: {
            description: 'No such activity',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    '/api/activities/sync': {
      post: {
        tags: ['Activities'],
        summary: 'Trigger an incremental import from FitnessSyncer',
        description:
          'Pulls activities newer than the most recent one already stored, for ' +
          'every connected source. Requires a connected FitnessSyncer account.',
        responses: {
          202: {
            description: 'Sync ran',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data'],
                  properties: {
                    data: { $ref: '#/components/schemas/SyncResult' },
                  },
                },
              },
            },
          },
          409: {
            description: 'No FitnessSyncer account is connected',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
          502: {
            description: 'The FitnessSyncer API call failed',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },

    // Dev-only helper — omitted from the spec entirely in production, where the
    // route itself returns 404.
    ...(config.isProduction
      ? {}
      : {
          '/api/activities/test-event': {
            post: {
              tags: ['Activities'],
              summary: 'Emit a synthetic activity on the SSE stream (dev only)',
              description:
                'Development aid: builds a fake activity, stores it, and ' +
                'publishes it on the event bus exactly as a genuine new sync ' +
                'would — so it shows up on `/api/activities/stream` (and the ' +
                "frontend toast) without waiting for real Garmin data. Returns " +
                '`404` in production.\n\n' +
                'Every field is optional; the defaults are a 33-minute `run` ' +
                'starting now, named "Testaktivitet".',
              requestBody: {
                required: false,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        name: { type: 'string', example: 'Morgonpass' },
                        type: { type: 'string', example: 'strength' },
                        durationMin: {
                          type: 'number',
                          minimum: 0,
                          example: 45,
                        },
                        durationSec: {
                          type: 'number',
                          minimum: 0,
                          description:
                            'Takes precedence over `durationMin` if both are set.',
                        },
                        startedAt: {
                          type: 'string',
                          format: 'date-time',
                          example: '2026-08-31T06:15:00.000Z',
                        },
                      },
                    },
                  },
                },
              },
              responses: {
                202: {
                  description: 'Activity emitted; the summary that was pushed',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['data'],
                        properties: {
                          data: {
                            $ref: '#/components/schemas/ActivitySummary',
                          },
                        },
                      },
                    },
                  },
                },
                400: {
                  description: 'Invalid body',
                  content: {
                    'application/json': {
                      schema: { $ref: '#/components/schemas/Error' },
                    },
                  },
                },
              },
            },
          },
        }),
  },

  components: {
    schemas: {
      Activity: {
        type: 'object',
        required: ['id', 'source', 'type', 'startedAt', 'durationSec'],
        properties: {
          id: { type: 'string', example: 'fs_123' },
          source: { type: 'string', example: 'garmin' },
          type: { type: 'string', example: 'run' },
          startedAt: {
            type: 'string',
            format: 'date-time',
            example: '2026-08-30T06:15:00.000Z',
          },
          durationSec: { type: 'integer', example: 1830 },
          distanceM: { type: 'number', nullable: true, example: 5200 },
          elevationGainM: { type: 'number', nullable: true, example: 40 },
          avgHeartRate: { type: 'number', nullable: true, example: 152 },
          calories: { type: 'number', nullable: true, example: 410 },
          name: { type: 'string', nullable: true, example: 'Morning run' },
        },
      },
      ActivitySummary: {
        type: 'object',
        required: ['id', 'startedAt', 'type', 'name', 'durationMin'],
        properties: {
          id: { type: 'string', example: 'fs_24181758716' },
          startedAt: {
            type: 'string',
            format: 'date-time',
            example: '2026-08-31T10:22:47.000Z',
          },
          type: { type: 'string', example: 'run' },
          name: { type: 'string', nullable: true, example: 'Running' },
          durationMin: {
            type: 'integer',
            description: 'Duration rounded to the nearest minute',
            example: 34,
          },
        },
      },
      SyncResult: {
        type: 'object',
        required: ['imported', 'sources', 'created'],
        properties: {
          imported: {
            type: 'integer',
            description: 'Number of activities written (new + updated)',
            example: 12,
          },
          sources: {
            type: 'integer',
            description: 'Connected sources scanned',
            example: 1,
          },
          created: {
            type: 'array',
            description:
              'Activities that were new this run (also pushed on ' +
              '/api/activities/stream), in summary shape.',
            items: { $ref: '#/components/schemas/ActivitySummary' },
          },
        },
      },
      HealthStatus: {
        type: 'object',
        properties: {
          status: { type: 'string', example: 'ok' },
          env: { type: 'string', example: 'development' },
          uptimeSec: { type: 'integer', example: 42 },
          fitnessSyncerConfigured: { type: 'boolean', example: true },
          time: { type: 'string', format: 'date-time' },
        },
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'not_found' },
              message: { type: 'string' },
              details: {},
            },
          },
        },
      },
    },
  },
};
