import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Headphones,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneCall,
  PhoneOff,
  UserPlus,
  VolumeX,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { RoomParticipant } from '../types/watchtogether';
import { Avatar } from './Avatar';

interface VideoCallBarProps {
  socket: Socket | null;
  roomId: string;
  myUserId: string;
  myUsername: string;
  myAvatar: string;
  allowCamera: boolean;
  allowMic: boolean;
  participants: RoomParticipant[];
  onOpenInvite: () => void;
  livekitConfigured: boolean;
}

interface RemoteStreamEntry {
  socketId: string;
  stream: MediaStream;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

if (import.meta.env.VITE_TURN_URL) {
  ICE_SERVERS.push({
    urls: String(import.meta.env.VITE_TURN_URL),
    username: import.meta.env.VITE_TURN_USERNAME ? String(import.meta.env.VITE_TURN_USERNAME) : undefined,
    credential: import.meta.env.VITE_TURN_CREDENTIAL ? String(import.meta.env.VITE_TURN_CREDENTIAL) : undefined,
  });
}

function StreamTile({
  stream,
  name,
  avatarUrl,
  isLocal,
  micOn,
  camOn,
  mutedOutput,
  isSpeaking,
}: {
  stream: MediaStream | null;
  name: string;
  avatarUrl?: string;
  isLocal?: boolean;
  micOn?: boolean;
  camOn?: boolean;
  mutedOutput?: boolean;
  isSpeaking?: boolean;
}) {
  const videoElRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoElRef.current;
    if (el && stream) {
      el.srcObject = stream;
    }
  }, [stream, camOn]);

  const hasVideo = Boolean(stream && camOn && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled));

  return (
    <div
      className={`relative aspect-video w-40 sm:w-44 shrink-0 rounded-xl overflow-hidden bg-[#181820] border transition-colors ${
        isSpeaking ? 'border-violet-500 ring-2 ring-violet-500/40' : 'border-[#272733]'
      }`}
    >
      {stream && (
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          muted={isLocal || mutedOutput}
          className={`w-full h-full object-cover ${isLocal ? 'scale-x-[-1]' : ''} ${
            hasVideo ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {!hasVideo && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#14141b]">
          <Avatar name={name} src={avatarUrl} size="lg" />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-medium text-white truncate">
          {name}
          {isLocal ? ' (You)' : ''}
        </span>
        {!micOn && <MicOff className="w-3 h-3 text-red-400 shrink-0" />}
      </div>
    </div>
  );
}

export function VideoCallBar({
  socket,
  roomId,
  myUserId,
  myUsername,
  myAvatar,
  allowCamera,
  allowMic,
  participants,
  onOpenInvite,
  livekitConfigured,
}: VideoCallBarProps) {
  const [inCall, setInCall] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<RemoteStreamEntry[]>([]);
  const [speakingIds, setSpeakingIds] = useState<Set<string>>(new Set());

  const localStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localVideoElRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const attachAudioMonitor = useCallback((id: string, stream: MediaStream) => {
    if (!stream.getAudioTracks().length) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const interval = window.setInterval(() => {
        if (ctx.state === 'suspended') return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setSpeakingIds((prev) => {
          const next = new Set(prev);
          if (avg > 18) next.add(id);
          else next.delete(id);
          return next;
        });
      }, 280);

      stream.getAudioTracks()[0].addEventListener('ended', () => {
        clearInterval(interval);
      });
    } catch {
      // Ignore AudioContext restriction in browsers without gesture
    }
  }, []);

  const createPeerConnection = useCallback(
    (peerSocketId: string, initiator: boolean) => {
      if (!socket) return null;
      const existing = peersRef.current.get(peerSocketId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peersRef.current.set(peerSocketId, pc);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit('webrtc:ice-candidate', { toSocketId: peerSocketId, candidate: e.candidate });
        }
      };

      pc.ontrack = (e) => {
        const [stream] = e.streams;
        if (!stream) return;
        setRemoteStreams((prev) => {
          const filtered = prev.filter((item) => item.socketId !== peerSocketId);
          return [...filtered, { socketId: peerSocketId, stream }];
        });
        attachAudioMonitor(peerSocketId, stream);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          peersRef.current.delete(peerSocketId);
          setRemoteStreams((prev) => prev.filter((item) => item.socketId !== peerSocketId));
        }
      };

      if (initiator) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            if (pc.localDescription) {
              socket.emit('webrtc:offer', { toSocketId: peerSocketId, sdp: pc.localDescription });
            }
          })
          .catch((err) => console.warn('WebRTC offer error:', err));
      }

      return pc;
    },
    [socket, attachAudioMonitor]
  );

  const cleanupCall = useCallback(() => {
    for (const pc of peersRef.current.values()) pc.close();
    peersRef.current.clear();
    setRemoteStreams([]);
    screenTrackRef.current?.stop();
    screenTrackRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    localVideoElRef.current = null;
    setScreenSharing(false);
    setInCall(false);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onExistingPeers = ({ peers }: { peers: Array<{ socketId: string }> }) => {
      peers.forEach((peer) => {
        createPeerConnection(peer.socketId, true);
      });
    };

    const onPeerJoined = ({ socketId }: { socketId: string }) => {
      if (!inCall) return;
      createPeerConnection(socketId, false);
    };

    const onPeerLeft = ({ socketId }: { socketId: string }) => {
      const pc = peersRef.current.get(socketId);
      if (pc) {
        pc.close();
        peersRef.current.delete(socketId);
      }
      setRemoteStreams((prev) => prev.filter((item) => item.socketId !== socketId));
    };

    const onOffer = async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      if (!inCall) return;
      const pc = createPeerConnection(fromSocketId, false);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          socket.emit('webrtc:answer', { toSocketId: fromSocketId, sdp: pc.localDescription });
        }
      } catch (err) {
        console.warn('WebRTC answer error:', err);
      }
    };

    const onAnswer = async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      const pc = peersRef.current.get(fromSocketId);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      } catch (err) {
        console.warn('WebRTC setRemoteDescription error:', err);
      }
    };

    const onCandidate = async ({ fromSocketId, candidate }: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
      const pc = peersRef.current.get(fromSocketId);
      if (!pc || !candidate) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn('ICE candidate error:', err);
      }
    };

    socket.on('call:existing-peers', onExistingPeers);
    socket.on('call:peer-joined', onPeerJoined);
    socket.on('call:peer-left', onPeerLeft);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onCandidate);

    return () => {
      socket.off('call:existing-peers', onExistingPeers);
      socket.off('call:peer-joined', onPeerJoined);
      socket.off('call:peer-left', onPeerLeft);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onCandidate);
    };
  }, [socket, inCall, createPeerConnection]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  const handleJoinCall = async () => {
    if (!socket) return;
    setCallError(null);
    let stream: MediaStream | null = null;
    let gotMic = false;
    let gotCam = false;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: allowMic,
        video: allowCamera ? { width: { ideal: 640 }, height: { ideal: 360 } } : false,
      });
      gotMic = allowMic && stream.getAudioTracks().length > 0;
      gotCam = allowCamera && stream.getVideoTracks().length > 0;
    } catch {
      // Fallback: audio only if camera denied
      if (allowMic) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          gotMic = true;
          setCallError('Camera permission was denied. Joined with microphone only.');
        } catch {
          setCallError('Camera and microphone permissions were denied. Allow media access in your browser to talk live.');
          return;
        }
      } else {
        setCallError('Microphone and camera are currently disabled by the host.');
        return;
      }
    }

    localStreamRef.current = stream;
    localVideoElRef.current = stream;
    attachAudioMonitor('local', stream);
    setMicOn(gotMic);
    setCamOn(gotCam);
    setInCall(true);
    setCollapsed(false);
    socket.emit('call:join', { roomId, micOn: gotMic, camOn: gotCam });
  };

  const handleLeaveCall = () => {
    socket?.emit('call:leave', { roomId });
    cleanupCall();
  };

  const handleToggleMic = () => {
    if (!localStreamRef.current || !allowMic) return;
    const next = !micOn;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicOn(next);
    socket?.emit('call:media-state', { roomId, micOn: next, camOn, screenSharing });
  };

  const handleToggleCam = () => {
    if (!localStreamRef.current || !allowCamera) return;
    const next = !camOn;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamOn(next);
    socket?.emit('call:media-state', { roomId, micOn, camOn: next, screenSharing });
  };

  const handleToggleScreenShare = async () => {
    if (!inCall) return;
    if (screenSharing) {
      screenTrackRef.current?.stop();
      screenTrackRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && camTrack) await sender.replaceTrack(camTrack);
      }
      setScreenSharing(false);
      socket?.emit('call:media-state', { roomId, micOn, camOn, screenSharing: false });
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = displayStream.getVideoTracks()[0];
      screenTrackRef.current = track;
      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(track);
      }
      track.onended = () => {
        screenTrackRef.current = null;
        setScreenSharing(false);
        socket?.emit('call:media-state', { roomId, micOn, camOn, screenSharing: false });
      };
      setScreenSharing(true);
      socket?.emit('call:media-state', { roomId, micOn, camOn, screenSharing: true });
    } catch {
      setCallError('Screen sharing was cancelled or blocked by your browser.');
    }
  };

  const activeCallPeers = participants.filter((p) => p.inCall && p.userId !== myUserId);

  return (
    <div className="rounded-2xl border border-[#272733] bg-[#111116] overflow-hidden">
      {/* Header / Control Strip */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand call strip' : 'Collapse call strip'}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
          >
            {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">
              {participants.length} {participants.length === 1 ? 'viewer' : 'viewers'} in room
              {inCall ? ' · In call' : ''}
            </p>
            <p className="text-[11px] text-zinc-500">
              {livekitConfigured ? 'LiveKit SFU ready' : 'Peer-to-peer WebRTC voice and video'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!inCall ? (
            <button
              onClick={handleJoinCall}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Join call
            </button>
          ) : (
            <>
              <button
                onClick={handleToggleMic}
                disabled={!allowMic}
                title={micOn ? 'Mute microphone' : 'Unmute microphone'}
                className={`p-2 rounded-lg border transition-colors ${
                  micOn
                    ? 'bg-[#181820] border-[#272733] text-white hover:bg-[#21212b]'
                    : 'bg-red-500/15 border-red-500/30 text-red-300'
                }`}
              >
                {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
              <button
                onClick={handleToggleCam}
                disabled={!allowCamera}
                title={camOn ? 'Turn camera off' : 'Turn camera on'}
                className={`p-2 rounded-lg border transition-colors ${
                  camOn
                    ? 'bg-[#181820] border-[#272733] text-white hover:bg-[#21212b]'
                    : 'bg-red-500/15 border-red-500/30 text-red-300'
                }`}
              >
                {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setSpeakerMuted((m) => !m)}
                title={speakerMuted ? 'Unmute speakers' : 'Mute speakers'}
                className={`p-2 rounded-lg border transition-colors ${
                  !speakerMuted
                    ? 'bg-[#181820] border-[#272733] text-white hover:bg-[#21212b]'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                }`}
              >
                {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
              </button>
              <button
                onClick={handleToggleScreenShare}
                title={screenSharing ? 'Stop sharing screen' : 'Share screen'}
                className={`p-2 rounded-lg border transition-colors ${
                  screenSharing
                    ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                    : 'bg-[#181820] border-[#272733] text-white hover:bg-[#21212b]'
                }`}
              >
                {screenSharing ? <MonitorOff className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
              </button>
              <button
                onClick={handleLeaveCall}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                Leave
              </button>
            </>
          )}

          <button
            onClick={onOpenInvite}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-xs font-medium text-white transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5 text-blue-400" />
            Invite
          </button>
        </div>
      </div>

      {callError && (
        <div className="mx-4 mb-3 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>{callError}</span>
          <button onClick={() => setCallError(null)} className="opacity-75 hover:opacity-100 shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Participant Video Tiles */}
      {!collapsed && (
        <div className="px-4 pb-4 flex items-center gap-3 overflow-x-auto">
          {inCall && (
            <StreamTile
              stream={localVideoElRef.current}
              name={myUsername}
              avatarUrl={myAvatar}
              isLocal
              micOn={micOn}
              camOn={camOn || screenSharing}
              isSpeaking={speakingIds.has('local') && micOn}
            />
          )}

          {activeCallPeers.map((peer) => {
            const match = remoteStreams.find((r) => r.socketId === peer.socketId);
            return (
              <StreamTile
                key={peer.socketId || peer.userId}
                stream={match?.stream || null}
                name={peer.username}
                avatarUrl={peer.avatarUrl}
                micOn={peer.micOn}
                camOn={peer.camOn || peer.screenSharing}
                mutedOutput={speakerMuted}
                isSpeaking={Boolean(peer.socketId && speakingIds.has(peer.socketId))}
              />
            );
          })}

          {!inCall && activeCallPeers.length === 0 && (
            <div className="flex items-center gap-2.5 py-2 overflow-x-auto">
              {participants.map((p) => (
                <div
                  key={p.socketId || p.userId}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#181820] border border-[#272733] shrink-0"
                >
                  <Avatar name={p.username} src={p.avatarUrl} size="xs" />
                  <span className="text-xs font-medium text-zinc-200 max-w-[110px] truncate">{p.username}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
