export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const MAX_ID_LENGTH = 128;
export const MAX_USERNAME_LENGTH = 50;
export const MAX_BIO_LENGTH = 240;
export const MAX_ROOM_NAME_LENGTH = 100;
export const MAX_VIDEO_TITLE_LENGTH = 120;
export const MAX_URL_LENGTH = 500;
export const MAX_MESSAGE_LENGTH = 1000;
export const MIN_PARTICIPANTS = 2;
export const MAX_PARTICIPANTS = 50;

export function isValidId(value: string): boolean {
  return value.length >= 1 && value.length <= MAX_ID_LENGTH && ID_PATTERN.test(value);
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeText(raw: string, maxLen: number): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function generateRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let partA = '';
  let partB = '';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 4; i++) partA += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) partB += chars[bytes[i] % chars.length];
  return `WT-${partA}-${partB}`;
}

export function generateInviteCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 10; i++) out += chars[bytes[i] % chars.length];
  return out;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseRoomInput(input: string): { roomId: string; inviteCode?: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const match = url.pathname.match(/\/room\/([a-zA-Z0-9_-]+)/);
      if (match) {
        return {
          roomId: match[1],
          inviteCode: url.searchParams.get('invite') || undefined,
        };
      }
    }
  } catch {
    // Fallback to raw ID check
  }

  if (isValidId(trimmed)) {
    return { roomId: trimmed };
  }
  return null;
}

export function friendshipPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function initialsOf(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
