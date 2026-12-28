import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase projectId from public config for ID token verification (no IAM needed)
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseProjectId = raw.projectId || firebaseProjectId;
  }
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

const JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const firebaseJWKS = createRemoteJWKSet(JWKS_URL);

interface VerifiedUser {
  uid: string;
  email: string;
  name: string;
  picture: string;
  emailVerified: boolean;
}

async function verifyFirebaseToken(token: string): Promise<VerifiedUser | null> {
  if (!token || !firebaseProjectId) return null;
  try {
    const { payload } = await jwtVerify(token, firebaseJWKS, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId,
      clockTolerance: 60,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid || uid.length > 128) return null;
    return {
      uid,
      email: typeof payload.email === 'string' ? payload.email : '',
      name: typeof payload.name === 'string' ? payload.name.slice(0, 50) : '',
      picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 500) : '',
      emailVerified: payload.email_verified === true,
    };
  } catch (err) {
    console.warn('Firebase token verification failed:', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

// --- Password Hashing (scrypt + timingSafeEqual) ---
function hashRoomPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyRoomPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// --- URL Safety Check ---
function isSafeVideoUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > 500) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// --- Simple In-Memory Rate Limiter ---
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
}, 60_000).unref();

// --- Authoritative Server Room State ---
type RoomRole = 'host' | 'co-host' | 'participant';

interface ServerParticipant {
  userId: string;
  username: string;
  avatarUrl: string;
  role: RoomRole;
  socketId: string;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
  inCall: boolean;
  joinedAt: number;
}

interface ServerPlaybackState {
  videoId: string;
  videoTitle: string;
  videoUrl: string;
  isLocalFile: boolean;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  updatedAt: number;
  updatedBy: string;
  version: number;
}

interface ServerChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  createdAtMs: number;
  reactions: Record<string, string[]>;
}

interface ServerRoomState {
  roomId: string;
  roomName: string;
  hostId: string;
  inviteCode: string;
  roomStatus: 'active' | 'closed';
  isPasswordProtected: boolean;
  passwordSalt: string | null;
  passwordHash: string | null;
  settings: {
    maxParticipants: number;
    allowParticipantControls: boolean;
    allowChat: boolean;
    allowCamera: boolean;
    allowMic: boolean;
  };
  roles: Map<string, RoomRole>;
  unlockedUids: Set<string>;
  participants: Map<string, ServerParticipant>; // keyed by socketId
  playback: ServerPlaybackState;
  messages: ServerChatMessage[];
  messageIds: Set<string>;
  reactionsByMsg: Map<string, Record<string, string[]>>;
  createdAt: number;
}

const rooms = new Map<string, ServerRoomState>();

function computeEffectivePlayback(pb: ServerPlaybackState): ServerPlaybackState {
  if (!pb.isPlaying) return { ...pb };
  const elapsedSec = Math.max(0, (Date.now() - pb.updatedAt) / 1000) * pb.playbackRate;
  return {
    ...pb,
    currentTime: pb.currentTime + elapsedSec,
    updatedAt: Date.now(),
  };
}

function serializeParticipants(room: ServerRoomState) {
  return Array.from(room.participants.values()).map((p) => ({
    roomId: room.roomId,
    userId: p.userId,
    username: p.username,
    avatarUrl: p.avatarUrl,
    role: room.roles.get(p.userId) || p.role,
    socketId: p.socketId,
    online: true,
    micOn: p.micOn,
    camOn: p.camOn,
    screenSharing: p.screenSharing,
    inCall: p.inCall,
  }));
}

function canControlPlayback(room: ServerRoomState, uid: string): boolean {
  const role = room.roles.get(uid) || 'participant';
  if (role === 'host' || role === 'co-host' || uid === room.hostId) return true;
  return room.settings.allowParticipantControls;
}

function getParticipantSocketIdsForUser(room: ServerRoomState, uid: string): string[] {
  const out: string[] = [];
  for (const p of room.participants.values()) {
    if (p.userId === uid) out.push(p.socketId);
  }
  return out;
}

// --- Zod Validation Schemas ---
const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const registerRoomSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  roomName: z.string().min(1).max(100),
  inviteCode: z.string().regex(/^[a-zA-Z0-9_-]{4,32}$/),
  password: z.string().max(64).optional(),
  maxParticipants: z.number().int().min(2).max(50).default(12),
  allowParticipantControls: z.boolean().default(false),
  allowChat: z.boolean().default(true),
  allowCamera: z.boolean().default(true),
  allowMic: z.boolean().default(true),
  videoId: z.string().max(64).default('tears-of-steel'),
  videoTitle: z.string().max(120).default('Tears of Steel'),
  videoUrl: z.string().max(500).refine(isSafeVideoUrl, 'Invalid video URL'),
});

const verifyPasswordSchema = z.object({
  password: z.string().min(1).max(64),
});

const joinRoomSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  username: z.string().min(1).max(50),
  avatarUrl: z.string().max(500).refine(isSafeVideoUrl, 'Invalid avatar URL').default(''),
  password: z.string().max(64).optional(),
  inviteCode: z.string().max(32).optional(),
  roomMeta: z
    .object({
      roomName: z.string().min(1).max(100),
      hostId: z.string().regex(ID_REGEX),
      inviteCode: z.string().regex(/^[a-zA-Z0-9_-]{4,32}$/),
      isPasswordProtected: z.boolean(),
      maxParticipants: z.number().int().min(2).max(50),
      allowParticipantControls: z.boolean(),
      allowChat: z.boolean(),
      allowCamera: z.boolean(),
      allowMic: z.boolean(),
      currentVideoId: z.string().max(64),
      currentVideoTitle: z.string().max(120),
      currentVideoUrl: z.string().max(500).refine(isSafeVideoUrl, 'Invalid video URL'),
      roomStatus: z.enum(['active', 'closed']),
    })
    .optional(),
});

const playbackCommandSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  type: z.enum(['play', 'pause', 'seek', 'rate', 'video']),
  currentTime: z.number().finite().min(0).max(86400).optional(),
  playbackRate: z.number().finite().min(0.25).max(3).optional(),
  videoId: z.string().max(64).optional(),
  videoTitle: z.string().max(120).optional(),
  videoUrl: z.string().max(500).refine(isSafeVideoUrl, 'Invalid video URL').optional(),
  isLocalFile: z.boolean().optional(),
});

const chatMessageSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  id: z.string().regex(ID_REGEX),
  content: z.string().min(1).max(1000),
});

const chatReactionSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  messageId: z.string().regex(ID_REGEX),
  emoji: z.string().min(1).max(16),
});

const floatReactionSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  emoji: z.string().min(1).max(16),
});

const settingsUpdateSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  roomName: z.string().min(1).max(100).optional(),
  maxParticipants: z.number().int().min(2).max(50).optional(),
  allowParticipantControls: z.boolean().optional(),
  allowChat: z.boolean().optional(),
  allowCamera: z.boolean().optional(),
  allowMic: z.boolean().optional(),
  newPassword: z.string().max(64).optional(),
  clearPassword: z.boolean().optional(),
});

const roleUpdateSchema = z.object({
  roomId: z.string().regex(ID_REGEX),
  targetUserId: z.string().regex(ID_REGEX),
  role: z.enum(['co-host', 'participant']),
});

// --- Express App Setup ---
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Rate limiter for API routes
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`api:${ip}`, 120, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please slow down.' });
    return;
  }
  next();
});

// Bearer Auth Middleware
interface AuthenticatedRequest extends Request {
  user?: VerifiedUser;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const user = await verifyFirebaseToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }
  req.user = user;
  next();
}

const isLiveKitConfigured = (): boolean =>
  Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    livekitConfigured: isLiveKitConfigured(),
    serverTime: Date.now(),
  });
});

app.post('/api/rooms/register', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = registerRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room parameters.' });
    return;
  }
  const data = parsed.data;
  const user = req.user!;

  const existing = rooms.get(data.roomId);
  if (existing && existing.hostId !== user.uid) {
    res.status(403).json({ error: 'Only the room host can update this room.' });
    return;
  }

  let passwordSalt: string | null = existing?.passwordSalt ?? null;
  let passwordHash: string | null = existing?.passwordHash ?? null;
  if (typeof data.password === 'string' && data.password.trim().length > 0) {
    const hashed = hashRoomPassword(data.password.trim());
    passwordSalt = hashed.salt;
    passwordHash = hashed.hash;
  }

  const state: ServerRoomState = existing || {
    roomId: data.roomId,
    roomName: data.roomName,
    hostId: user.uid,
    inviteCode: data.inviteCode,
    roomStatus: 'active',
    isPasswordProtected: Boolean(passwordHash),
    passwordSalt,
    passwordHash,
    settings: {
      maxParticipants: data.maxParticipants,
      allowParticipantControls: data.allowParticipantControls,
      allowChat: data.allowChat,
      allowCamera: data.allowCamera,
      allowMic: data.allowMic,
    },
    roles: new Map([[user.uid, 'host']]),
    unlockedUids: new Set([user.uid]),
    participants: new Map(),
    playback: {
      videoId: data.videoId,
      videoTitle: data.videoTitle,
      videoUrl: data.videoUrl,
      isLocalFile: false,
      isPlaying: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: Date.now(),
      updatedBy: user.uid,
      version: 1,
    },
    messages: [],
    messageIds: new Set(),
    reactionsByMsg: new Map(),
    createdAt: Date.now(),
  };

  if (existing) {
    state.roomName = data.roomName;
    state.passwordSalt = passwordSalt;
    state.passwordHash = passwordHash;
    state.isPasswordProtected = Boolean(passwordHash);
    state.settings = {
      maxParticipants: data.maxParticipants,
      allowParticipantControls: data.allowParticipantControls,
      allowChat: data.allowChat,
      allowCamera: data.allowCamera,
      allowMic: data.allowMic,
    };
  }

  rooms.set(data.roomId, state);
  res.json({
    ok: true,
    roomId: data.roomId,
    isPasswordProtected: state.isPasswordProtected,
  });
});

app.get('/api/rooms/:roomId/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomId = String(req.params.roomId || '');
  if (!ID_REGEX.test(roomId)) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const room = rooms.get(roomId);
  if (!room) {
    res.json({ existsInMemory: false });
    return;
  }
  const uid = req.user!.uid;
  res.json({
    existsInMemory: true,
    roomStatus: room.roomStatus,
    participantCount: room.participants.size,
    maxParticipants: room.settings.maxParticipants,
    isPasswordProtected: room.isPasswordProtected,
    unlocked: !room.isPasswordProtected || room.hostId === uid || room.unlockedUids.has(uid),
  });
});

app.post('/api/rooms/:roomId/verify-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomId = String(req.params.roomId || '');
  if (!ID_REGEX.test(roomId)) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const uid = req.user!.uid;
  if (!checkRateLimit(`pw:${uid}:${roomId}`, 8, 60_000)) {
    res.status(429).json({ error: 'Too many password attempts. Please wait a minute.' });
    return;
  }
  const parsed = verifyPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter the room password.' });
    return;
  }
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Active room session not found.' });
    return;
  }
  if (!room.isPasswordProtected || !room.passwordSalt || !room.passwordHash) {
    room.unlockedUids.add(uid);
    res.json({ ok: true });
    return;
  }
  if (!verifyRoomPassword(parsed.data.password, room.passwordSalt, room.passwordHash)) {
    res.status(403).json({ error: 'Incorrect room password.' });
    return;
  }
  room.unlockedUids.add(uid);
  res.json({ ok: true });
});

// Optional LiveKit Token Minting (HS256 JWT conforming to LiveKit AccessToken spec)
app.post('/api/livekit/token', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : '';
  const displayName = typeof req.body?.username === 'string' ? req.body.username.slice(0, 50) : req.user!.name || 'Guest';
  if (!ID_REGEX.test(roomId)) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  if (!isLiveKitConfigured()) {
    res.json({ configured: false, mode: 'webrtc-mesh' });
    return;
  }
  const room = rooms.get(roomId);
  if (room && room.isPasswordProtected && room.hostId !== req.user!.uid && !room.unlockedUids.has(req.user!.uid)) {
    res.status(403).json({ error: 'Room password verification required before joining call.' });
    return;
  }

  try {
    const secret = new TextEncoder().encode(process.env.LIVEKIT_API_SECRET!);
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({
      name: displayName,
      video: {
        room: roomId,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(process.env.LIVEKIT_API_KEY!)
      .setSubject(req.user!.uid)
      .setNotBefore(now - 5)
      .setExpirationTime(now + 3600)
      .sign(secret);

    res.json({
      configured: true,
      mode: 'livekit',
      url: process.env.LIVEKIT_URL,
      token,
    });
  } catch (err) {
    console.error('Failed to mint LiveKit token:', err);
    res.status(500).json({ error: 'Unable to issue video call token.' });
  }
});

// --- HTTP Server + Socket.IO ---
const server = http.createServer(app);
const allowedOrigins = new Set<string>(['http://localhost:3000', 'http://127.0.0.1:3000']);
if (process.env.APP_URL) {
  try {
    allowedOrigins.add(new URL(process.env.APP_URL).origin);
  } catch {
    // ignore malformed env
  }
}
if (process.env.CORS_ORIGINS) {
  for (const item of process.env.CORS_ORIGINS.split(',')) {
    const trimmed = item.trim();
    if (trimmed) allowedOrigins.add(trimmed);
  }
}

const isOriginAllowed = (origin?: string) =>
  !origin || allowedOrigins.has(origin) || origin.endsWith('.run.app');

const io = new SocketIOServer(server, {
  cors: {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed'));
      }
    },
    credentials: true,
  },
  pingInterval: 20_000,
  pingTimeout: 20_000,
  maxHttpBufferSize: 128 * 1024,
});

interface AuthedSocket extends Socket {
  data: {
    user: VerifiedUser;
    activeRoomId: string | null;
  };
}

io.use(async (socket, next) => {
  const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
  const user = await verifyFirebaseToken(token);
  if (!user) {
    next(new Error('Unauthorized: valid Firebase authentication token required.'));
    return;
  }
  (socket as AuthedSocket).data = { user, activeRoomId: null };
  next();
});

function leaveActiveRoom(socket: AuthedSocket) {
  const roomId = socket.data.activeRoomId;
  if (!roomId) return;
  socket.data.activeRoomId = null;
  socket.leave(roomId);

  const room = rooms.get(roomId);
  if (!room) return;
  const participant = room.participants.get(socket.id);
  room.participants.delete(socket.id);
  if (participant?.inCall) {
    io.to(roomId).emit('call:peer-left', { socketId: socket.id, userId: participant.userId });
  }
  io.to(roomId).emit('room:participants:updated', serializeParticipants(room));
}

io.on('connection', (rawSocket) => {
  const socket = rawSocket as AuthedSocket;
  const user = socket.data.user;

  socket.on('room:join', (payload: unknown, ack?: (res: Record<string, unknown>) => void) => {
    const parsed = joinRoomSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid join request.' });
      return;
    }
    const { roomId, username, avatarUrl, password, roomMeta } = parsed.data;
    let room = rooms.get(roomId);

    // Hydrate server state from verified Firestore metadata if server restarted
    if (!room && roomMeta) {
      if (roomMeta.roomStatus === 'closed') {
        ack?.({ ok: false, error: 'This watch room has been closed by the host.' });
        return;
      }
      room = {
        roomId,
        roomName: roomMeta.roomName,
        hostId: roomMeta.hostId,
        inviteCode: roomMeta.inviteCode,
        roomStatus: roomMeta.roomStatus,
        isPasswordProtected: roomMeta.isPasswordProtected,
        passwordSalt: null,
        passwordHash: null,
        settings: {
          maxParticipants: roomMeta.maxParticipants,
          allowParticipantControls: roomMeta.allowParticipantControls,
          allowChat: roomMeta.allowChat,
          allowCamera: roomMeta.allowCamera,
          allowMic: roomMeta.allowMic,
        },
        roles: new Map([[roomMeta.hostId, 'host']]),
        unlockedUids: new Set([roomMeta.hostId]),
        participants: new Map(),
        playback: {
          videoId: roomMeta.currentVideoId || 'tears-of-steel',
          videoTitle: roomMeta.currentVideoTitle || 'Tears of Steel',
          videoUrl: roomMeta.currentVideoUrl || '',
          isLocalFile: false,
          isPlaying: false,
          currentTime: 0,
          playbackRate: 1,
          updatedAt: Date.now(),
          updatedBy: roomMeta.hostId,
          version: 1,
        },
        messages: [],
        messageIds: new Set(),
        reactionsByMsg: new Map(),
        createdAt: Date.now(),
      };
      rooms.set(roomId, room);
    }

    if (!room) {
      ack?.({ ok: false, error: 'Room not found or no longer active.' });
      return;
    }
    if (room.roomStatus === 'closed') {
      ack?.({ ok: false, error: 'This room has been closed by the host.' });
      return;
    }

    // Enforce password check
    if (room.isPasswordProtected && room.passwordSalt && room.passwordHash) {
      const alreadyUnlocked = room.hostId === user.uid || room.unlockedUids.has(user.uid);
      if (!alreadyUnlocked) {
        if (!password || !verifyRoomPassword(password, room.passwordSalt, room.passwordHash)) {
          ack?.({ ok: false, requiresPassword: true, error: 'Password required to join this room.' });
          return;
        }
        room.unlockedUids.add(user.uid);
      }
    }

    // Enforce capacity limit (allow reconnecting same user)
    const uniqueOtherUsers = new Set(
      Array.from(room.participants.values())
        .filter((p) => p.userId !== user.uid)
        .map((p) => p.userId)
    );
    if (uniqueOtherUsers.size >= room.settings.maxParticipants) {
      ack?.({ ok: false, error: 'This watch room has reached its maximum participant limit.' });
      return;
    }

    leaveActiveRoom(socket);
    socket.join(roomId);
    socket.data.activeRoomId = roomId;

    const assignedRole: RoomRole =
      room.hostId === user.uid ? 'host' : room.roles.get(user.uid) || 'participant';
    room.roles.set(user.uid, assignedRole);

    room.participants.set(socket.id, {
      userId: user.uid,
      username,
      avatarUrl,
      role: assignedRole,
      socketId: socket.id,
      micOn: false,
      camOn: false,
      screenSharing: false,
      inCall: false,
      joinedAt: Date.now(),
    });

    const snapshot = {
      ok: true,
      serverTime: Date.now(),
      roomId,
      roomStatus: room.roomStatus,
      role: assignedRole,
      settings: {
        ...room.settings,
        isPasswordProtected: room.isPasswordProtected,
      },
      playback: computeEffectivePlayback(room.playback),
      participants: serializeParticipants(room),
      messages: room.messages.map((m) => ({
        ...m,
        reactions: room.reactionsByMsg.get(m.id) || m.reactions || {},
      })),
    };

    ack?.(snapshot);
    socket.to(roomId).emit('room:participants:updated', serializeParticipants(room));
  });

  socket.on('room:leave', () => {
    leaveActiveRoom(socket);
  });

  socket.on('playback:command', (payload: unknown, ack?: (res: Record<string, unknown>) => void) => {
    if (!checkRateLimit(`pb:${user.uid}`, 30, 10_000)) {
      ack?.({ ok: false, error: 'Playback commands throttled.' });
      return;
    }
    const parsed = playbackCommandSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid playback command.' });
      return;
    }
    const data = parsed.data;
    if (socket.data.activeRoomId !== data.roomId) {
      ack?.({ ok: false, error: 'Join the room before controlling playback.' });
      return;
    }
    const room = rooms.get(data.roomId);
    if (!room || room.roomStatus !== 'active') {
      ack?.({ ok: false, error: 'Room is not active.' });
      return;
    }
    if (!canControlPlayback(room, user.uid)) {
      ack?.({ ok: false, error: 'Only the host or co-host can control playback.' });
      return;
    }

    const now = Date.now();
    const effective = computeEffectivePlayback(room.playback);
    const nextPlayback: ServerPlaybackState = { ...effective, updatedAt: now, updatedBy: user.uid, version: room.playback.version + 1 };

    switch (data.type) {
      case 'play':
        nextPlayback.isPlaying = true;
        if (typeof data.currentTime === 'number') nextPlayback.currentTime = data.currentTime;
        break;
      case 'pause':
        nextPlayback.isPlaying = false;
        if (typeof data.currentTime === 'number') nextPlayback.currentTime = data.currentTime;
        break;
      case 'seek':
        if (typeof data.currentTime === 'number') nextPlayback.currentTime = data.currentTime;
        break;
      case 'rate':
        if (typeof data.playbackRate === 'number') nextPlayback.playbackRate = data.playbackRate;
        break;
      case 'video':
        nextPlayback.videoId = data.videoId || 'custom';
        nextPlayback.videoTitle = data.videoTitle || 'Shared Video';
        nextPlayback.videoUrl = data.videoUrl || '';
        nextPlayback.isLocalFile = Boolean(data.isLocalFile);
        nextPlayback.currentTime = 0;
        nextPlayback.isPlaying = false;
        break;
    }

    room.playback = nextPlayback;
    io.to(data.roomId).emit('playback:state', { playback: nextPlayback, serverTime: now });
    ack?.({ ok: true, playback: nextPlayback, serverTime: now });
  });

  socket.on('playback:sync:request', (payload: { roomId?: string }, ack?: (res: Record<string, unknown>) => void) => {
    const roomId = payload?.roomId || socket.data.activeRoomId || '';
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) {
      ack?.({ ok: false });
      return;
    }
    ack?.({ ok: true, playback: computeEffectivePlayback(room.playback), serverTime: Date.now() });
  });

  socket.on('chat:message', (payload: unknown, ack?: (res: Record<string, unknown>) => void) => {
    if (!checkRateLimit(`chat:${user.uid}`, 15, 10_000)) {
      ack?.({ ok: false, error: 'You are sending messages too quickly.' });
      return;
    }
    const parsed = chatMessageSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Message must be between 1 and 1000 characters.' });
      return;
    }
    const data = parsed.data;
    const room = rooms.get(data.roomId);
    if (!room || socket.data.activeRoomId !== data.roomId || room.roomStatus !== 'active') {
      ack?.({ ok: false, error: 'Room is not active.' });
      return;
    }
    if (!room.settings.allowChat) {
      ack?.({ ok: false, error: 'Chat is currently disabled by the host.' });
      return;
    }
    if (room.messageIds.has(data.id)) {
      ack?.({ ok: true, duplicate: true });
      return;
    }

    const sender = room.participants.get(socket.id);
    const msg: ServerChatMessage = {
      id: data.id,
      roomId: data.roomId,
      senderId: user.uid,
      senderName: sender?.username || user.name || 'Viewer',
      senderAvatar: sender?.avatarUrl || '',
      content: data.content.trim(),
      createdAtMs: Date.now(),
      reactions: {},
    };
    if (!msg.content) {
      ack?.({ ok: false, error: 'Message cannot be empty.' });
      return;
    }

    room.messageIds.add(msg.id);
    room.messages.push(msg);
    if (room.messages.length > 100) {
      const removed = room.messages.shift();
      if (removed) {
        room.messageIds.delete(removed.id);
      }
    }
    io.to(data.roomId).emit('chat:message', msg);
    ack?.({ ok: true, message: msg });
  });

  socket.on('chat:reaction', (payload: unknown) => {
    const parsed = chatReactionSchema.safeParse(payload);
    if (!parsed.success) return;
    const { roomId, messageId, emoji } = parsed.data;
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) return;

    const current = room.reactionsByMsg.get(messageId) || {};
    const users = new Set(current[emoji] || []);
    if (users.has(user.uid)) {
      users.delete(user.uid);
    } else {
      users.add(user.uid);
    }
    if (users.size === 0) {
      delete current[emoji];
    } else {
      current[emoji] = Array.from(users);
    }
    room.reactionsByMsg.set(messageId, current);
    io.to(roomId).emit('chat:reaction:updated', { messageId, reactions: current });
  });

  socket.on('reaction:float', (payload: unknown) => {
    if (!checkRateLimit(`react:${user.uid}`, 12, 5_000)) return;
    const parsed = floatReactionSchema.safeParse(payload);
    if (!parsed.success) return;
    const { roomId, emoji } = parsed.data;
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) return;
    const sender = room.participants.get(socket.id);
    io.to(roomId).emit('reaction:float', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      emoji,
      senderName: sender?.username || 'Someone',
    });
  });

  socket.on('room:settings:update', (payload: unknown, ack?: (res: Record<string, unknown>) => void) => {
    const parsed = settingsUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid room settings.' });
      return;
    }
    const data = parsed.data;
    const room = rooms.get(data.roomId);
    if (!room || room.hostId !== user.uid) {
      ack?.({ ok: false, error: 'Only the host can update room settings.' });
      return;
    }
    if (typeof data.roomName === 'string') room.roomName = data.roomName;
    if (typeof data.maxParticipants === 'number') room.settings.maxParticipants = data.maxParticipants;
    if (typeof data.allowParticipantControls === 'boolean') room.settings.allowParticipantControls = data.allowParticipantControls;
    if (typeof data.allowChat === 'boolean') room.settings.allowChat = data.allowChat;
    if (typeof data.allowCamera === 'boolean') room.settings.allowCamera = data.allowCamera;
    if (typeof data.allowMic === 'boolean') room.settings.allowMic = data.allowMic;

    if (data.clearPassword) {
      room.passwordSalt = null;
      room.passwordHash = null;
      room.isPasswordProtected = false;
    } else if (typeof data.newPassword === 'string' && data.newPassword.trim().length > 0) {
      const hashed = hashRoomPassword(data.newPassword.trim());
      room.passwordSalt = hashed.salt;
      room.passwordHash = hashed.hash;
      room.isPasswordProtected = true;
    }

    io.to(data.roomId).emit('room:settings:updated', {
      roomName: room.roomName,
      settings: {
        ...room.settings,
        isPasswordProtected: room.isPasswordProtected,
      },
    });
    ack?.({ ok: true, isPasswordProtected: room.isPasswordProtected });
  });

  socket.on('room:role:update', (payload: unknown, ack?: (res: Record<string, unknown>) => void) => {
    const parsed = roleUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid role update.' });
      return;
    }
    const { roomId, targetUserId, role } = parsed.data;
    const room = rooms.get(roomId);
    if (!room || room.hostId !== user.uid || targetUserId === room.hostId) {
      ack?.({ ok: false, error: 'Only the host can update participant roles.' });
      return;
    }
    room.roles.set(targetUserId, role);
    for (const sid of getParticipantSocketIdsForUser(room, targetUserId)) {
      const p = room.participants.get(sid);
      if (p) p.role = role;
    }
    io.to(roomId).emit('room:participants:updated', serializeParticipants(room));
    ack?.({ ok: true });
  });

  socket.on('room:close', (payload: { roomId?: string }, ack?: (res: Record<string, unknown>) => void) => {
    const roomId = payload?.roomId || '';
    const room = rooms.get(roomId);
    if (!room || room.hostId !== user.uid) {
      ack?.({ ok: false, error: 'Only the host can close this room.' });
      return;
    }
    room.roomStatus = 'closed';
    io.to(roomId).emit('room:closed', { roomId });
    ack?.({ ok: true });
  });

  // --- Live WebRTC Mesh Signaling (Group Video, Audio, Screen Share) ---
  socket.on('call:join', (payload: { roomId?: string; micOn?: boolean; camOn?: boolean }) => {
    const roomId = payload?.roomId || socket.data.activeRoomId || '';
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) return;
    const me = room.participants.get(socket.id);
    if (!me) return;
    me.inCall = true;
    me.micOn = Boolean(payload?.micOn && room.settings.allowMic);
    me.camOn = Boolean(payload?.camOn && room.settings.allowCamera);

    const existingPeers = Array.from(room.participants.values())
      .filter((p) => p.socketId !== socket.id && p.inCall)
      .map((p) => ({
        socketId: p.socketId,
        userId: p.userId,
        username: p.username,
        avatarUrl: p.avatarUrl,
        micOn: p.micOn,
        camOn: p.camOn,
        screenSharing: p.screenSharing,
      }));

    socket.emit('call:existing-peers', { peers: existingPeers });
    socket.to(roomId).emit('call:peer-joined', {
      socketId: me.socketId,
      userId: me.userId,
      username: me.username,
      avatarUrl: me.avatarUrl,
      micOn: me.micOn,
      camOn: me.camOn,
      screenSharing: me.screenSharing,
    });
    io.to(roomId).emit('room:participants:updated', serializeParticipants(room));
  });

  socket.on('call:leave', (payload: { roomId?: string }) => {
    const roomId = payload?.roomId || socket.data.activeRoomId || '';
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) return;
    const me = room.participants.get(socket.id);
    if (!me) return;
    me.inCall = false;
    me.micOn = false;
    me.camOn = false;
    me.screenSharing = false;
    socket.to(roomId).emit('call:peer-left', { socketId: socket.id, userId: me.userId });
    io.to(roomId).emit('room:participants:updated', serializeParticipants(room));
  });

  socket.on('call:media-state', (payload: { roomId?: string; micOn?: boolean; camOn?: boolean; screenSharing?: boolean }) => {
    const roomId = payload?.roomId || socket.data.activeRoomId || '';
    const room = rooms.get(roomId);
    if (!room || socket.data.activeRoomId !== roomId) return;
    const me = room.participants.get(socket.id);
    if (!me) return;
    if (typeof payload.micOn === 'boolean') me.micOn = payload.micOn && room.settings.allowMic;
    if (typeof payload.camOn === 'boolean') me.camOn = payload.camOn && room.settings.allowCamera;
    if (typeof payload.screenSharing === 'boolean') me.screenSharing = payload.screenSharing;
    io.to(roomId).emit('room:participants:updated', serializeParticipants(room));
  });

  socket.on('webrtc:offer', (payload: { toSocketId?: string; sdp?: unknown }) => {
    const roomId = socket.data.activeRoomId;
    if (!roomId || !payload?.toSocketId) return;
    const room = rooms.get(roomId);
    if (!room || !room.participants.has(payload.toSocketId)) return;
    io.to(payload.toSocketId).emit('webrtc:offer', {
      fromSocketId: socket.id,
      sdp: payload.sdp,
    });
  });

  socket.on('webrtc:answer', (payload: { toSocketId?: string; sdp?: unknown }) => {
    const roomId = socket.data.activeRoomId;
    if (!roomId || !payload?.toSocketId) return;
    const room = rooms.get(roomId);
    if (!room || !room.participants.has(payload.toSocketId)) return;
    io.to(payload.toSocketId).emit('webrtc:answer', {
      fromSocketId: socket.id,
      sdp: payload.sdp,
    });
  });

  socket.on('webrtc:ice-candidate', (payload: { toSocketId?: string; candidate?: unknown }) => {
    const roomId = socket.data.activeRoomId;
    if (!roomId || !payload?.toSocketId) return;
    const room = rooms.get(roomId);
    if (!room || !room.participants.has(payload.toSocketId)) return;
    io.to(payload.toSocketId).emit('webrtc:ice-candidate', {
      fromSocketId: socket.id,
      candidate: payload.candidate,
    });
  });

  socket.on('disconnect', () => {
    leaveActiveRoom(socket);
  });
});

// Periodic server playback drift heartbeat (every 4 seconds for active playing rooms)
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.roomStatus !== 'active' || room.participants.size === 0 || !room.playback.isPlaying) {
      continue;
    }
    const effective = computeEffectivePlayback(room.playback);
    io.to(room.roomId).emit('playback:heartbeat', { playback: effective, serverTime: now });
  }
}, 4000).unref();

// --- Mount Vite (dev) or Static Dist (prod) ---
async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`WatchTogether server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start WatchTogether server:', err);
  process.exit(1);
});
