import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Film,
  Loader2,
  LogOut,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
  ArrowRight,
  MailCheck,
  DoorOpen,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  createWatchRoom,
  fetchFriendships,
  fetchIncomingInvites,
  fetchRecentRooms,
  removeFriendship,
  respondFriendRequest,
  searchPublicProfiles,
  sendFriendRequest,
  updateInviteStatus,
} from '../lib/firestoreService';
import { CURATED_VIDEOS } from '../lib/catalog';
import { parseRoomInput } from '../lib/validation';
import { Friendship, PublicProfile, RecentRoom, RoomInvite } from '../types/watchtogether';
import { Avatar } from './Avatar';

interface DashboardPageProps {
  initialModal?: 'create' | 'join' | null;
  onEnterRoom: (roomId: string, inviteCode?: string) => void;
  onGoHome: () => void;
}

export function DashboardPage({ initialModal = null, onEnterRoom, onGoHome }: DashboardPageProps) {
  const {
    profile,
    getIdToken,
    logout,
    updateUserProfile,
    resendVerificationEmail,
    refreshVerificationStatus,
  } = useAuth();

  const [recentRooms, setRecentRooms] = useState<RecentRoom[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [invites, setInvites] = useState<RoomInvite[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Modals
  const [showCreate, setShowCreate] = useState(initialModal === 'create');
  const [showJoin, setShowJoin] = useState(initialModal === 'join');
  const [showProfile, setShowProfile] = useState(false);

  // Create room form
  const [roomName, setRoomName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [maxParticipants, setMaxParticipants] = useState(12);
  const [allowControls, setAllowControls] = useState(false);
  const [allowChat, setAllowChat] = useState(true);
  const [allowCamera, setAllowCamera] = useState(true);
  const [allowMic, setAllowMic] = useState(true);
  const [selectedVideoId, setSelectedVideoId] = useState(CURATED_VIDEOS[0].id);
  const [creating, setCreating] = useState(false);

  // Join room form
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState('');

  // Profile form
  const [editUsername, setEditUsername] = useState(profile?.username || '');
  const [editBio, setEditBio] = useState(profile?.bio || '');
  const [editAvatar, setEditAvatar] = useState(profile?.avatarUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Friends search
  const [friendTab, setFriendTab] = useState<'friends' | 'requests' | 'find'>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!profile) return;
    setLoadingData(true);
    try {
      const [roomsData, friendsData, invitesData] = await Promise.all([
        fetchRecentRooms(profile.uid),
        fetchFriendships(profile.uid),
        fetchIncomingInvites(profile.uid),
      ]);
      setRecentRooms(roomsData);
      setFriendships(friendsData);
      setInvites(invitesData);
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoadingData(false);
    }
  }, [profile]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (profile) {
      setEditUsername(profile.username);
      setEditBio(profile.bio);
      setEditAvatar(profile.avatarUrl);
    }
  }, [profile]);

  useEffect(() => {
    if (initialModal === 'create') setShowCreate(true);
    if (initialModal === 'join') setShowJoin(true);
  }, [initialModal]);

  const handleSearchUsers = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!profile) return;
    setSearching(true);
    try {
      const results = await searchPublicProfiles(searchQuery, profile.uid);
      setSearchResults(results);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Unable to search users.' });
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (friendTab === 'find' && profile && searchResults.length === 0) {
      handleSearchUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friendTab]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!profile.emailVerified) {
      setBanner({
        type: 'error',
        text: 'Please verify your email address before creating a watch room.',
      });
      setShowCreate(false);
      return;
    }
    setCreating(true);
    setBanner(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication session expired. Please sign in again.');
      const room = await createWatchRoom(profile, token, {
        roomName: roomName.trim() || `${profile.username}'s Movie Night`,
        password: roomPassword,
        maxParticipants,
        allowParticipantControls: allowControls,
        allowChat,
        allowCamera,
        allowMic,
        videoId: selectedVideoId,
      });
      setShowCreate(false);
      setRoomName('');
      setRoomPassword('');
      onEnterRoom(room.roomId, room.inviteCode);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not create room.' });
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    const parsed = parseRoomInput(joinInput);
    if (!parsed) {
      setJoinError('Enter a valid Room ID (like WT-ABCD-1234) or a full WatchTogether invite link.');
      return;
    }
    setShowJoin(false);
    setJoinInput('');
    onEnterRoom(parsed.roomId, parsed.inviteCode);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateUserProfile({
        username: editUsername,
        bio: editBio,
        avatarUrl: editAvatar,
      });
      setShowProfile(false);
      setBanner({ type: 'success', text: 'Profile updated.' });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const copyRoomId = (roomId: string) => {
    navigator.clipboard?.writeText(roomId).catch(() => {});
    setCopiedId(roomId);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const acceptedFriends = friendships.filter((f) => f.status === 'accepted');
  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.receiverId === profile?.uid
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requesterId === profile?.uid
  );

  const relationFor = (otherUid: string): Friendship | undefined =>
    friendships.find((f) => f.participants.includes(otherUid));

  const handleAddFriend = async (target: PublicProfile) => {
    if (!profile) return;
    try {
      await sendFriendRequest(profile, target);
      setBanner({ type: 'success', text: `Friend request sent to ${target.username}.` });
      await loadDashboard();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not send request.' });
    }
  };

  const handleRespond = async (pairId: string, status: 'accepted' | 'rejected') => {
    try {
      await respondFriendRequest(pairId, status);
      await loadDashboard();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not update request.' });
    }
  };

  const handleRemoveFriend = async (pairId: string) => {
    try {
      await removeFriendship(pairId);
      await loadDashboard();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not remove friend.' });
    }
  };

  const handleAcceptInvite = async (inv: RoomInvite) => {
    await updateInviteStatus(inv.id, 'accepted').catch(() => {});
    onEnterRoom(inv.roomId, inv.inviteCode);
  };

  const handleDismissInvite = async (inv: RoomInvite) => {
    await updateInviteStatus(inv.id, 'dismissed').catch(() => {});
    setInvites((prev) => prev.filter((item) => item.id !== inv.id));
  };

  if (!profile) return null;

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] flex flex-col">
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#272733] bg-[#09090b]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button
            onClick={onGoHome}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-[var(--font-display)]"
          >
            WatchTogether
          </button>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setShowProfile(true)}
              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
              aria-label="Profile settings"
            >
              <Avatar name={profile.username} src={profile.avatarUrl} size="sm" />
              <span className="hidden sm:inline text-sm font-medium text-zinc-200 max-w-[140px] truncate">
                {profile.username}
              </span>
              <Settings className="w-4 h-4 text-zinc-400" />
            </button>
            <button
              onClick={() => logout()}
              aria-label="Sign out"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 space-y-8">
        {/* Email verification notice if unverified */}
        {!profile.emailVerified && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-sm text-amber-100">
            <div className="flex items-start gap-3">
              <MailCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Verify your email to unlock rooms and friends</p>
                <p className="text-xs text-amber-200/80 mt-0.5">
                  We sent a confirmation link to {profile.email}. Click it, then refresh below.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={async () => {
                  try {
                    await resendVerificationEmail();
                    setBanner({ type: 'success', text: 'Verification email resent.' });
                  } catch (err) {
                    setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Failed to resend email.' });
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium whitespace-nowrap"
              >
                Resend
              </button>
              <button
                onClick={async () => {
                  const ok = await refreshVerificationStatus();
                  if (ok) {
                    setBanner({ type: 'success', text: 'Email verified! Loading your workspace.' });
                    loadDashboard();
                  } else {
                    setBanner({ type: 'error', text: 'Not verified yet. Please click the link in your inbox first.' });
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 hover:bg-amber-400 text-xs font-semibold whitespace-nowrap"
              >
                I verified
              </button>
            </div>
          </div>
        )}

        {banner && (
          <div
            className={`flex items-center justify-between gap-4 px-4 py-3 rounded-xl border text-sm ${
              banner.type === 'error'
                ? 'bg-red-500/10 border-red-500/25 text-red-200'
                : 'bg-blue-500/10 border-blue-500/25 text-blue-200'
            }`}
          >
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="text-xs opacity-75 hover:opacity-100 shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Welcome & Quick Actions */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[#272733]">
          <div>
            <p className="text-sm text-zinc-400">Welcome back</p>
            <h1 className="text-3xl font-bold text-white tracking-tight mt-1">{profile.username}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Watch Room
            </button>
            <button
              onClick={() => setShowJoin(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-zinc-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <DoorOpen className="w-4 h-4" />
              Join Existing Room
            </button>
          </div>
        </section>

        {/* Incoming Room Invitations */}
        {invites.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-white">Room invitations</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {invites.map((inv) => (
                <div
                  key={inv.id}
                  className="p-5 rounded-xl border border-violet-500/30 bg-violet-600/10 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{inv.roomName}</p>
                    <p className="text-xs text-zinc-300 mt-0.5 truncate">
                      Invited by {inv.senderName} · <span className="font-mono">{inv.roomId}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleAcceptInvite(inv)}
                      className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                    >
                      Join
                    </button>
                    <button
                      onClick={() => handleDismissInvite(inv)}
                      className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                      aria-label="Dismiss invite"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Main Workspace Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Recently Joined Rooms */}
          <section className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Recently joined rooms</h2>
              <span className="text-xs text-zinc-500 tabular-nums">{recentRooms.length} saved</span>
            </div>

            {loadingData ? (
              <div className="space-y-3">
                {[1, 2, 3].map((k) => (
                  <div key={k} className="h-20 rounded-xl bg-[#111116] border border-[#272733] animate-pulse" />
                ))}
              </div>
            ) : recentRooms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#272733] bg-[#111116] p-10 text-center">
                <Film className="w-8 h-8 text-zinc-500 mx-auto mb-3" />
                <p className="text-sm font-medium text-zinc-200">No watch rooms yet</p>
                <p className="text-xs text-zinc-400 mt-1 mb-5">
                  Create your first private screening or join a friend using their room ID.
                </p>
                <button
                  onClick={() => setShowCreate(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Watch Room
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#272733] rounded-xl border border-[#272733] bg-[#111116] overflow-hidden">
                {recentRooms.map((room) => (
                  <div
                    key={room.roomId}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-sm font-semibold text-white truncate">{room.roomName}</h3>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{room.videoTitle || 'Ready to play'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{room.role}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{room.roomId}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => copyRoomId(room.roomId)}
                        className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                        title="Copy Room ID"
                        aria-label={`Copy room ID ${room.roomId}`}
                      >
                        {copiedId === room.roomId ? (
                          <Check className="w-4 h-4 text-blue-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={() => onEnterRoom(room.roomId)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#181820] hover:bg-violet-600 border border-[#272733] hover:border-violet-500 text-xs font-medium text-white transition-colors"
                      >
                        Rejoin
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Friends Panel */}
          <section className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Friends</h2>
              <div className="flex items-center gap-1 p-1 bg-[#111116] border border-[#272733] rounded-lg">
                {(
                  [
                    ['friends', `List (${acceptedFriends.length})`],
                    ['requests', `Requests (${incomingRequests.length})`],
                    ['find', 'Find'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setFriendTab(key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                      friendTab === key
                        ? 'bg-[#21212b] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#272733] bg-[#111116] p-4 min-h-[280px] flex flex-col">
              {friendTab === 'friends' && (
                <>
                  {acceptedFriends.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
                      <Users className="w-7 h-7 text-zinc-500 mb-2.5" />
                      <p className="text-sm text-zinc-200 font-medium">No friends added yet</p>
                      <p className="text-xs text-zinc-400 mt-1 mb-4">
                        Search for registered viewers to send friend requests.
                      </p>
                      <button
                        onClick={() => setFriendTab('find')}
                        className="text-xs font-medium text-violet-400 hover:text-violet-300"
                      >
                        Find friends
                      </button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#272733]">
                      {acceptedFriends.map((f) => {
                        const isRequester = f.requesterId === profile.uid;
                        const name = isRequester ? f.receiverName : f.requesterName;
                        const avatar = isRequester ? f.receiverAvatar : f.requesterAvatar;
                        return (
                          <li key={f.id} className="py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar name={name} src={avatar} size="sm" />
                              <span className="text-sm font-medium text-zinc-100 truncate">{name}</span>
                            </div>
                            <button
                              onClick={() => handleRemoveFriend(f.id)}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              aria-label={`Remove ${name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}

              {friendTab === 'requests' && (
                <div className="space-y-4">
                  {incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
                    <div className="py-10 text-center">
                      <Clock className="w-7 h-7 text-zinc-500 mx-auto mb-2.5" />
                      <p className="text-sm text-zinc-300">No pending requests</p>
                    </div>
                  ) : (
                    <>
                      {incomingRequests.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-3 py-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar name={f.requesterName} src={f.requesterAvatar} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">{f.requesterName}</p>
                              <p className="text-xs text-zinc-500">Incoming request</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleRespond(f.id, 'accepted')}
                              className="px-2.5 py-1.5 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                            >
                              Accept
                            </button>
                            <button
                              onClick={() => handleRespond(f.id, 'rejected')}
                              className="px-2.5 py-1.5 rounded-md bg-[#181820] hover:bg-[#21212b] text-zinc-300 text-xs"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                      {outgoingRequests.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-3 py-2 opacity-80">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar name={f.receiverName} src={f.receiverAvatar} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-zinc-200 truncate">{f.receiverName}</p>
                              <p className="text-xs text-zinc-500">Pending acceptance</p>
                            </div>
                          </div>
                          <button
                            onClick={() => handleRemoveFriend(f.id)}
                            className="text-xs text-zinc-400 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {friendTab === 'find' && (
                <div className="space-y-4">
                  <form onSubmit={handleSearchUsers} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by username..."
                        className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#181820] border border-[#272733] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searching}
                      className="px-3.5 h-9 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium shrink-0"
                    >
                      Search
                    </button>
                  </form>

                  {searching ? (
                    <div className="py-8 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
                    </div>
                  ) : searchResults.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-6">
                      No other matching users found yet. Invite friends to sign up!
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#272733]">
                      {searchResults.map((u) => {
                        const rel = relationFor(u.uid);
                        return (
                          <li key={u.uid} className="py-2.5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar name={u.username} src={u.avatarUrl} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">{u.username}</p>
                                {u.bio && <p className="text-xs text-zinc-500 truncate">{u.bio}</p>}
                              </div>
                            </div>
                            {rel ? (
                              <span className="text-xs text-zinc-400 capitalize shrink-0">{rel.status}</span>
                            ) : (
                              <button
                                onClick={() => handleAddFriend(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#181820] hover:bg-violet-600 border border-[#272733] text-xs font-medium text-white transition-colors shrink-0"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                Add
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Create Watch Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-[#111116] border border-[#272733] rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold text-white">Create Watch Room</h2>
              <button onClick={() => setShowCreate(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateRoom} className="space-y-4">
              <div>
                <label htmlFor="room-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Room name
                </label>
                <input
                  id="room-name"
                  type="text"
                  maxLength={100}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={`${profile.username}'s Movie Night`}
                  className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </div>

              <div>
                <label htmlFor="room-video" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Starting video
                </label>
                <select
                  id="room-video"
                  value={selectedVideoId}
                  onChange={(e) => setSelectedVideoId(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white focus:outline-none focus:border-violet-500"
                >
                  {CURATED_VIDEOS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} ({v.durationLabel}) — {v.genre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="room-password" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Room password (optional)
                  </label>
                  <input
                    id="room-password"
                    type="password"
                    maxLength={64}
                    value={roomPassword}
                    onChange={(e) => setRoomPassword(e.target.value)}
                    placeholder="Leave blank for link-only"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label htmlFor="room-max" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Max participants
                  </label>
                  <input
                    id="room-max"
                    type="number"
                    min={2}
                    max={50}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                    className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div className="pt-2 space-y-2.5 border-t border-[#272733]">
                {[
                  ['Allow participants to control playback', allowControls, setAllowControls],
                  ['Allow room chat', allowChat, setAllowChat],
                  ['Allow cameras in call', allowCamera, setAllowCamera],
                  ['Allow microphones in call', allowMic, setAllowMic],
                ].map(([label, checked, setter]) => (
                  <label key={label as string} className="flex items-center justify-between gap-4 cursor-pointer py-1">
                    <span className="text-sm text-zinc-300">{label as string}</span>
                    <input
                      type="checkbox"
                      checked={checked as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="w-4 h-4 accent-violet-600 rounded"
                    />
                  </label>
                ))}
              </div>

              <div className="pt-3 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2.5 rounded-lg bg-[#181820] hover:bg-[#21212b] text-sm text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  Create & Enter Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join Room Modal */}
      {showJoin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-[#111116] border border-[#272733] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-white">Join a Room</h2>
              <button onClick={() => setShowJoin(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-zinc-400 mb-5">
              Paste a WatchTogether invitation link or enter the Room ID shared by your host.
            </p>
            <form onSubmit={handleJoinSubmit} className="space-y-4">
              <div>
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="WT-XXXX-XXXX or invite URL"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-violet-500"
                  required
                />
                {joinError && <p className="text-xs text-red-400 mt-1.5">{joinError}</p>}
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowJoin(false)}
                  className="px-4 py-2.5 rounded-lg bg-[#181820] hover:bg-[#21212b] text-sm text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
                >
                  Join Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Settings Modal */}
      {showProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-[#111116] border border-[#272733] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold text-white">Profile settings</h2>
              <button onClick={() => setShowProfile(false)} className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center gap-4 pb-2">
                <Avatar name={editUsername || profile.username} src={editAvatar} size="xl" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{profile.email}</p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {profile.emailVerified ? 'Verified account' : 'Email verification pending'}
                  </p>
                </div>
              </div>
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Display name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  maxLength={50}
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white focus:outline-none focus:border-violet-500"
                  required
                />
              </div>
              <div>
                <label htmlFor="prof-avatar" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Avatar URL (optional)
                </label>
                <input
                  id="prof-avatar"
                  type="url"
                  maxLength={500}
                  value={editAvatar}
                  onChange={(e) => setEditAvatar(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-11 px-3.5 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label htmlFor="prof-bio" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Short bio
                </label>
                <textarea
                  id="prof-bio"
                  rows={2}
                  maxLength={240}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Sci-fi lover and weekend movie host"
                  className="w-full p-3 rounded-lg bg-[#181820] border border-[#272733] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 resize-none"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowProfile(false)}
                  className="px-4 py-2.5 rounded-lg bg-[#181820] hover:bg-[#21212b] text-sm text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
