import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Captions,
  Film,
  FolderOpen,
  Link2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CURATED_VIDEOS, resolveWorkingVideoUrl } from '../lib/catalog';
import { formatTime, isSafeHttpUrl } from '../lib/validation';
import { FloatingReaction, PlaybackState } from '../types/watchtogether';

interface SyncedVideoPlayerProps {
  playback: PlaybackState;
  serverTimeOffsetMs: number;
  canControl: boolean;
  localFileUrl: string | null;
  onSelectLocalFile: (url: string | null, title: string) => void;
  onCommand: (cmd: {
    type: 'play' | 'pause' | 'seek' | 'rate' | 'video';
    currentTime?: number;
    playbackRate?: number;
    videoId?: string;
    videoTitle?: string;
    videoUrl?: string;
    isLocalFile?: boolean;
  }) => void;
  floatingReactions: FloatingReaction[];
  syncStatus: 'synced' | 'syncing' | 'reconnecting';
  onRequestSync: () => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function SyncedVideoPlayer({
  playback,
  serverTimeOffsetMs,
  canControl,
  localFileUrl,
  onSelectLocalFile,
  onCommand,
  floatingReactions,
  syncStatus,
  onRequestSync,
}: SyncedVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const isRemoteRef = useRef(false);
  const lastAppliedVersionRef = useRef<number>(0);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showPicker, setShowPicker] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [urlError, setUrlError] = useState('');
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [noVideoTrack, setNoVideoTrack] = useState(false);

  const effectiveSrc = playback.isLocalFile
    ? localFileUrl || ''
    : resolveWorkingVideoUrl(playback.videoId, playback.videoUrl);

  useEffect(() => {
    setNoVideoTrack(false);
    setMediaError(null);
  }, [effectiveSrc]);

  // Apply authoritative server playback state to <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !effectiveSrc) return;

    const nowServer = Date.now() + serverTimeOffsetMs;
    const elapsed = playback.isPlaying
      ? Math.max(0, (nowServer - playback.updatedAt) / 1000) * playback.playbackRate
      : 0;
    const targetTime = Math.max(0, playback.currentTime + elapsed);

    const drift = Math.abs(video.currentTime - targetTime);
    const isNewVersion = playback.version !== lastAppliedVersionRef.current;
    lastAppliedVersionRef.current = playback.version;

    isRemoteRef.current = true;

    if (video.playbackRate !== playback.playbackRate) {
      video.playbackRate = playback.playbackRate;
    }

    if (isNewVersion || drift > 0.85) {
      if (Number.isFinite(targetTime) && (!video.duration || targetTime <= video.duration + 0.5)) {
        try {
          video.currentTime = targetTime;
        } catch {
          // Wait for metadata
        }
      }
    }

    if (playback.isPlaying && video.paused) {
      video
        .play()
        .then(() => setAutoplayBlocked(false))
        .catch(() => setAutoplayBlocked(true));
    } else if (!playback.isPlaying && !video.paused) {
      video.pause();
    }

    const releaseTimer = setTimeout(() => {
      isRemoteRef.current = false;
    }, 250);
    return () => clearTimeout(releaseTimer);
  }, [playback, serverTimeOffsetMs, effectiveSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.volume = volume;
      v.muted = muted;
    }
  }, [volume, muted]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      if (subtitleUrl) URL.revokeObjectURL(subtitleUrl);
    };
  }, [subtitleUrl]);

  const handleTogglePlay = () => {
    const v = videoRef.current;
    if (!v || !effectiveSrc) return;
    if (autoplayBlocked && playback.isPlaying) {
      v.play()
        .then(() => setAutoplayBlocked(false))
        .catch(() => {});
      return;
    }
    if (!canControl) return;
    if (playback.isPlaying) {
      onCommand({ type: 'pause', currentTime: v.currentTime });
    } else {
      onCommand({ type: 'play', currentTime: v.currentTime });
    }
  };

  const handleSeekTo = (timeSec: number) => {
    if (!canControl || !videoRef.current) return;
    const clamped = Math.max(0, Math.min(duration || timeSec, timeSec));
    setCurrentTime(clamped);
    videoRef.current.currentTime = clamped;
    onCommand({ type: 'seek', currentTime: clamped });
  };

  const handleToggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // fullscreen unsupported in iframe
    }
  };

  const handleLoadCustomUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError('');
    const trimmed = customUrl.trim();
    if (!trimmed || !isSafeHttpUrl(trimmed)) {
      setUrlError('Enter a valid direct HTTPS video URL (MP4 or WebM).');
      return;
    }
    setMediaError(null);
    onSelectLocalFile(null, '');
    onCommand({
      type: 'video',
      videoId: `url-${Date.now().toString(36)}`,
      videoTitle: customTitle.trim().slice(0, 120) || 'Shared Stream',
      videoUrl: trimmed,
      isLocalFile: false,
    });
    setCustomUrl('');
    setCustomTitle('');
    setShowPicker(false);
  };

  const handlePickLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    setMediaError(null);
    onSelectLocalFile(objUrl, file.name);
    if (canControl) {
      onCommand({
        type: 'video',
        videoId: `local-${Date.now().toString(36)}`,
        videoTitle: file.name.slice(0, 120),
        videoUrl: '',
        isLocalFile: true,
      });
    }
    setShowPicker(false);
  };

  const handlePickSubtitle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (subtitleUrl) URL.revokeObjectURL(subtitleUrl);
    setSubtitleUrl(URL.createObjectURL(file));
    setSubtitlesEnabled(true);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Player Viewport */}
      <div
        ref={containerRef}
        onMouseMove={() => setControlsVisible(true)}
        onMouseLeave={() => {
          if (playback.isPlaying) setControlsVisible(false);
        }}
        className="relative aspect-video w-full bg-black rounded-2xl overflow-hidden border border-[#272733] select-none group"
      >
        {effectiveSrc ? (
          <video
            ref={videoRef}
            src={effectiveSrc}
            playsInline
            preload="metadata"
            crossOrigin={!playback.isLocalFile && Boolean(subtitleUrl) ? 'anonymous' : undefined}
            onClick={handleTogglePlay}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              setMediaError(null);
              const nowServer = Date.now() + serverTimeOffsetMs;
              const elapsed = playback.isPlaying
                ? Math.max(0, (nowServer - playback.updatedAt) / 1000) * playback.playbackRate
                : 0;
              const target = playback.currentTime + elapsed;
              if (Number.isFinite(target) && target > 0.5 && target < (v.duration || Infinity)) {
                v.currentTime = target;
              }
              v.playbackRate = playback.playbackRate;
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              setNoVideoTrack(v.videoWidth === 0 || v.videoHeight === 0);
            }}
            onPlaying={(e) => {
              const v = e.currentTarget;
              window.setTimeout(() => {
                if (videoRef.current === v && v.readyState >= 2) {
                  setNoVideoTrack(v.videoWidth === 0 || v.videoHeight === 0);
                }
              }, 600);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onError={() => {
              setMediaError(
                'Unable to load this video source. Verify the URL supports direct browser playback (H.264 MP4 / WebM), or switch to another video.'
              );
            }}
            className="w-full h-full object-contain cursor-pointer bg-black"
          >
            {subtitleUrl && subtitlesEnabled && (
              <track kind="subtitles" src={subtitleUrl} srcLang="en" label="Custom Subtitles" default />
            )}
          </video>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0d0d12]">
            <Film className="w-10 h-10 text-violet-400/70 mb-3" />
            <p className="text-base font-semibold text-white">
              {playback.isLocalFile ? 'Select the matching local video file' : 'No video selected'}
            </p>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-md">
              {playback.isLocalFile
                ? `The host loaded "${playback.videoTitle}". Pick the same video file on your device to watch in sync.`
                : 'Choose a film from the library, paste a direct HTTPS stream link, or pick a local file.'}
            </p>
            <label className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer transition-colors">
              <FolderOpen className="w-4 h-4" />
              Choose local video
              <input type="file" accept="video/*" onChange={handlePickLocalVideo} className="hidden" />
            </label>
          </div>
        )}

        {/* Floating Reactions Overlay */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {floatingReactions.map((r) => (
            <div
              key={r.id}
              style={{ left: `${r.leftPercent}%` }}
              className="absolute bottom-16 flex flex-col items-center animate-float-reaction"
            >
              <span className="text-3xl drop-shadow-lg">{r.emoji}</span>
              <span className="text-[10px] font-medium text-white/90 bg-black/60 px-1.5 py-0.5 rounded mt-0.5">
                {r.senderName}
              </span>
            </div>
          ))}
        </div>

        {/* Audio-only / Unsupported Video Codec Warning */}
        {noVideoTrack && !mediaError && effectiveSrc && (
          <div className="pointer-events-auto absolute inset-x-4 top-4 rounded-xl bg-black/85 border border-amber-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-left">
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-amber-200">
                  Audio is playing, but no video picture was decoded
                </p>
                <p className="text-[11px] text-zinc-300 mt-0.5 leading-relaxed">
                  Your browser cannot decode this video codec (common with MKV, HEVC/H.265, or x265 MP4 files). Use an H.264 MP4 or WebM video, or use Screen Share inside the call bar.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowPicker(true)}
              className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium shrink-0"
            >
              Switch video
            </button>
          </div>
        )}

        {/* Autoplay blocked overlay */}
        {autoplayBlocked && effectiveSrc && !mediaError && (
          <button
            onClick={() => {
              videoRef.current
                ?.play()
                .then(() => setAutoplayBlocked(false))
                .catch(() => {});
            }}
            className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 text-white"
          >
            <div className="w-14 h-14 rounded-full bg-violet-600 flex items-center justify-center shadow-lg">
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </div>
            <span className="text-sm font-medium">Click to sync and resume playback</span>
          </button>
        )}

        {/* Media error overlay */}
        {mediaError && (
          <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center p-6 text-center">
            <AlertCircle className="w-9 h-9 text-red-400 mb-3" />
            <p className="text-sm font-semibold text-white">Video playback failed</p>
            <p className="text-xs text-zinc-300 mt-1.5 max-w-md leading-relaxed">{mediaError}</p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                onClick={() => {
                  setMediaError(null);
                  videoRef.current?.load();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#181820] border border-[#272733] text-xs font-medium text-white hover:bg-[#21212b]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
              <button
                onClick={() => setShowPicker(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
              >
                Switch video
              </button>
            </div>
          </div>
        )}

        {/* Bottom Custom Control Scrim */}
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pt-10 pb-3 transition-opacity duration-200 ${
            controlsVisible || !playback.isPlaying ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Scrubber */}
          <div className="flex items-center gap-3 mb-2">
            <span className="font-mono text-[11px] text-zinc-200 tabular-nums w-10 text-right shrink-0">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Seek video timeline"
              min={0}
              max={duration || 100}
              step={0.1}
              value={Math.min(currentTime, duration || 100)}
              disabled={!canControl || !duration}
              onChange={(e) => handleSeekTo(Number(e.target.value))}
              className="wt-slider flex-1 h-1.5 rounded-full accent-violet-500 bg-white/25 disabled:cursor-not-allowed disabled:opacity-60"
            />
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums w-10 shrink-0">
              {formatTime(duration)}
            </span>
          </div>

          {/* Controls row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleTogglePlay}
                disabled={!canControl && !autoplayBlocked}
                aria-label={playback.isPlaying ? 'Pause' : 'Play'}
                className="p-2 rounded-lg text-white hover:bg-white/10 disabled:opacity-50 transition-colors"
              >
                {playback.isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current" />
                )}
              </button>

              <button
                onClick={() => handleSeekTo(currentTime - 10)}
                disabled={!canControl}
                aria-label="Seek backward 10 seconds"
                className="p-2 rounded-lg text-zinc-200 hover:bg-white/10 disabled:opacity-40 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleSeekTo(currentTime + 10)}
                disabled={!canControl}
                aria-label="Seek forward 10 seconds"
                className="p-2 rounded-lg text-zinc-200 hover:bg-white/10 disabled:opacity-40 transition-colors"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              {/* Volume */}
              <div className="hidden sm:flex items-center gap-1.5 ml-1">
                <button
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="p-2 rounded-lg text-zinc-200 hover:bg-white/10 transition-colors"
                >
                  {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && muted) setMuted(false);
                  }}
                  className="wt-slider w-20 h-1 bg-white/25 rounded-full"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Sync button */}
              <button
                onClick={onRequestSync}
                title="Re-sync playback position with server"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin text-violet-400' : syncStatus === 'reconnecting' ? 'text-amber-400' : 'text-blue-400'}`} />
                {syncStatus === 'synced' ? 'Synced' : syncStatus === 'syncing' ? 'Syncing' : 'Reconnecting'}
              </button>

              {/* Subtitles toggle */}
              <label
                title="Load VTT subtitles"
                className={`p-2 rounded-lg hover:bg-white/10 cursor-pointer transition-colors ${
                  subtitleUrl && subtitlesEnabled ? 'text-violet-400' : 'text-zinc-300'
                }`}
              >
                <Captions className="w-4 h-4" />
                <input type="file" accept=".vtt" onChange={handlePickSubtitle} className="hidden" />
              </label>

              {/* Playback speed */}
              <select
                aria-label="Playback speed"
                value={playback.playbackRate}
                disabled={!canControl}
                onChange={(e) => onCommand({ type: 'rate', playbackRate: Number(e.target.value) })}
                className="h-8 px-2 rounded-lg bg-white/10 text-xs font-mono text-white border border-white/10 focus:outline-none disabled:opacity-50"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s} className="bg-[#111116] text-white">
                    {s}x
                  </option>
                ))}
              </select>

              <button
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="p-2 rounded-lg text-zinc-200 hover:bg-white/10 transition-colors"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Movie info & source switch bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white truncate">{playback.videoTitle}</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {canControl
              ? 'You can control playback for everyone in this room.'
              : 'Synced to the host. Playback controls are restricted.'}
            {subtitleUrl && (
              <>
                {' · '}
                <button
                  onClick={() => setSubtitlesEnabled((s) => !s)}
                  className="text-violet-400 hover:text-violet-300"
                >
                  Subtitles {subtitlesEnabled ? 'on' : 'off'}
                </button>
              </>
            )}
          </p>
        </div>

        <button
          onClick={() => setShowPicker(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Film className="w-4 h-4 text-violet-400" />
          Change video
        </button>
      </div>

      {/* Video Picker Modal */}
      {showPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-[#111116] border border-[#272733] rounded-2xl p-6 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold text-white">Choose a video</h3>
              <button onClick={() => setShowPicker(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>

            {canControl && (
              <div className="mb-6">
                <p className="text-xs font-medium text-zinc-400 mb-3">Open-source cinema library</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CURATED_VIDEOS.map((vid) => (
                    <button
                      key={vid.id}
                      onClick={() => {
                        setMediaError(null);
                        onSelectLocalFile(null, '');
                        onCommand({
                          type: 'video',
                          videoId: vid.id,
                          videoTitle: vid.title,
                          videoUrl: vid.videoUrl,
                          isLocalFile: false,
                        });
                        setShowPicker(false);
                      }}
                      className={`text-left rounded-xl overflow-hidden border transition-colors ${
                        playback.videoId === vid.id
                          ? 'border-violet-500 bg-violet-600/10'
                          : 'border-[#272733] bg-[#181820] hover:border-zinc-600'
                      }`}
                    >
                      <div className="aspect-[16/9] w-full overflow-hidden bg-black">
                        <img
                          src={vid.posterUrl}
                          alt={vid.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-3">
                        <p className="text-sm font-semibold text-white">{vid.title}</p>
                        <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                          {vid.genre} · {vid.durationLabel} · {vid.year}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {canControl && (
              <form onSubmit={handleLoadCustomUrl} className="pt-5 border-t border-[#272733] space-y-3 mb-5">
                <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  Load direct HTTPS video URL (MP4 / WebM)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    maxLength={120}
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Video title"
                    className="h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                  <input
                    type="url"
                    maxLength={500}
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://example.com/movie.mp4"
                    className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#181820] border border-[#272733] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                {urlError && <p className="text-xs text-red-400">{urlError}</p>}
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
                >
                  Load stream for room
                </button>
              </form>
            )}

            <div className="pt-5 border-t border-[#272733] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-zinc-200">Watch a local video file</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Stays privately on your device; everyone picks the same file to sync timestamps.
                </p>
              </div>
              <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-xs font-medium text-white cursor-pointer shrink-0">
                <FolderOpen className="w-4 h-4 text-blue-400" />
                Pick file
                <input type="file" accept="video/*" onChange={handlePickLocalVideo} className="hidden" />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
