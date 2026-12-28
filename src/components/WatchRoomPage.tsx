import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  Lock,
  Settings,
  UserPlus,
  X,
  Power,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiUrl, BACKEND_URL } from '../lib/config';
import {
  fetchFriendships,
  fetchRoomMessages,
  fetchWatchRoom,
  joinParticipantRecord,
  persistChatMessage,
  sendRoomInvite,
  updateParticipantRoleInDb,
  updateRoomMetadata,
} from '../lib/firestoreService';
import { CURATED_VIDEOS } from '../lib/catalog';
import {
  ChatMessage,
  FloatingReaction,
  Friendship,
  PlaybackState,
  RoomParticipant,
  RoomRole,
  WatchRoom,
} from '../types/watchtogether';
import { SyncedVideoPlayer } from './SyncedVideoPlayer';
import { VideoCallBar } from './VideoCallBar';
import { RoomChatPanel } from './RoomChatPanel';

interface WatchRoomPageProps {
  roomId: string;
  inviteCode?: string;
  onLeave: () => void;
}

export function WatchRoomPage({ roomId, onLeave }: WatchRoomPageProps) {
  const { profile, getIdToken } = useAuth();
  const socketRef = useRef<Socket | null>(null);

  const [room, setRoom] = useState<WatchRoom | null>(null);
  const [role, setRole] = useState<RoomRole>('participant');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [roomClosed, setRoomClosed] = useState(false);

  const [playback, setPlayback] = useState<PlaybackState>({
    videoId: CURATED_VIDEOS[0].id,
    videoTitle: CURATED_VIDEOS[0].title,
    videoUrl: CURATED_VIDEOS[0].videoUrl,
    isPlaying: false,
    currentTime: 0,
    playbackRate: 1,
    updatedAt: Date.now(),
    updatedBy: '',
    version: 0,
  });
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'reconnecting'>('syncing');
  const [localFileUrl, setLocalFileUrl] = useState<string | null>(null);

  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [livekitConfigured, setLivekitConfigured] = useState(false);

  // Mobile view switcher
  const [mobileTab, setMobileTab] = useState<'video' | 'chat' | 'people'>('video');

  // Modals
  const [showInvite, setShowInvite] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [friends, setFriends] = useState<Friendship[]>([]);
  const [invitedUids, setInvitedUids] = useState<Set<string>>(new Set());

  // Settings form state
  const [editRoomName, setEditRoomName] = useState('');
  const [editMax, setEditMax] = useState(12);
  const [editControls, setEditControls] = useState(false);
  const [editChat, setEditChat] = useState(true);
  const [editCamera, setEditCamera] = useState(true);
  const [editMic, setEditMic] = useState(true);
  const [newPassword, setNewPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);

  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);

  useEffect(() => {
    fetch(apiUrl('/api/health'))
      .then((r) => (r.headers.get('content-type')?.includes('application/json') ? r.json() : null))
      .then((d) => setLivekitConfigured(Boolean(d?.livekitConfigured)))
      .catch(() => {});
  }, []);

  const connectAndJoin = useCallback(
    async (roomDoc: WatchRoom, password?: string) => {
      if (!profile) return;
      const token = await getIdToken();
      if (!token) {
        setError('Authentication session expired. Please sign in again.');
        setLoading(false);
        return;
      }

      if (socketRef.current) {
        socketRef.current.disconnect();
      }

      let resolved = false;
      const fallbackTimer = window.setTimeout(async () => {
        if (resolved) return;
        resolved = true;
        setSyncStatus('reconnecting');
        setRole(roomDoc.hostId === profile.uid ? 'host' : 'participant');
        setPlayback({
          videoId: roomDoc.currentVideoId || CURATED_VIDEOS[0].id,
          videoTitle: roomDoc.currentVideoTitle || CURATED_VIDEOS[0].title,
          videoUrl: roomDoc.currentVideoUrl || CURATED_VIDEOS[0].videoUrl,
          isPlaying: false,
          currentTime: 0,
          playbackRate: 1,
          updatedAt: Date.now(),
          updatedBy: roomDoc.hostId,
          version: 1,
        });
        setError(
          'Live sync server is currently unreachable. Video playback and saved chat history still work here—open on the AI Studio or Node.js server URL for real-time synced playback and WebRTC calls.'
        );
        const history = await fetchRoomMessages(roomDoc.roomId).catch(() => []);
        setMessages(history);
        setLoading(false);
      }, 4500);

      const socket = io(BACKEND_URL || undefined, {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 5,
      });
      socketRef.current = socket;
      setSocketInstance(socket);

      const joinWithSocket = () => {
        const sentAt = Date.now();
        socket.emit(
          'room:join',
          {
            roomId: roomDoc.roomId,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
            password,
            roomMeta: {
              roomName: roomDoc.roomName,
              hostId: roomDoc.hostId,
              inviteCode: roomDoc.inviteCode,
              isPasswordProtected: roomDoc.isPasswordProtected,
              maxParticipants: roomDoc.maxParticipants,
              allowParticipantControls: roomDoc.allowParticipantControls,
              allowChat: roomDoc.allowChat,
              allowCamera: roomDoc.allowCamera,
              allowMic: roomDoc.allowMic,
              currentVideoId: roomDoc.currentVideoId,
              currentVideoTitle: roomDoc.currentVideoTitle,
              currentVideoUrl: roomDoc.currentVideoUrl,
              roomStatus: roomDoc.roomStatus,
            },
          },
          async (res: {
            ok: boolean;
            error?: string;
            requiresPassword?: boolean;
            serverTime?: number;
            role?: RoomRole;
            playback?: PlaybackState;
            participants?: RoomParticipant[];
            messages?: ChatMessage[];
            settings?: {
              maxParticipants: number;
              allowParticipantControls: boolean;
              allowChat: boolean;
              allowCamera: boolean;
              allowMic: boolean;
              isPasswordProtected: boolean;
            };
          }) => {
            if (!res?.ok) {
              resolved = true;
              window.clearTimeout(fallbackTimer);
              if (res?.requiresPassword) {
                setNeedsPassword(true);
                setPasswordError(password ? 'Incorrect room password. Please try again.' : '');
                setLoading(false);
                return;
              }
              setError(res?.error || 'Could not join watch room.');
              setLoading(false);
              return;
            }

            resolved = true;
            window.clearTimeout(fallbackTimer);
            setError(null);
            setNeedsPassword(false);
            setPasswordError('');
            if (typeof res.serverTime === 'number') {
              const rtt = Date.now() - sentAt;
              setServerOffsetMs(res.serverTime + rtt / 2 - Date.now());
            }
            if (res.role) setRole(res.role);
            if (res.playback) setPlayback(res.playback);
            if (res.participants) setParticipants(res.participants);
            if (res.settings) {
              setRoom((prev) => (prev ? { ...prev, ...res.settings } : prev));
            }
            setSyncStatus('synced');
            setLoading(false);

            // Persist membership & merge Firestore chat history idempotently
            joinParticipantRecord(roomDoc, profile).catch(() => {});
            const history = await fetchRoomMessages(roomDoc.roomId).catch(() => []);
            const mergedMap = new Map<string, ChatMessage>();
            history.forEach((m) => mergedMap.set(m.id, m));
            (res.messages || []).forEach((m) => {
              const prev = mergedMap.get(m.id);
              mergedMap.set(m.id, prev ? { ...prev, reactions: m.reactions } : m);
            });
            setMessages(Array.from(mergedMap.values()).sort((a, b) => a.createdAtMs - b.createdAtMs));
          }
        );
      };

      socket.on('connect', () => {
        setSyncStatus('syncing');
        joinWithSocket();
      });

      socket.on('disconnect', () => {
        setSyncStatus('reconnecting');
      });

      socket.on('connect_error', (err) => {
        console.warn('Socket connection error:', err.message);
        setSyncStatus('reconnecting');
      });

      socket.on('playback:state', ({ playback: pb, serverTime }: { playback: PlaybackState; serverTime: number }) => {
        setServerOffsetMs(serverTime - Date.now());
        setPlayback(pb);
        setSyncStatus('synced');
      });

      socket.on('playback:heartbeat', ({ playback: pb, serverTime }: { playback: PlaybackState; serverTime: number }) => {
        setServerOffsetMs(serverTime - Date.now());
        setPlayback(pb);
        setSyncStatus('synced');
      });

      socket.on('room:participants:updated', (list: RoomParticipant[]) => {
        setParticipants(list);
        const me = list.find((p) => p.userId === profile.uid);
        if (me) setRole(me.role);
      });

      socket.on('chat:message', (msg: ChatMessage) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      });

      socket.on('chat:reaction:updated', ({ messageId, reactions }: { messageId: string; reactions: Record<string, string[]> }) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
        );
      });

      socket.on('reaction:float', (r: { id: string; emoji: string; senderName: string }) => {
        const entry: FloatingReaction = {
          ...r,
          leftPercent: 12 + Math.random() * 76,
        };
        setFloatingReactions((prev) => [...prev.slice(-14), entry]);
        setTimeout(() => {
          setFloatingReactions((prev) => prev.filter((item) => item.id !== entry.id));
        }, 2500);
      });

      socket.on('room:settings:updated', (payload: { roomName: string; settings: Partial<WatchRoom> }) => {
        setRoom((prev) => (prev ? { ...prev, roomName: payload.roomName, ...payload.settings } : prev));
      });

      socket.on('room:closed', () => {
        setRoomClosed(true);
        setRoom((prev) => (prev ? { ...prev, roomStatus: 'closed' } : prev));
      });
    },
    [profile, getIdToken]
  );

  // Initial load from Firestore
  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const docData = await fetchWatchRoom(roomId);
        if (!active) return;
        if (!docData) {
          setError('Watch room not found. Check the Room ID or ask your host for a new link.');
          setLoading(false);
          return;
        }
        if (docData.roomStatus === 'closed') {
          setRoom(docData);
          setRoomClosed(true);
          setLoading(false);
          return;
        }
        setRoom(docData);
        setEditRoomName(docData.roomName);
        setEditMax(docData.maxParticipants);
        setEditControls(docData.allowParticipantControls);
        setEditChat(docData.allowChat);
        setEditCamera(docData.allowCamera);
        setEditMic(docData.allowMic);
        await connectAndJoin(docData);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load watch room.');
        setLoading(false);
      }
    }
    init();

    return () => {
      active = false;
      if (socketRef.current) {
        socketRef.current.emit('room:leave');
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [roomId, connectAndJoin]);

  useEffect(() => {
    if (showInvite && profile) {
      fetchFriendships(profile.uid)
        .then((list) => setFriends(list.filter((f) => f.status === 'accepted')))
        .catch(() => {});
    }
  }, [showInvite, profile]);

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    setLoading(true);
    await connectAndJoin(room, passwordInput);
  };

  const handlePlaybackCommand = (cmd: {
    type: 'play' | 'pause' | 'seek' | 'rate' | 'video';
    currentTime?: number;
    playbackRate?: number;
    videoId?: string;
    videoTitle?: string;
    videoUrl?: string;
    isLocalFile?: boolean;
  }) => {
    if (!socketRef.current || !room) return;
    socketRef.current.emit('playback:command', { roomId: room.roomId, ...cmd }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) {
        setError(res.error);
        setTimeout(() => setError(null), 4000);
      }
    });
    if (cmd.type === 'video' && !cmd.isLocalFile && cmd.videoUrl) {
      updateRoomMetadata(room.roomId, {
        currentVideoId: cmd.videoId || 'custom',
        currentVideoTitle: cmd.videoTitle || 'Shared Video',
        currentVideoUrl: cmd.videoUrl,
      }).catch(() => {});
    }
  };

  const handleRequestSync = () => {
    if (!socketRef.current || !room) return;
    setSyncStatus('syncing');
    const sentAt = Date.now();
    socketRef.current.emit('playback:sync:request', { roomId: room.roomId }, (res: { ok: boolean; playback?: PlaybackState; serverTime?: number }) => {
      if (res?.ok && res.playback && typeof res.serverTime === 'number') {
        setServerOffsetMs(res.serverTime + (Date.now() - sentAt) / 2 - Date.now());
        setPlayback(res.playback);
      }
      setSyncStatus('synced');
    });
  };

  const handleSendMessage = (content: string) => {
    if (!socketRef.current || !room || !profile) return;
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    socketRef.current.emit('chat:message', { roomId: room.roomId, id: msgId, content }, (res: { ok: boolean }) => {
      if (res?.ok) {
        persistChatMessage({
          id: msgId,
          roomId: room.roomId,
          senderId: profile.uid,
          senderName: profile.username,
          senderAvatar: profile.avatarUrl,
          content,
        });
      }
    });
  };

  const handleToggleReaction = (messageId: string, emoji: string) => {
    socketRef.current?.emit('chat:reaction', { roomId, messageId, emoji });
  };

  const handleFloatReaction = (emoji: string) => {
    socketRef.current?.emit('reaction:float', { roomId, emoji });
  };

  const handleUpdateRole = (targetUserId: string, nextRole: 'co-host' | 'participant') => {
    if (!room) return;
    socketRef.current?.emit('room:role:update', { roomId: room.roomId, targetUserId, role: nextRole });
    updateParticipantRoleInDb(room.roomId, targetUserId, nextRole).catch(() => {});
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !socketRef.current) return;
    socketRef.current.emit(
      'room:settings:update',
      {
        roomId: room.roomId,
        roomName: editRoomName.trim() || room.roomName,
        maxParticipants: editMax,
        allowParticipantControls: editControls,
        allowChat: editChat,
        allowCamera: editCamera,
        allowMic: editMic,
        newPassword: newPassword.trim() || undefined,
        clearPassword,
      },
      (res: { ok: boolean; isPasswordProtected?: boolean }) => {
        if (res?.ok) {
          updateRoomMetadata(room.roomId, {
            roomName: editRoomName.trim() || room.roomName,
            maxParticipants: editMax,
            allowParticipantControls: editControls,
            allowChat: editChat,
            allowCamera: editCamera,
            allowMic: editMic,
            isPasswordProtected: Boolean(res.isPasswordProtected),
          }).catch(() => {});
          setNewPassword('');
          setClearPassword(false);
          setShowSettings(false);
        }
      }
    );
  };

  const handleCloseRoom = async () => {
    if (!room) return;
    socketRef.current?.emit('room:close', { roomId: room.roomId });
    await updateRoomMetadata(room.roomId, { roomStatus: 'closed' }).catch(() => {});
    setRoomClosed(true);
    setShowSettings(false);
  };

  const inviteUrl = room ? `${window.location.origin}/room/${room.roomId}?invite=${room.inviteCode}` : '';
  const canControl = role === 'host' || role === 'co-host' || Boolean(room?.allowParticipantControls);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center gap-3 text-zinc-300">
        <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
        <p className="text-sm">Entering watch room...</p>
      </div>
    );
  }

  if (roomClosed) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#111116] border border-[#272733] rounded-2xl p-8 text-center">
          <Power className="w-9 h-9 text-zinc-400 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-white">Room closed</h1>
          <p className="text-sm text-zinc-400 mt-2 mb-6">
            The host has ended this watch party. Return to your dashboard to start a new screening.
          </p>
          <button
            onClick={onLeave}
            className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (needsPassword) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#111116] border border-[#272733] rounded-2xl p-7">
          <div className="w-11 h-11 rounded-xl bg-violet-600/15 text-violet-400 flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold text-white">Password required</h1>
          <p className="text-sm text-zinc-400 mt-1 mb-5">
            {room?.roomName || 'This watch room'} is protected by a password.
          </p>
          <form onSubmit={handlePasswordUnlock} className="space-y-4">
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Enter room password"
              className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white focus:outline-none focus:border-violet-500"
              required
            />
            {passwordError && <p className="text-xs text-red-400">{passwordError}</p>}
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={onLeave}
                className="px-4 py-2.5 rounded-lg bg-[#181820] text-sm text-zinc-300"
              >
                Leave
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
              >
                Unlock room
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#111116] border border-[#272733] rounded-2xl p-8 text-center">
          <AlertCircle className="w-9 h-9 text-red-400 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-white">Could not open room</h1>
          <p className="text-sm text-zinc-400 mt-2 mb-6">{error}</p>
          <button
            onClick={onLeave}
            className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!room || !profile) return null;

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] flex flex-col">
      {/* Room Header */}
      <header className="border-b border-[#272733] bg-[#0d0d12] sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                socketRef.current?.emit('room:leave');
                onLeave();
              }}
              aria-label="Leave room"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-white truncate">{room.roomName}</h1>
              <p className="text-[11px] text-zinc-400 font-mono truncate">
                {room.roomId} · {role}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowInvite(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-xs font-medium text-white whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden sm:inline">Invite</span>
            </button>
            {role === 'host' && (
              <button
                onClick={() => setShowSettings(true)}
                aria-label="Room settings"
                className="p-2 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-zinc-200"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {error && (
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 pt-3">
          <div className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="shrink-0 opacity-80 hover:opacity-100">Dismiss</button>
          </div>
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="lg:hidden px-4 pt-3">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#111116] border border-[#272733]">
          {(
            [
              ['video', 'Video'],
              ['chat', 'Chat'],
              ['people', `Call (${participants.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setMobileTab(key)}
              className={`py-2 text-xs font-medium rounded-md transition-colors tabular-nums ${
                mobileTab === key ? 'bg-[#21212b] text-white' : 'text-zinc-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Three-Section Watch Room Layout */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left / Main: Video Player + Bottom Call Bar */}
        <div className={`lg:col-span-8 xl:col-span-9 flex flex-col gap-4 ${mobileTab !== 'video' ? 'hidden lg:flex' : 'flex'}`}>
          <SyncedVideoPlayer
            playback={playback}
            serverTimeOffsetMs={serverOffsetMs}
            canControl={canControl}
            localFileUrl={localFileUrl}
            onSelectLocalFile={(url) => setLocalFileUrl(url)}
            onCommand={handlePlaybackCommand}
            floatingReactions={floatingReactions}
            syncStatus={syncStatus}
            onRequestSync={handleRequestSync}
          />
          <div className="hidden lg:block">
            <VideoCallBar
              socket={socketInstance}
              roomId={room.roomId}
              myUserId={profile.uid}
              myUsername={profile.username}
              myAvatar={profile.avatarUrl}
              allowCamera={room.allowCamera}
              allowMic={room.allowMic}
              participants={participants}
              onOpenInvite={() => setShowInvite(true)}
              livekitConfigured={livekitConfigured}
            />
          </div>
        </div>

        {/* Mobile Call tab */}
        {mobileTab === 'people' && (
          <div className="lg:hidden">
            <VideoCallBar
              socket={socketInstance}
              roomId={room.roomId}
              myUserId={profile.uid}
              myUsername={profile.username}
              myAvatar={profile.avatarUrl}
              allowCamera={room.allowCamera}
              allowMic={room.allowMic}
              participants={participants}
              onOpenInvite={() => setShowInvite(true)}
              livekitConfigured={livekitConfigured}
            />
          </div>
        )}

        {/* Right: Live Chat & Participants */}
        <div className={`lg:col-span-4 xl:col-span-3 lg:h-[calc(100vh-112px)] lg:sticky lg:top-[76px] ${mobileTab === 'video' || mobileTab === 'people' ? 'hidden lg:block' : 'block'}`}>
          <RoomChatPanel
            messages={messages}
            participants={participants}
            myUserId={profile.uid}
            isHost={role === 'host'}
            allowChat={room.allowChat}
            onSendMessage={handleSendMessage}
            onToggleReaction={handleToggleReaction}
            onFloatReaction={handleFloatReaction}
            onUpdateRole={handleUpdateRole}
          />
        </div>
      </main>

      {/* Invite Modal */}
      {showInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-[#111116] border border-[#272733] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-white">Invite friends</h2>
              <button onClick={() => setShowInvite(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 mb-5">
              <div>
                <p className="text-xs text-zinc-400 mb-1">Invitation link</p>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={inviteUrl}
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-xs font-mono text-zinc-200"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1800);
                    }}
                    className="px-3.5 h-10 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs text-zinc-400 mb-1">Room ID</p>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={room.roomId}
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-xs font-mono text-zinc-200"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(room.roomId).catch(() => {});
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 1800);
                    }}
                    className="px-3.5 h-10 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-white text-xs font-medium shrink-0"
                  >
                    {copiedCode ? 'Copied' : 'Copy ID'}
                  </button>
                </div>
              </div>
            </div>

            {friends.length > 0 && (
              <div className="pt-4 border-t border-[#272733]">
                <p className="text-xs font-medium text-zinc-400 mb-2.5">Send direct invite to friends</p>
                <ul className="space-y-2 max-h-44 overflow-y-auto">
                  {friends.map((f) => {
                    const isReq = f.requesterId === profile.uid;
                    const friendId = isReq ? f.receiverId : f.requesterId;
                    const friendName = isReq ? f.receiverName : f.requesterName;
                    const sent = invitedUids.has(friendId);
                    return (
                      <li key={f.id} className="flex items-center justify-between gap-2 py-1">
                        <span className="text-sm text-zinc-200 truncate">{friendName}</span>
                        <button
                          disabled={sent}
                          onClick={async () => {
                            await sendRoomInvite(profile, friendId, room).catch(() => {});
                            setInvitedUids((prev) => new Set(prev).add(friendId));
                          }}
                          className="px-3 py-1 rounded-md bg-[#181820] hover:bg-violet-600 border border-[#272733] text-xs text-white disabled:opacity-50"
                        >
                          {sent ? 'Sent' : 'Invite'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Host Settings Modal */}
      {showSettings && role === 'host' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-[#111116] border border-[#272733] rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-white">Room settings</h2>
              <button onClick={() => setShowSettings(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Room name</label>
                <input
                  type="text"
                  maxLength={100}
                  value={editRoomName}
                  onChange={(e) => setEditRoomName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Max participants</label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={editMax}
                  onChange={(e) => setEditMax(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {room.isPasswordProtected ? 'Replace password' : 'Set room password'}
                </label>
                <input
                  type="password"
                  maxLength={64}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white"
                />
                {room.isPasswordProtected && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(e) => setClearPassword(e.target.checked)}
                      className="accent-violet-600"
                    />
                    Remove room password
                  </label>
                )}
              </div>

              <div className="pt-2 border-t border-[#272733] space-y-2.5">
                {[
                  ['Allow participant playback controls', editControls, setEditControls],
                  ['Allow chat', editChat, setEditChat],
                  ['Allow cameras', editCamera, setEditCamera],
                  ['Allow microphones', editMic, setEditMic],
                ].map(([label, val, setter]) => (
                  <label key={label as string} className="flex items-center justify-between text-sm text-zinc-300 cursor-pointer">
                    <span>{label as string}</span>
                    <input
                      type="checkbox"
                      checked={val as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="w-4 h-4 accent-violet-600"
                    />
                  </label>
                ))}
              </div>

              <div className="pt-4 border-t border-[#272733] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCloseRoom}
                  className="px-3.5 py-2 rounded-lg bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-xs font-semibold text-red-300"
                >
                  Close room
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSettings(false)}
                    className="px-4 py-2 rounded-lg bg-[#181820] text-xs text-zinc-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
