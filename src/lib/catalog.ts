import { CatalogVideo } from '../types/watchtogether';

const BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

export const HERO_CINEMA_IMAGE = `${BASE}/src/assets/images/hero_cinema_night_1798441272875.jpg`;
export const SOCIAL_LOUNGE_IMAGE = `${BASE}/src/assets/images/social_sync_lounge_1798441274107.jpg`;
export const STILL_HORIZON_IMAGE = `${BASE}/src/assets/images/cinema_still_horizon_1798441503246.jpg`;
export const STILL_NIGHTFALL_IMAGE = `${BASE}/src/assets/images/cinema_still_nightfall_1798441273664.jpg`;

/**
 * Curated legally-hosted open-source cinema streams (Blender Foundation / CC BY)
 * Users can also paste any direct HTTPS MP4/WebM link or pick a local video file.
 */
export const CURATED_VIDEOS: CatalogVideo[] = [
  {
    id: 'sintel',
    title: 'Sintel (HD Trailer)',
    director: 'Colin Levy',
    year: 2010,
    durationLabel: '0:52',
    genre: 'Fantasy Adventure',
    synopsis: 'A lonely young woman searches across harsh landscapes for a baby dragon she befriended and lost.',
    videoUrl: 'https://media.w3.org/2010/05/sintel/trailer_hd.mp4',
    posterUrl: HERO_CINEMA_IMAGE,
    license: 'Blender Open Movie · CC BY 3.0',
  },
  {
    id: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    director: 'Sacha Goedegebure',
    year: 2008,
    durationLabel: '9:56',
    genre: 'Animated Comedy',
    synopsis: 'A gentle forest giant plots clever payback against a trio of mischievous rodents.',
    videoUrl: 'https://media.w3.org/2010/05/bunny/movie.mp4',
    posterUrl: SOCIAL_LOUNGE_IMAGE,
    license: 'Blender Open Movie · CC BY 3.0',
  },
  {
    id: 'elephants-dream',
    title: 'Elephants Dream',
    director: 'Bassam Kurdali',
    year: 2006,
    durationLabel: '10:53',
    genre: 'Surrealist Sci-Fi',
    synopsis: 'Two companions navigate an enigmatic, sprawling mechanical dreamscape where reality bends to expectation.',
    videoUrl: 'https://archive.org/download/ElephantsDream/ed_1024_512kb.mp4',
    posterUrl: STILL_NIGHTFALL_IMAGE,
    license: 'Blender Open Movie · CC BY 2.5',
  },
  {
    id: 'bunny-trailer',
    title: 'Big Buck Bunny (Preview)',
    director: 'Sacha Goedegebure',
    year: 2008,
    durationLabel: '0:33',
    genre: 'Animated Short',
    synopsis: 'Quick high-speed preview clip ideal for testing room synchronization with friends.',
    videoUrl: 'https://media.w3.org/2010/05/bunny/trailer.mp4',
    posterUrl: STILL_HORIZON_IMAGE,
    license: 'Blender Open Movie · CC BY 3.0',
  },
];

export function resolveWorkingVideoUrl(videoId?: string, videoUrl?: string): string {
  if (!videoUrl) return '';
  if (videoUrl.includes('commondatastorage.googleapis.com/gtv-videos-bucket/sample/')) {
    const match = CURATED_VIDEOS.find((v) => v.id === videoId);
    return match ? match.videoUrl : CURATED_VIDEOS[0].videoUrl;
  }
  return videoUrl;
}

export const QUICK_EMOJIS = ['😂', '🔥', '❤️', '👏', '😱', '🍿', '🎉', '😢'];
