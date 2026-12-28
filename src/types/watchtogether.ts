export type RoomRole = 'host' | 'co-host' | 'participant';
export type RoomStatus = 'active' | 'closed';
export type FriendshipStatus = 'pending' | 'accepted' | 'rejected';
export type InviteStatus = 'pending' | 'accepted' | 'dismissed';

export interface UserProfile {
  uid: string;
  email: string;
  username: string;
  avatarUrl: string;
  bio: string;
  emailVerified: boolean;
}

export interface PublicProfile {
  uid: string;
  username: string;
  usernameLower: string;
  avatarUrl: string;
  bio: string;
  isPublic: boolean;
}

export interface RecentRoom {
  roomId: string;
  roomName: string;
  hostId: string;
  hostName: string;
  videoTitle: string;
  role: RoomRole;
  lastJoinedAt?: unknown;
}

export interface RoomSettings {
  maxParticipants: number;
  allowParticipantControls: boolean;
  allowChat: boolean;
  allowCamera: boolean;
  allowMic: boolean;
  isPasswordProtected: boolean;
}

export interface WatchRoom {
  roomId: string;
  roomName: string;
  hostId: string;
  hostName: string;
  roomStatus: RoomStatus;
  isPasswordProtected: boolean;
  inviteCode: string;
  maxParticipants: number;
  allowParticipantControls: boolean;
  allowChat: boolean;
  allowCamera: boolean;
  allowMic: boolean;
  currentVideoId: string;
  currentVideoTitle: string;
  currentVideoUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomParticipant {
  roomId: string;
  userId: string;
  username: string;
  avatarUrl: string;
  role: RoomRole;
  online?: boolean;
  micOn?: boolean;
  camOn?: boolean;
  screenSharing?: boolean;
  inCall?: boolean;
  socketId?: string;
}

export interface PlaybackState {
  videoId: string;
  videoTitle: string;
  videoUrl: string;
  isLocalFile?: boolean;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  updatedAt: number; // server epoch ms
  updatedBy: string;
  version: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  createdAtMs: number;
  reactions?: Record<string, string[]>;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  leftPercent: number;
}

export interface Friendship {
  id: string;
  requesterId: string;
  receiverId: string;
  requesterName: string;
  receiverName: string;
  requesterAvatar: string;
  receiverAvatar: string;
  participants: string[];
  status: FriendshipStatus;
}

export interface RoomInvite {
  id: string;
  roomId: string;
  roomName: string;
  inviteCode: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  status: InviteStatus;
}

export interface CatalogVideo {
  id: string;
  title: string;
  director: string;
  year: number;
  durationLabel: string;
  genre: string;
  synopsis: string;
  videoUrl: string;
  posterUrl: string;
  license: string;
}
