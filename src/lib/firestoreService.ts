import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { apiUrl } from './config';
import {
  ChatMessage,
  Friendship,
  PublicProfile,
  RecentRoom,
  RoomInvite,
  RoomParticipant,
  RoomRole,
  UserProfile,
  WatchRoom,
} from '../types/watchtogether';
import {
  friendshipPairId,
  generateInviteCode,
  generateRoomId,
  isSafeHttpUrl,
  MAX_BIO_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_ROOM_NAME_LENGTH,
  MAX_USERNAME_LENGTH,
  MAX_VIDEO_TITLE_LENGTH,
  sanitizeText,
} from './validation';
import { CURATED_VIDEOS } from './catalog';

export async function ensureUserProfiles(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const email = (user.email || '').trim().slice(0, 254);
  const defaultName = sanitizeText(user.displayName || email.split('@')[0] || 'Viewer', MAX_USERNAME_LENGTH) || 'Viewer';
  const defaultAvatar = isSafeHttpUrl(user.photoURL || '') ? (user.photoURL || '').slice(0, 500) : '';

  const privateRef = doc(db, 'users', user.uid);
  const publicRef = doc(db, 'publicProfiles', user.uid);

  try {
    const snap = await getDoc(privateRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        email: data.email || email,
        username: data.username || defaultName,
        avatarUrl: data.avatarUrl || '',
        bio: data.bio || '',
        emailVerified: user.emailVerified,
      };
    }
  } catch (err) {
    // Allow fallback when creating fresh profile
    console.warn('Reading profile before init:', err);
  }

  // Only write if email is verified (rules enforce email_verified == true)
  if (user.emailVerified && email) {
    try {
      const batch = writeBatch(db);
      batch.set(privateRef, {
        uid: user.uid,
        email,
        username: defaultName,
        avatarUrl: defaultAvatar,
        bio: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(publicRef, {
        uid: user.uid,
        username: defaultName,
        usernameLower: defaultName.toLowerCase(),
        avatarUrl: defaultAvatar,
        bio: '',
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }
  }

  return {
    uid: user.uid,
    email,
    username: defaultName,
    avatarUrl: defaultAvatar,
    bio: '',
    emailVerified: user.emailVerified,
  };
}

export async function saveUserProfile(
  uid: string,
  updates: { username: string; avatarUrl: string; bio: string }
): Promise<{ username: string; avatarUrl: string; bio: string }> {
  const username = sanitizeText(updates.username, MAX_USERNAME_LENGTH) || 'Viewer';
  const avatarUrl = updates.avatarUrl.trim().slice(0, 500);
  if (!isSafeHttpUrl(avatarUrl)) {
    throw new Error('Avatar URL must start with http:// or https://');
  }
  const bio = sanitizeText(updates.bio, MAX_BIO_LENGTH);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      username,
      avatarUrl,
      bio,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicProfiles', uid), {
      username,
      usernameLower: username.toLowerCase(),
      avatarUrl,
      bio,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { username, avatarUrl, bio };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function fetchRecentRooms(uid: string): Promise<RecentRoom[]> {
  const path = `users/${uid}/recentRooms`;
  try {
    const q = query(collection(db, path), orderBy('lastJoinedAt', 'desc'), limit(12));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as RecentRoom);
  } catch (err) {
    // Fallback without orderBy in case index isn't ready
    try {
      const snap = await getDocs(query(collection(db, path), limit(12)));
      return snap.docs.map((d) => d.data() as RecentRoom);
    } catch {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }
}

export async function recordRecentRoom(uid: string, entry: Omit<RecentRoom, 'lastJoinedAt'>): Promise<void> {
  const path = `users/${uid}/recentRooms/${entry.roomId}`;
  try {
    const ref = doc(db, 'users', uid, 'recentRooms', entry.roomId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        roomName: sanitizeText(entry.roomName, MAX_ROOM_NAME_LENGTH) || 'Watch Room',
        hostName: sanitizeText(entry.hostName, MAX_USERNAME_LENGTH) || 'Host',
        videoTitle: sanitizeText(entry.videoTitle, MAX_VIDEO_TITLE_LENGTH),
        role: entry.role,
        lastJoinedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        roomId: entry.roomId,
        roomName: sanitizeText(entry.roomName, MAX_ROOM_NAME_LENGTH) || 'Watch Room',
        hostId: entry.hostId,
        hostName: sanitizeText(entry.hostName, MAX_USERNAME_LENGTH) || 'Host',
        videoTitle: sanitizeText(entry.videoTitle, MAX_VIDEO_TITLE_LENGTH),
        role: entry.role,
        lastJoinedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createWatchRoom(
  user: UserProfile,
  idToken: string,
  options: {
    roomName: string;
    password?: string;
    maxParticipants: number;
    allowParticipantControls: boolean;
    allowChat: boolean;
    allowCamera: boolean;
    allowMic: boolean;
    videoId?: string;
  }
): Promise<WatchRoom> {
  const roomId = generateRoomId();
  const inviteCode = generateInviteCode();
  const chosenVideo = CURATED_VIDEOS.find((v) => v.id === options.videoId) || CURATED_VIDEOS[0];
  const roomName = sanitizeText(options.roomName, MAX_ROOM_NAME_LENGTH) || `${user.username}'s Movie Night`;
  const maxParticipants = Math.min(50, Math.max(2, Math.floor(options.maxParticipants || 12)));
  const isPasswordProtected = Boolean(options.password && options.password.trim().length > 0);

  const roomData: WatchRoom = {
    roomId,
    roomName,
    hostId: user.uid,
    hostName: user.username,
    roomStatus: 'active',
    isPasswordProtected,
    inviteCode,
    maxParticipants,
    allowParticipantControls: Boolean(options.allowParticipantControls),
    allowChat: Boolean(options.allowChat),
    allowCamera: Boolean(options.allowCamera),
    allowMic: Boolean(options.allowMic),
    currentVideoId: chosenVideo.id,
    currentVideoTitle: chosenVideo.title,
    currentVideoUrl: chosenVideo.videoUrl,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'rooms', roomId), {
      ...roomData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'rooms', roomId, 'participants', user.uid), {
      roomId,
      userId: user.uid,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
      role: 'host',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', user.uid, 'recentRooms', roomId), {
      roomId,
      roomName,
      hostId: user.uid,
      hostName: user.username,
      videoTitle: chosenVideo.title,
      role: 'host',
      lastJoinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}`);
  }

  // Register authoritative room state + hashed password on Express/Socket.IO server
  try {
    const res = await fetch(apiUrl('/api/rooms/register'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        roomId,
        roomName,
        inviteCode,
        password: options.password?.trim() || undefined,
        maxParticipants,
        allowParticipantControls: roomData.allowParticipantControls,
        allowChat: roomData.allowChat,
        allowCamera: roomData.allowCamera,
        allowMic: roomData.allowMic,
        videoId: chosenVideo.id,
        videoTitle: chosenVideo.title,
        videoUrl: chosenVideo.videoUrl,
      }),
    });
    if (!res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `Sync server rejected request (HTTP ${res.status}).`);
      }
      // Static-only host (e.g. GitHub Pages returns HTML 404/405 for /api/*)
      console.warn(
        `Sync server endpoint /api/rooms/register returned HTTP ${res.status} (${contentType}). Entering room without server registration.`
      );
    }
  } catch (err) {
    if (err instanceof Error && /rejected|Invalid|Authentication|host/i.test(err.message)) {
      throw err;
    }
    console.warn('Could not reach real-time sync server during room creation:', err);
  }

  return roomData;
}

export async function fetchWatchRoom(roomId: string): Promise<WatchRoom | null> {
  try {
    const snap = await getDoc(doc(db, 'rooms', roomId));
    if (!snap.exists()) return null;
    return snap.data() as WatchRoom;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `rooms/${roomId}`);
  }
}

export async function joinParticipantRecord(room: WatchRoom, user: UserProfile): Promise<RoomRole> {
  const ref = doc(db, 'rooms', room.roomId, 'participants', user.uid);
  const role: RoomRole = room.hostId === user.uid ? 'host' : 'participant';
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as RoomParticipant;
      await updateDoc(ref, {
        username: user.username,
        avatarUrl: user.avatarUrl || '',
        updatedAt: serverTimestamp(),
      });
      await recordRecentRoom(user.uid, {
        roomId: room.roomId,
        roomName: room.roomName,
        hostId: room.hostId,
        hostName: room.hostName,
        videoTitle: room.currentVideoTitle,
        role: existing.role,
      });
      return existing.role;
    }

    await setDoc(ref, {
      roomId: room.roomId,
      userId: user.uid,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
      role,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordRecentRoom(user.uid, {
      roomId: room.roomId,
      roomName: room.roomName,
      hostId: room.hostId,
      hostName: room.hostName,
      videoTitle: room.currentVideoTitle,
      role,
    });
    return role;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${room.roomId}/participants/${user.uid}`);
  }
}

export async function updateRoomMetadata(
  roomId: string,
  updates: Partial<
    Pick<
      WatchRoom,
      | 'roomName'
      | 'roomStatus'
      | 'isPasswordProtected'
      | 'maxParticipants'
      | 'allowParticipantControls'
      | 'allowChat'
      | 'allowCamera'
      | 'allowMic'
      | 'currentVideoId'
      | 'currentVideoTitle'
      | 'currentVideoUrl'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function updateParticipantRoleInDb(
  roomId: string,
  targetUserId: string,
  role: 'co-host' | 'participant'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'participants', targetUserId), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}/participants/${targetUserId}`);
  }
}

export async function fetchRoomMessages(roomId: string): Promise<ChatMessage[]> {
  const path = `rooms/${roomId}/messages`;
  try {
    const q = query(collection(db, path), where('roomId', '==', roomId), orderBy('createdAt', 'asc'), limit(80));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
      return {
        id: data.id,
        roomId: data.roomId,
        senderId: data.senderId,
        senderName: data.senderName,
        senderAvatar: data.senderAvatar || '',
        content: data.content,
        createdAtMs: ts,
        reactions: {},
      };
    });
  } catch {
    // Fallback if composite index hasn't built yet
    try {
      const q = query(collection(db, path), where('roomId', '==', roomId), limit(80));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
          return {
            id: data.id,
            roomId: data.roomId,
            senderId: data.senderId,
            senderName: data.senderName,
            senderAvatar: data.senderAvatar || '',
            content: data.content,
            createdAtMs: ts,
            reactions: {},
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
    } catch (err) {
      console.warn('Could not load message history:', err);
      return [];
    }
  }
}

export async function persistChatMessage(msg: {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
}): Promise<void> {
  const content = msg.content.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!content) return;
  try {
    await setDoc(doc(db, 'rooms', msg.roomId, 'messages', msg.id), {
      id: msg.id,
      roomId: msg.roomId,
      senderId: msg.senderId,
      senderName: sanitizeText(msg.senderName, MAX_USERNAME_LENGTH) || 'Viewer',
      senderAvatar: isSafeHttpUrl(msg.senderAvatar) ? msg.senderAvatar.slice(0, 500) : '',
      content,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Message persisted in live room only:', err);
  }
}

// --- Friends & Invitations ---
export async function searchPublicProfiles(searchTerm: string, currentUid: string): Promise<PublicProfile[]> {
  const term = searchTerm.trim().toLowerCase();
  const path = 'publicProfiles';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PublicProfile)
      .filter((p) => p.uid !== currentUid && (!term || p.usernameLower.includes(term)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchFriendships(uid: string): Promise<Friendship[]> {
  const path = 'friendships';
  try {
    const q = query(collection(db, path), where('participants', 'array-contains', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Friendship);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function sendFriendRequest(me: UserProfile, target: PublicProfile): Promise<void> {
  const pairId = friendshipPairId(me.uid, target.uid);
  const path = `friendships/${pairId}`;
  try {
    await setDoc(doc(db, 'friendships', pairId), {
      id: pairId,
      requesterId: me.uid,
      receiverId: target.uid,
      requesterName: me.username,
      receiverName: target.username,
      requesterAvatar: me.avatarUrl || '',
      receiverAvatar: target.avatarUrl || '',
      participants: [me.uid, target.uid].sort(),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function respondFriendRequest(pairId: string, status: 'accepted' | 'rejected'): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await updateDoc(doc(db, 'friendships', pairId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeFriendship(pairId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendships/${pairId}`);
  }
}

export async function sendRoomInvite(
  me: UserProfile,
  receiverId: string,
  room: Pick<WatchRoom, 'roomId' | 'roomName' | 'inviteCode'>
): Promise<void> {
  const inviteId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(doc(db, 'roomInvites', inviteId), {
      id: inviteId,
      roomId: room.roomId,
      roomName: sanitizeText(room.roomName, MAX_ROOM_NAME_LENGTH),
      inviteCode: room.inviteCode,
      senderId: me.uid,
      senderName: me.username,
      receiverId,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `roomInvites/${inviteId}`);
  }
}

export async function fetchIncomingInvites(uid: string): Promise<RoomInvite[]> {
  try {
    const q = query(collection(db, 'roomInvites'), where('receiverId', '==', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as RoomInvite)
      .filter((inv) => inv.status === 'pending');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'roomInvites');
  }
}

export async function updateInviteStatus(inviteId: string, status: 'accepted' | 'dismissed'): Promise<void> {
  try {
    await updateDoc(doc(db, 'roomInvites', inviteId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `roomInvites/${inviteId}`);
  }
}
