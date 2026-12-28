import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Smile, Shield, Video, VideoOff } from 'lucide-react';
import { QUICK_EMOJIS } from '../lib/catalog';
import { ChatMessage, RoomParticipant } from '../types/watchtogether';
import { Avatar } from './Avatar';

interface RoomChatPanelProps {
  messages: ChatMessage[];
  participants: RoomParticipant[];
  myUserId: string;
  isHost: boolean;
  allowChat: boolean;
  onSendMessage: (content: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onFloatReaction: (emoji: string) => void;
  onUpdateRole: (targetUserId: string, role: 'co-host' | 'participant') => void;
}

export function RoomChatPanel({
  messages,
  participants,
  myUserId,
  isHost,
  allowChat,
  onSendMessage,
  onToggleReaction,
  onFloatReaction,
  onUpdateRole,
}: RoomChatPanelProps) {
  const [tab, setTab] = useState<'chat' | 'people'>('chat');
  const [draft, setDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, tab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !allowChat) return;
    onSendMessage(text);
    setDraft('');
    setShowEmojiPicker(false);
  };

  return (
    <aside className="flex flex-col h-full min-h-[420px] lg:min-h-0 rounded-2xl border border-[#272733] bg-[#111116] overflow-hidden">
      {/* Header tabs */}
      <div className="px-4 h-12 border-b border-[#272733] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 p-0.5 bg-[#09090b] border border-[#272733] rounded-lg">
          <button
            onClick={() => setTab('chat')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'chat' ? 'bg-[#21212b] text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Chat
          </button>
          <button
            onClick={() => setTab('people')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
              tab === 'people' ? 'bg-[#21212b] text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            People ({participants.length})
          </button>
        </div>
      </div>

      {tab === 'chat' ? (
        <>
          {/* Messages list */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10">
                <p className="text-sm font-medium text-zinc-300">Room chat is ready</p>
                <p className="text-xs text-zinc-500 mt-1">Say hello before hitting play.</p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMine = msg.senderId === myUserId;
                const time = new Date(msg.createdAtMs).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const reactions = Object.entries(msg.reactions || {}).filter(([, uids]) => uids.length > 0);

                return (
                  <div key={msg.id} className="group flex items-start gap-2.5">
                    <Avatar name={msg.senderName} src={msg.senderAvatar} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className={`text-xs font-semibold truncate ${isMine ? 'text-violet-300' : 'text-zinc-200'}`}>
                          {msg.senderName}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 tabular-nums shrink-0">{time}</span>
                      </div>
                      <p className="text-sm text-zinc-200 mt-0.5 break-words leading-relaxed">{msg.content}</p>

                      {/* Existing reactions + quick react trigger */}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {reactions.map(([emoji, uids]) => {
                          const active = uids.includes(myUserId);
                          return (
                            <button
                              key={emoji}
                              onClick={() => onToggleReaction(msg.id, emoji)}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] tabular-nums transition-colors border ${
                                active
                                  ? 'bg-violet-600/25 border-violet-500/40 text-white'
                                  : 'bg-[#181820] border-[#272733] text-zinc-300 hover:border-zinc-500'
                              }`}
                            >
                              <span>{emoji}</span>
                              <span>{uids.length}</span>
                            </button>
                          );
                        })}
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                          {['😂', '❤️', '🔥'].map((e) => (
                            <button
                              key={e}
                              onClick={() => onToggleReaction(msg.id, e)}
                              className="px-1 py-0.5 rounded hover:bg-white/10 text-[11px]"
                              title={`React with ${e}`}
                            >
                              {e}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Live cinema reaction strip */}
          <div className="px-3 py-2 border-t border-[#272733]/70 flex items-center justify-between gap-1 shrink-0 bg-[#0d0d12]">
            {QUICK_EMOJIS.slice(0, 6).map((emoji) => (
              <button
                key={emoji}
                onClick={() => onFloatReaction(emoji)}
                className="flex-1 py-1 rounded-lg hover:bg-white/10 text-base transition-transform active:scale-125"
                title={`Send floating ${emoji} reaction`}
              >
                {emoji}
              </button>
            ))}
          </div>

          {/* Message input */}
          <div className="p-3 border-t border-[#272733] shrink-0">
            {showEmojiPicker && (
              <div className="mb-2 p-2 rounded-lg bg-[#181820] border border-[#272733] flex flex-wrap gap-1">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setDraft((d) => `${d}${emoji}`)}
                    className="w-8 h-8 rounded hover:bg-white/10 text-base flex items-center justify-center"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <button
                type="button"
                disabled={!allowChat}
                onClick={() => setShowEmojiPicker((s) => !s)}
                aria-label="Toggle emoji picker"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 disabled:opacity-40 shrink-0"
              >
                <Smile className="w-4 h-4" />
              </button>
              <input
                type="text"
                maxLength={1000}
                disabled={!allowChat}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={allowChat ? 'Send a message...' : 'Chat disabled by host'}
                className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!allowChat || !draft.trim()}
                aria-label="Send message"
                className="p-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40 transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {participants.map((p) => {
            const isMe = p.userId === myUserId;
            return (
              <div
                key={p.socketId || p.userId}
                className="p-3 rounded-xl bg-[#181820] border border-[#272733] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={p.username} src={p.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {p.username}
                      {isMe ? ' (You)' : ''}
                    </p>
                    <p className="text-[11px] text-zinc-400 capitalize flex items-center gap-1.5">
                      <span>{p.role}</span>
                      {p.inCall && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-400">In call</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {p.inCall && (
                    <span className="flex items-center gap-1 text-zinc-400">
                      {p.micOn ? <Mic className="w-3.5 h-3.5 text-zinc-200" /> : <MicOff className="w-3.5 h-3.5 text-red-400" />}
                      {p.camOn ? <Video className="w-3.5 h-3.5 text-zinc-200" /> : <VideoOff className="w-3.5 h-3.5 text-zinc-500" />}
                    </span>
                  )}
                  {isHost && !isMe && p.role !== 'host' && (
                    <button
                      onClick={() => onUpdateRole(p.userId, p.role === 'co-host' ? 'participant' : 'co-host')}
                      title={p.role === 'co-host' ? 'Remove co-host' : 'Promote to co-host'}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-violet-300 hover:bg-violet-500/10 transition-colors"
                    >
                      <Shield className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
