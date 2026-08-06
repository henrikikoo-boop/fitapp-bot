import {
  apiErrorSchema,
  checkinRequestSchema,
  checkinResponseSchema,
  healthResponseSchema,
  profileResponseSchema,
  studentResponseSchema,
  studentsListResponseSchema,
  trackingResponseSchema,
  syncPullResponseSchema,
  syncPushRequestSchema,
  syncPushResponseSchema,
  entitlementResponseSchema,
  invitePreviewResponseSchema,
  inviteRedeemResponseSchema,
  studentAppResponseSchema,
  onboardingResponseSchema,
  anamnesisSaveResponseSchema,
  todayResponseSchema,
  workoutOperationRequestSchema,
  workoutOperationResponseSchema,
  consentRequestSchema,
  anamnesisDraftRequestSchema,
  studentNutritionResponseSchema,
  nutritionActionRequestSchema,
  measurementRequestSchema,
  studentTrackingResponseSchema,
  progressPhotoUploadResponseSchema,
  progressPhotoSchema,
  privacyResponseSchema,
  privacyConsentRequestSchema,
  dataExportResponseSchema,
  accountDeletionResponseSchema,
  type SyncPullResponse,
  type SyncPushRequest,
  type SyncPushResponse,
  type ApiErrorResponse,
  type CheckinRequest,
  type CheckinResponse,
  type HealthResponse,
  type ProfileResponse,
  type StudentResponse,
  type StudentsListResponse,
  type TrackingResponse,
  type EntitlementResponse,
  type InvitePreviewResponse,
  type InviteRedeemResponse,
  type StudentAppResponse,
  type OnboardingResponse,
  type AnamnesisSaveResponse,
  type TodayResponse,
  type WorkoutOperationRequest,
  type WorkoutOperationResponse,
  type ConsentRequest,
  type StudentNutritionResponse,
  type NutritionActionRequest,
  type MeasurementRequest,
  type StudentTrackingResponse,
  type ProgressPhotoUploadResponse,
  type ProgressPhoto,
  type PrivacyResponse,
  type PrivacyConsentRequest,
  type DataExportResponse,
  type AccountDeletionResponse,
  type CoachSummaryResponse,
  type CoachStudentsResponse,
  type CoachInboxResponse,
  type CoachConversation,
  type CoachReplyRequest,
  type CoachReviewsResponse,
  type CoachReviewStatusRequest,
  type CoachNotificationPreferences,
  type CoachNotificationPreferencesPatch,
  coachSummaryResponseSchema,
  coachStudentsResponseSchema,
  coachInboxResponseSchema,
  coachConversationSchema,
  coachReviewsResponseSchema,
  coachReplyRequestSchema,
  coachReviewStatusRequestSchema,
  coachNotificationPreferencesSchema,
  coachNotificationPreferencesPatchSchema,
  } from '@fitapp/contracts';

export interface AuthAdapter {
  getAccessToken(): Promise<string | null>;
  /** Refreshes the provider session after a server-side 401, when supported. */
  refreshAccessToken?(): Promise<string | null>;
}

export interface ApiClientOptions {
  baseUrl: string;
  auth?: AuthAdapter;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface RequestOptions {
  /** Set for safe mutations that can be retried by the caller/server. */
  idempotent?: boolean;
  operationId?: string;
}

export class ApiError extends Error {
  readonly code: string | undefined;
  readonly requestId: string | undefined;

  constructor(
    message: string,
    readonly status: number,
    readonly details?: ApiErrorResponse,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = details?.code;
    this.requestId = details?.requestId;
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function makeOperationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function retryAfterMs(response: Response): number | null {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return null;
  return Math.min(Math.max(seconds * 1000, 0), 10_000);
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly auth?: AuthAdapter;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.auth = options.auth;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxRetries = options.maxRetries ?? 2;
  }

  async request<T>(path: string, init: RequestInit = {}, options: RequestOptions = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const canRetry = options.idempotent ?? ['GET', 'HEAD', 'OPTIONS'].includes(method);
    const suppliedOperationId = new Headers(init.headers).get('x-operation-id');
    const operationId = options.operationId ?? suppliedOperationId ?? makeOperationId();
    const retries = canRetry ? this.maxRetries : 0;
    let refreshAttempted = false;

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      const token = this.auth ? await this.auth.getAccessToken() : null;
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
      if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
      headers.set('X-Operation-Id', operationId);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !headers.has('X-Idempotency-Key')) {
        headers.set('X-Idempotency-Key', operationId);
      }

      try {
        const response = await this.fetcher(`${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
          ...init,
          headers,
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (response.ok) return response.status === 204 ? undefined as T : await response.json() as T;
        if (
          response.status === 401 &&
          !refreshAttempted &&
          this.auth?.refreshAccessToken
        ) {
          refreshAttempted = true;
          await this.auth.refreshAccessToken();
          continue;
        }
        if (attempt < retries && RETRYABLE_STATUS.has(response.status)) {
          const delay = retryAfterMs(response) ?? Math.min(250 * 2 ** attempt, 2_000);
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }

        const raw = await response.json().catch(() => ({}));
        const details = apiErrorSchema.safeParse(raw).success ? apiErrorSchema.parse(raw) : undefined;
        throw new ApiError(details?.error ?? `erro ${response.status}`, response.status, details);
      } catch (error) {
        clearTimeout(timeout);
        if (attempt < retries && (error instanceof TypeError || (error as Error).name === 'AbortError')) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(250 * 2 ** attempt, 2_000)));
          continue;
        }
        throw error;
      }
    }
  }

  async requestValidated<T>(
    path: string,
    schema: { parse(value: unknown): T },
    init: RequestInit = {},
    options: RequestOptions = {},
  ): Promise<T> {
    return schema.parse(await this.request<unknown>(path, init, options));
  }

  health(): Promise<HealthResponse> {
    return this.requestValidated('/health', healthResponseSchema);
  }

  getProfile(): Promise<ProfileResponse> {
    return this.requestValidated('/me', profileResponseSchema);
  }

  getEntitlement(): Promise<EntitlementResponse> {
    return this.requestValidated('/entitlement', entitlementResponseSchema);
  }

  previewInvite(code: string): Promise<InvitePreviewResponse> {
    return this.requestValidated(
      `/invites/${encodeURIComponent(code)}`,
      invitePreviewResponseSchema,
    );
  }

  redeemInvite(code: string, options: { operationId?: string } = {}): Promise<InviteRedeemResponse> {
    return this.requestValidated(
      `/invites/${encodeURIComponent(code)}/redeem`,
      inviteRedeemResponseSchema,
      { method: 'POST', body: JSON.stringify({}) },
      { idempotent: true, operationId: options.operationId },
    );
  }

  getStudentMe(): Promise<StudentAppResponse> {
    return this.requestValidated('/student/me', studentAppResponseSchema);
  }

  getOnboarding(): Promise<OnboardingResponse> {
    return this.requestValidated('/student/onboarding', onboardingResponseSchema);
  }

  saveConsents(input: ConsentRequest): Promise<StudentAppResponse> {
    const body = consentRequestSchema.parse(input);
    return this.requestValidated('/student/onboarding/consents', studentAppResponseSchema,
      { method: 'PATCH', body: JSON.stringify(body) }, { idempotent: true });
  }

  saveAnamnesis(input: { answers: Record<string, unknown>; completed?: boolean }, options: { operationId?: string } = {}): Promise<AnamnesisSaveResponse> {
    const body = anamnesisDraftRequestSchema.parse(input);
    return this.requestValidated('/student/anamnesis', anamnesisSaveResponseSchema,
      { method: 'PUT', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  getToday(): Promise<TodayResponse> {
    return this.requestValidated('/student/today', todayResponseSchema);
  }

  workoutOperation(input: WorkoutOperationRequest, options: { operationId?: string } = {}): Promise<WorkoutOperationResponse> {
    const body = workoutOperationRequestSchema.parse(input);
    return this.requestValidated('/student/workouts/operations', workoutOperationResponseSchema,
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  getNutrition(): Promise<StudentNutritionResponse> {
    return this.requestValidated('/student/nutrition', studentNutritionResponseSchema);
  }

  nutritionAction(input: NutritionActionRequest, options: { operationId?: string } = {}): Promise<Record<string, unknown>> {
    const body = nutritionActionRequestSchema.parse(input);
    return this.requestValidated('/student/nutrition/actions', { parse: (value: unknown) => value as Record<string, unknown> },
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  getStudentTracking(options: { sinceDays?: number; limit?: number } = {}): Promise<StudentTrackingResponse> {
    const query = new URLSearchParams();
    if (options.sinceDays !== undefined) query.set('sinceDays', String(options.sinceDays));
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    return this.requestValidated(`/student/tracking${query.toString() ? `?${query}` : ''}`, studentTrackingResponseSchema);
  }

  studentCheckIn(input: CheckinRequest, options: { operationId?: string } = {}): Promise<CheckinResponse> {
    const body = checkinRequestSchema.parse(input);
    return this.requestValidated('/student/check-ins', checkinResponseSchema,
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  recordStudentMeasurement(input: MeasurementRequest, options: { operationId?: string } = {}): Promise<{ measurement: import('@fitapp/contracts').Measurement; idempotency: { operationId: string } }> {
    const body = measurementRequestSchema.parse(input);
    return this.requestValidated('/student/measurements', { parse: (value: unknown) => value as { measurement: import('@fitapp/contracts').Measurement; idempotency: { operationId: string } } },
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  studentSyncPush(input: SyncPushRequest): Promise<SyncPushResponse> {
    const body = syncPushRequestSchema.parse(input);
    return this.requestValidated('/student/sync/push', syncPushResponseSchema,
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: body.operations[0]?.operationId });
  }

  listProgressPhotos(): Promise<{ photos: ProgressPhoto[] }> {
    return this.requestValidated('/student/progress-photos', { parse: (value: unknown) => value as { photos: ProgressPhoto[] } });
  }

  createProgressPhotoUpload(input: { mimeType: string; capturedOn?: string }, options: { operationId?: string } = {}): Promise<ProgressPhotoUploadResponse> {
    return this.requestValidated('/student/progress-photos/upload', { parse: (value: unknown) => value as ProgressPhotoUploadResponse },
      { method: 'POST', body: JSON.stringify(input) }, { idempotent: true, operationId: options.operationId });
  }

  deleteProgressPhoto(photoId: string, options: { operationId?: string } = {}): Promise<{ status: 'deleted' }> {
    return this.requestValidated(`/student/progress-photos/${encodeURIComponent(photoId)}`, { parse: (value: unknown) => value as { status: 'deleted' } },
      { method: 'DELETE' }, { idempotent: true, operationId: options.operationId });
  }

  getPrivacy(): Promise<PrivacyResponse> {
    return this.requestValidated('/student/privacy', privacyResponseSchema);
  }

  updatePrivacyConsents(input: PrivacyConsentRequest, options: { operationId?: string } = {}): Promise<PrivacyResponse> {
    const body = privacyConsentRequestSchema.parse(input);
    return this.requestValidated('/student/privacy/consents', privacyResponseSchema,
      { method: 'PATCH', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  requestDataExport(options: { operationId?: string } = {}): Promise<DataExportResponse> {
    return this.requestValidated('/student/privacy/export', dataExportResponseSchema,
      { method: 'POST', body: JSON.stringify({}) }, { idempotent: true, operationId: options.operationId });
  }

  deleteStudentAccount(options: { operationId?: string } = {}): Promise<AccountDeletionResponse> {
    return this.requestValidated('/student/account', accountDeletionResponseSchema,
      { method: 'DELETE' }, { idempotent: true, operationId: options.operationId });
  }

  listStudents(options: { cursor?: string; limit?: number } = {}): Promise<StudentsListResponse> {
    const query = new URLSearchParams();
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    return this.requestValidated(
      `/students${query.toString() ? `?${query.toString()}` : ''}`,
      studentsListResponseSchema,
    );
  }

  getStudent(studentId: string): Promise<StudentResponse> {
    return this.requestValidated(`/students/${encodeURIComponent(studentId)}`, studentResponseSchema);
  }

  generateAiPlan(
    studentId: string,
    kind: 'diet' | 'workout',
    options: { operationId?: string } = {},
  ): Promise<Record<string, unknown>> {
    return this.requestValidated(
      `/students/${encodeURIComponent(studentId)}/ai/${kind}/generate`,
      { parse: (value: unknown) => value as Record<string, unknown> },
      { method: 'POST', body: JSON.stringify({}) },
      { idempotent: true, operationId: options.operationId },
    );
  }

  getTracking(
    studentId: string,
    options: { sinceDays?: number; cursor?: string; limit?: number } = {},
  ): Promise<TrackingResponse> {
    const query = new URLSearchParams();
    if (options.sinceDays !== undefined) query.set('sinceDays', String(options.sinceDays));
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    return this.requestValidated(
      `/students/${encodeURIComponent(studentId)}/tracking${query.toString() ? `?${query.toString()}` : ''}`,
      trackingResponseSchema,
    );
  }

  checkIn(
    studentId: string,
    input: CheckinRequest,
    options: { operationId?: string } = {},
  ): Promise<CheckinResponse> {
    const body = checkinRequestSchema.parse(input);
    return this.requestValidated(
      `/students/${encodeURIComponent(studentId)}/check-ins`,
      checkinResponseSchema,
      { method: 'POST', body: JSON.stringify(body) },
      { idempotent: true, operationId: options.operationId },
    );
  }

  syncPush(input: SyncPushRequest): Promise<SyncPushResponse> {
    const body = syncPushRequestSchema.parse(input);
    return this.requestValidated('/sync/push', syncPushResponseSchema,
      { method: 'POST', body: JSON.stringify(body) },
      { idempotent: true, operationId: body.operations[0]?.operationId });
  }

  syncPull(options: { cursor?: string; limit?: number } = {}): Promise<SyncPullResponse> {
    const query = new URLSearchParams();
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    return this.requestValidated(`/sync/pull${query.toString() ? `?${query}` : ''}`, syncPullResponseSchema);
  }

  getCoachSummary(): Promise<CoachSummaryResponse> {
    return this.requestValidated('/coach/summary', coachSummaryResponseSchema);
  }

  listCoachStudents(options: { cursor?: string; limit?: number; q?: string; risk?: string } = {}): Promise<CoachStudentsResponse> {
    const query = new URLSearchParams();
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    if (options.q) query.set('q', options.q);
    if (options.risk) query.set('risk', options.risk);
    return this.requestValidated(`/coach/students${query.toString() ? `?${query}` : ''}`, coachStudentsResponseSchema);
  }

  getCoachInbox(options: { cursor?: string; limit?: number } = {}): Promise<CoachInboxResponse> {
    const query = new URLSearchParams();
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    return this.requestValidated(`/coach/inbox${query.toString() ? `?${query}` : ''}`, coachInboxResponseSchema);
  }

  getCoachConversation(conversationId: string): Promise<CoachConversation> {
    return this.requestValidated(`/coach/conversations/${encodeURIComponent(conversationId)}`, coachConversationSchema);
  }

  replyToCoachConversation(conversationId: string, input: CoachReplyRequest, options: { operationId?: string } = {}): Promise<CoachConversation> {
    const body = coachReplyRequestSchema.parse(input);
    return this.requestValidated(`/coach/conversations/${encodeURIComponent(conversationId)}/messages`, coachConversationSchema,
      { method: 'POST', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  listCoachReviews(): Promise<CoachReviewsResponse> {
    return this.requestValidated('/coach/reviews', coachReviewsResponseSchema);
  }

  updateCoachReview(planId: string, input: CoachReviewStatusRequest, options: { operationId?: string } = {}): Promise<{ status: 'approved' | 'rejected'; plan_id: string }> {
    const body = coachReviewStatusRequestSchema.parse(input);
    return this.requestValidated(`/coach/reviews/${encodeURIComponent(planId)}/status`,
      { parse: (value: unknown) => value as { status: 'approved' | 'rejected'; plan_id: string } },
      { method: 'PATCH', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  getCoachNotificationPreferences(): Promise<CoachNotificationPreferences> {
    return this.requestValidated('/coach/notification-preferences', coachNotificationPreferencesSchema);
  }

  updateCoachNotificationPreferences(input: CoachNotificationPreferencesPatch, options: { operationId?: string } = {}): Promise<CoachNotificationPreferences> {
    const body = coachNotificationPreferencesPatchSchema.parse(input);
    return this.requestValidated('/coach/notification-preferences', coachNotificationPreferencesSchema,
      { method: 'PATCH', body: JSON.stringify(body) }, { idempotent: true, operationId: options.operationId });
  }

  setCoachClassMode(durationMinutes: number, options: { operationId?: string } = {}): Promise<CoachNotificationPreferences> {
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 180) throw new Error('durationMinutes inválido');
    return this.requestValidated('/coach/notification-preferences/class-mode', coachNotificationPreferencesSchema,
      { method: 'PATCH', body: JSON.stringify({ duration_minutes: durationMinutes }) }, { idempotent: true, operationId: options.operationId });
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  return new ApiClient(options);
}
