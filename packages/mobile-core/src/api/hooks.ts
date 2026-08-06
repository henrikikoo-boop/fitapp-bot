import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient } from '@fitapp/sdk';

export function useProfileQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['profile'], queryFn: () => api.getProfile(), enabled, staleTime: 60_000 });
}

export function useEntitlementQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['entitlement'], queryFn: () => api.getEntitlement(), enabled, staleTime: 60_000 });
}

export function useInvitePreviewQuery(api: ApiClient, code: string | null) {
  return useQuery({
    queryKey: ['invite-preview', code],
    queryFn: () => api.previewInvite(code!),
    enabled: Boolean(code),
    retry: false,
  });
}

export function useStudentMeQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-me'], queryFn: () => api.getStudentMe(), enabled, staleTime: 30_000 });
}

export function useOnboardingQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-onboarding'], queryFn: () => api.getOnboarding(), enabled, staleTime: 10_000 });
}

export function useTodayQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-today'], queryFn: () => api.getToday(), enabled, staleTime: 15_000, refetchOnReconnect: true });
}

export function useNutritionQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-nutrition'], queryFn: () => api.getNutrition(), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function useStudentTrackingQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-tracking'], queryFn: () => api.getStudentTracking({ sinceDays: 365 }), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function usePrivacyQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-privacy'], queryFn: () => api.getPrivacy(), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function useProgressPhotosQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['student-progress-photos'], queryFn: () => api.listProgressPhotos(), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function useCoachSummaryQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['coach-summary'], queryFn: () => api.getCoachSummary(), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function useCoachStudentsQuery(api: ApiClient, options: { q?: string; risk?: string } = {}, enabled = true) {
  return useQuery({ queryKey: ['coach-students', options], queryFn: () => api.listCoachStudents({ ...options, limit: 50 }), enabled, staleTime: 30_000, refetchOnReconnect: true });
}

export function useCoachInboxQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['coach-inbox'], queryFn: () => api.getCoachInbox({ limit: 30 }), enabled, staleTime: 15_000, refetchOnReconnect: true });
}

export function useCoachConversationQuery(api: ApiClient, conversationId: string | null, enabled = true) {
  return useQuery({ queryKey: ['coach-conversation', conversationId], queryFn: () => api.getCoachConversation(conversationId!), enabled: Boolean(conversationId) && enabled, staleTime: 5_000, refetchOnReconnect: true });
}

export function useCoachReplyMutation(api: ApiClient, conversationId: string, onSuccess?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: string }) => api.replyToCoachConversation(conversationId, input),
    onSuccess: (data) => {
      queryClient.setQueryData(['coach-conversation', conversationId], data);
      void queryClient.invalidateQueries({ queryKey: ['coach-inbox'] });
      void queryClient.invalidateQueries({ queryKey: ['coach-summary'] });
      onSuccess?.();
    },
  });
}

export function useCoachNotificationPreferencesQuery(api: ApiClient, enabled = true) {
  return useQuery({ queryKey: ['coach-notification-preferences'], queryFn: () => api.getCoachNotificationPreferences(), enabled, staleTime: 60_000 });
}

export function useCoachNotificationPreferencesMutation(api: ApiClient) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<ApiClient['updateCoachNotificationPreferences']>[0]) => api.updateCoachNotificationPreferences(input),
    onSuccess: (data) => { queryClient.setQueryData(['coach-notification-preferences'], data); },
  });
}
