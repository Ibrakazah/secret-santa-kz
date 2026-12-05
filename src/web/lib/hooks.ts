import { useCallback, useEffect, useRef } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { api, ApiError, errMsg, type ClientErrorCode } from './api';
import type {
  ChatPage,
  ChatSide,
  ExclusionsBody,
  GroupDetail,
  GroupSummary,
  IdeasResult,
  InvitePreview,
  Me,
  Message,
  NotificationsPage,
  Progress,
  Recipient,
  RevealResult,
  RevealStatus,
  SantaInfo,
  Wishlist,
} from '../../shared/api';
import { useToast } from '../components/Toast';
import { haptic } from './telegram';

// ---------- сессия ----------
let bootId: string | null | undefined;

/** Текущий пользователь. null — не вошёл. Если id сменился (вход в другой вкладке) — перезагрузка. */
export function useMe() {
  const q = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me | null>('/me?soft=1');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false,
    // шапка и страница монтируют useMe одновременно — не дублируем запрос; смену аккаунта ловят интервал и фокус окна
    staleTime: 3000,
  });
  useEffect(() => {
    if (q.data === undefined) return;
    const id = q.data?.id ?? null;
    if (bootId === undefined) {
      bootId = id;
      return;
    }
    if (bootId !== id) location.reload();
  }, [q.data]);
  return q;
}

// ---------- запросы ----------
export const useGroups = () =>
  useQuery({ queryKey: ['groups'], queryFn: () => api<GroupSummary[]>('/groups') });

export const useGroup = (id: string) =>
  useQuery({
    queryKey: ['group', id],
    queryFn: () => api<GroupDetail>(`/groups/${id}`),
    refetchInterval: 15_000,
  });

export const useInvite = (code: string, enabled = true) =>
  useQuery({
    queryKey: ['invite', code],
    queryFn: () => api<InvitePreview>(`/invites/${encodeURIComponent(code)}`),
    retry: false,
    enabled,
  });

export const useWishlist = (id: string) =>
  useQuery({ queryKey: ['wishlist', id], queryFn: () => api<Wishlist>(`/groups/${id}/wishlist`) });

export const useRecipient = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['recipient', id],
    queryFn: () => api<Recipient>(`/groups/${id}/recipient`),
    enabled,
    retry: false,
  });

export const useSanta = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['santa', id],
    queryFn: () => api<SantaInfo>(`/groups/${id}/santa`),
    enabled,
    retry: false,
    refetchInterval: 10_000,
  });

export const useProgress = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['progress', id],
    queryFn: () => api<Progress>(`/groups/${id}/progress`),
    enabled,
    refetchInterval: 8_000,
  });

export const useExclusions = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['exclusions', id],
    queryFn: () => api<ExclusionsBody>(`/groups/${id}/exclusions`),
    enabled,
  });

export const useReveal = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['reveal', id],
    queryFn: () => api<RevealResult>(`/groups/${id}/reveal`),
    enabled,
    retry: false,
    staleTime: 60_000,
  });

/** Интервал опроса статуса раскрытия, мс; false — опрос не нужен. */
export function statusPollMs(d: Pick<RevealStatus, 'revealed' | 'secondsLeft'> | undefined, fast: boolean): number | false {
  if (d?.revealed) return false;
  if (!fast || !d) return 7000;
  return Math.min(7000, Math.max(1500, d.secondsLeft * 1000));
}

/** Статус единого раскрытия: опрос реже, пока ждём, и чаще (fast), когда время вышло, а раскрытие ещё не применилось. */
export const useRevealStatus = (id: string, enabled: boolean, fast = false) =>
  useQuery({
    queryKey: ['revealStatus', id],
    queryFn: () => api<RevealStatus>(`/groups/${id}/reveal/status`),
    enabled,
    retry: false,
    staleTime: 0,
    // fast — часто, только когда до раскрытия считаные секунды: экран вечеринки за 6 дней до праздника слал 40 запросов в минуту
    refetchInterval: (q) => statusPollMs(q.state.data, fast),
    refetchIntervalInBackground: false,
  });

export const useNotifications = (enabled: boolean) =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<NotificationsPage>('/notifications'),
    enabled,
    refetchInterval: 30_000,
  });

// ---------- чат ----------
export type ChatState = { messages: Message[]; unread: number; unreadOther: number };

/** Треды, открытые на экране прямо сейчас: только их опрос помечает сообщения прочитанными. */
export const openThreads = new Set<string>();

function mergeMessages(a: Message[], b: Message[]) {
  const map = new Map<number, Message>();
  for (const m of a) map.set(m.seq, m);
  for (const m of b) map.set(m.seq, m);
  return [...map.values()].sort((x, y) => x.seq - y.seq);
}

export const chatKey = (id: string, side: ChatSide) => ['chat', id, side] as const;

/** Опрос раз в 3 с с курсором ?after=<последний seq>. Для неактивной вкладки — реже. */
export function useChat(id: string, side: ChatSide, active: boolean, enabled = true) {
  const qc = useQueryClient();
  const key = chatKey(id, side);
  return useQuery({
    queryKey: key,
    enabled,
    retry: false,
    // неоткрытый чат нужен только для бейджа «новое» — раз в 30 с хватает (было 12 с на каждый из двух чатов на любой вкладке)
    refetchInterval: active ? 3000 : 30_000,
    staleTime: 0,
    queryFn: async (): Promise<ChatState> => {
      const prev = qc.getQueryData<ChatState>(key);
      const last = prev?.messages.length ? prev.messages[prev.messages.length - 1].seq : 0;
      const read = openThreads.has(`${id}:${side}`) && document.visibilityState === 'visible';
      const qs = new URLSearchParams();
      if (last) qs.set('after', String(last));
      if (read) qs.set('read', '1');
      const page = await api<ChatPage>(`/groups/${id}/chat/${side}${qs.size ? `?${qs}` : ''}`);
      return { messages: mergeMessages(prev?.messages ?? [], page.messages), unread: page.unread, unreadOther: page.unreadOther };
    },
  });
}

export function usePostMessage(id: string, side: ChatSide) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (text: string) => api<Message>(`/groups/${id}/chat/${side}`, { body: { text } }),
    onSuccess: (m) => {
      qc.setQueryData<ChatState>(chatKey(id, side), (prev) => ({
        messages: mergeMessages(prev?.messages ?? [], [m]),
        unread: 0,
        unreadOther: prev?.unreadOther ?? 0,
      }));
      haptic('light');
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
}

// ---------- мутации ----------
type MutOpts<TData> = {
  invalidate?: QueryKey[];
  onSuccess?: (data: TData) => void;
  errors?: Partial<Record<ClientErrorCode, string>>;
  silent?: boolean;
  onError?: (e: unknown) => void;
};

/** Мутация с тостом об ошибке и инвалидацией ключей. */
export function useAct<TVars = void, TData = unknown>(
  fn: (vars: TVars) => Promise<TData>,
  opts: MutOpts<TData> = {},
) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      if (!opts.silent) haptic('success');
      opts.onSuccess?.(data);
    },
    onError: (e) => {
      if (!opts.silent) {
        toast(errMsg(e, opts.errors), 'error');
        haptic('error');
      }
      opts.onError?.(e);
    },
  });
  // Пока запрос в полёте, повторный вызов игнорируем: Enter в форме и быстрый двойной тап
  // обходят disabled у кнопки, а на сервер уходило бы два одинаковых запроса.
  const busy = useRef(false);
  busy.current = m.isPending;
  const { mutate } = m;
  const guarded = useCallback<typeof mutate>(
    (...args) => {
      if (busy.current) return;
      busy.current = true;
      mutate(...args);
    },
    [mutate],
  );
  return { ...m, mutate: guarded };
}

export type { IdeasResult };
