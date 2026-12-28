import { useState } from 'react';
import {
  ChevronDown,
  Film,
  Lock,
  MessageSquare,
  Play,
  Users,
  Video,
  ArrowRight,
  MonitorUp,
  SlidersHorizontal,
} from 'lucide-react';
import { HERO_CINEMA_IMAGE, SOCIAL_LOUNGE_IMAGE, STILL_HORIZON_IMAGE, STILL_NIGHTFALL_IMAGE } from '../lib/catalog';
import { AuthMode } from './AuthModal';

interface LandingPageProps {
  isAuthenticated: boolean;
  onOpenAuth: (mode: AuthMode) => void;
  onGoDashboard: () => void;
  onCreateRoomClick: () => void;
  onJoinRoomClick: () => void;
}

const FAQS = [
  {
    q: 'How does video synchronization stay aligned?',
    a: 'Every room maintains a single authoritative playback state on the server. Play, pause, seek, and speed commands broadcast over WebSockets with server timestamps, and periodic sync checks gently correct minor drift on normal connections.',
  },
  {
    q: 'Do my friends need to install anything to join?',
    a: 'No downloads or extensions are required. Send your room invitation link or ID and anyone with a modern browser can sign in, join the screening, chat, and hop onto the live video call.',
  },
  {
    q: 'What videos can we watch in a room?',
    a: 'Choose from our built-in open-source cinema collection (Blender Open Movies), paste any legally hosted direct HTTPS MP4 or WebM link, or select a local video file from your device with optional VTT subtitles.',
  },
  {
    q: 'How do live voice and video calls work?',
    a: 'WatchTogether uses real WebRTC peer-to-peer calling right out of the box—complete with camera and microphone toggles, active speaker detection, and screen sharing—plus optional LiveKit SFU support for larger rooms.',
  },
  {
    q: 'Can I lock a room so only invited friends can enter?',
    a: 'Yes. Hosts can protect any room with a password (verified on the server with scrypt hashing), limit the maximum participant count, toggle participant playback controls, disable chat, or close the room entirely.',
  },
];

function MediaImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-gradient-to-br from-violet-950/60 via-[#111116] to-blue-950/40 ${className || ''}`}>
        <Film className="w-10 h-10 text-violet-400/50" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LandingPage({
  isAuthenticated,
  onOpenAuth,
  onGoDashboard,
  onCreateRoomClick,
  onJoinRoomClick,
}: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [legalNotice, setLegalNotice] = useState<string | null>(null);

  return (
    <div id="home" className="min-h-screen bg-[#09090b] text-[#f4f4f5] flex flex-col">
      {/* Top Bar Contract: 3 clean single-line zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-[#272733]/80 bg-[#09090b]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#home"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-[var(--font-display)]"
          >
            WatchTogether
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            <a href="#home" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Home
            </a>
            <a href="#features" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              How it works
            </a>
            <a href="#faq" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
            {!isAuthenticated && (
              <button
                onClick={() => onOpenAuth('signin')}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
          </nav>

          <div className="shrink-0">
            {isAuthenticated ? (
              <button
                onClick={onGoDashboard}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Open Dashboard
              </button>
            ) : (
              <button
                onClick={() => onOpenAuth('signup')}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Get started
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-[#272733]/60">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-40 left-1/4 w-[680px] h-[420px] rounded-full bg-violet-700/15 blur-[130px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-10 right-0 w-[520px] h-[360px] rounded-full bg-blue-600/10 blur-[130px]"
          />

          <div className="relative max-w-7xl mx-auto px-6 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center">
              <h1
                className="font-bold tracking-tight text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.5rem, 4.4vw, 3.85rem)' }}
              >
                Movies are better together.
              </h1>
              <p className="mt-5 text-base lg:text-lg text-zinc-400 leading-relaxed max-w-lg">
                Watch, laugh, chat and connect with your friends, no matter where they are.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-3.5">
                <button
                  onClick={onCreateRoomClick}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  Create a Room
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={onJoinRoomClick}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#181820] hover:bg-[#21212b] border border-[#272733] text-zinc-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Join a Room
                </button>
              </div>

              <div className="mt-10 pt-7 border-t border-[#272733]/70 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-400">
                <span>Synchronized playback</span>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span>Live video and voice</span>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span>Private rooms</span>
              </div>
            </div>

            <div className="lg:col-span-7 flex">
              <div className="relative w-full rounded-2xl overflow-hidden border border-[#272733] bg-[#111116] min-h-[300px] lg:min-h-[430px]">
                <MediaImage
                  src={HERO_CINEMA_IMAGE}
                  alt="Dark modern home theater room with widescreen movie display"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#09090b]/85 via-transparent to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-6 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-white">Friday Night Screening</p>
                    <p className="text-xs text-zinc-300 mt-0.5 tabular-nums">
                      Tears of Steel · 04:18 / 12:14 · Host controls enabled
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-white/15 backdrop-blur-md text-white border border-white/15">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Showcase — Asymmetric Bento Grid */}
        <section id="features" className="max-w-7xl mx-auto px-6 py-20 lg:py-28">
          <div className="max-w-2xl mb-12">
            <h2 className="text-3xl lg:text-4xl font-bold text-white tracking-tight">
              Built like a cinema, powered like a hangout
            </h2>
            <p className="mt-3 text-base text-zinc-400 leading-relaxed">
              Everything you need for movie night lives in one room—no juggling browser tabs, countdowns, or separate call apps.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Large Primary Card */}
            <div className="md:col-span-2 rounded-2xl border border-[#272733] bg-[#111116] overflow-hidden flex flex-col">
              <div className="aspect-[16/9] md:aspect-[21/9] w-full overflow-hidden border-b border-[#272733]">
                <MediaImage
                  src={STILL_HORIZON_IMAGE}
                  alt="Dramatic sci-fi cinema still from a synchronized movie stream"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="text-xl font-semibold text-white">Authoritative playback sync</h3>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed max-w-xl">
                    When the host plays, pauses, seeks, or switches speed, every connected viewer updates from a single server-side clock. Periodic drift checks keep long screenings comfortably aligned over regular connections.
                  </p>
                </div>
                <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                  <span>Open-source library</span>
                  <span aria-hidden="true">·</span>
                  <span>Direct HTTPS MP4/WebM</span>
                  <span aria-hidden="true">·</span>
                  <span>Local video + VTT subtitles</span>
                </div>
              </div>
            </div>

            {/* Right Tall Card */}
            <div className="rounded-2xl border border-[#272733] bg-[#111116] p-7 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-violet-600/15 text-violet-400 flex items-center justify-center mb-5">
                  <Video className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-semibold text-white">Live video and voice</h3>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  See and hear every reaction with real WebRTC group calls, camera and mic toggles, active speaker highlights, and built-in screen sharing.
                </p>
              </div>
              <div className="mt-8 pt-5 border-t border-[#272733] flex items-center gap-3 text-xs text-zinc-400">
                <MonitorUp className="w-4 h-4 text-blue-400 shrink-0" />
                <span>Optional LiveKit SFU token support included</span>
              </div>
            </div>

            {/* Bottom Row 3 Asymmetric Cards */}
            <div className="rounded-2xl border border-[#272733] bg-[#111116] p-7">
              <div className="w-10 h-10 rounded-lg bg-blue-600/15 text-blue-400 flex items-center justify-center mb-5">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold text-white">Live chat and reactions</h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Real-time group messaging with saved history, emoji message reactions, and floating screen reactions during big plot twists.
              </p>
            </div>

            <div className="rounded-2xl border border-[#272733] bg-[#111116] p-7">
              <div className="w-10 h-10 rounded-lg bg-violet-600/15 text-violet-400 flex items-center justify-center mb-5">
                <Lock className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold text-white">Private rooms and passwords</h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Generate unique room IDs and invite links, set server-hashed room passcodes, and cap maximum seats before sending out the link.
              </p>
            </div>

            <div className="rounded-2xl border border-[#272733] bg-[#111116] p-7">
              <div className="w-10 h-10 rounded-lg bg-blue-600/15 text-blue-400 flex items-center justify-center mb-5">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold text-white">Host and co-host controls</h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Promote trusted friends to co-host, lock playback controls, toggle chat or cameras, and close rooms cleanly when credits roll.
              </p>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-y border-[#272733]/70 bg-[#0d0d12]">
          <div className="max-w-7xl mx-auto px-6 py-20 lg:py-28">
            <div className="max-w-2xl mb-14">
              <h2 className="text-3xl lg:text-4xl font-bold text-white tracking-tight">
                Start your screening in under a minute
              </h2>
              <p className="mt-3 text-base text-zinc-400">
                Simple setup for the host, instant entry for everyone else.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                {
                  num: '01',
                  title: 'Create a private room',
                  body: 'Pick a room name, set a participant limit, and optionally add a room password.',
                },
                {
                  num: '02',
                  title: 'Share your invite link',
                  body: 'Copy the unique room ID or send direct invitations straight to friends on WatchTogether.',
                },
                {
                  num: '03',
                  title: 'Load your video',
                  body: 'Select an open-source film, paste a direct HTTPS video link, or load a matching local file.',
                },
                {
                  num: '04',
                  title: 'Watch and talk live',
                  body: 'Press play to sync everyone automatically, join the voice or video call, and chat in real time.',
                },
              ].map((step) => (
                <div key={step.num} className="pt-5 border-t border-[#272733]">
                  <span className="font-mono text-sm text-violet-400 tabular-nums">{step.num}.</span>
                  <h3 className="mt-3 text-lg font-semibold text-white">{step.title}</h3>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Social Experience Section */}
        <section className="max-w-7xl mx-auto px-6 py-20 lg:py-28 grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-7 flex">
            <div className="w-full rounded-2xl overflow-hidden border border-[#272733] bg-[#111116]">
              <MediaImage
                src={SOCIAL_LOUNGE_IMAGE}
                alt="Three friends in different apartments laughing while watching a movie together"
                className="w-full h-full object-cover min-h-[300px]"
              />
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center">
            <h2 className="text-3xl lg:text-4xl font-bold text-white tracking-tight">
              Long-distance movie nights that feel close
            </h2>
            <p className="mt-4 text-base text-zinc-400 leading-relaxed">
              Add friends by username, track your recent watch rooms, and drop straight into a screening whenever someone sends an invite.
            </p>
            <div className="mt-7 space-y-4">
              <div className="flex items-start gap-3.5">
                <Users className="w-5 h-5 text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-white">Friends directory and requests</p>
                  <p className="text-sm text-zinc-400 mt-0.5">Search public profiles, accept requests, and send room invites in one click.</p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Film className="w-5 h-5 text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-white">Recent rooms saved to your account</p>
                  <p className="text-sm text-zinc-400 mt-0.5">Rejoin active series marathons without digging back through old messages.</p>
                </div>
              </div>
            </div>
            <div className="mt-9 rounded-xl border border-[#272733] bg-[#111116] overflow-hidden flex items-center gap-4 p-3">
              <div className="w-24 h-16 rounded-lg overflow-hidden shrink-0 border border-[#272733]">
                <MediaImage
                  src={STILL_NIGHTFALL_IMAGE}
                  alt="Atmospheric nocturnal film still"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">Built for real-time groups</p>
                <p className="text-xs text-zinc-400 mt-0.5">Desktop, tablet, and responsive mobile tabs included.</p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-[#272733]/70 bg-[#0d0d12]">
          <div className="max-w-4xl mx-auto px-6 py-20 lg:py-24">
            <h2 className="text-3xl font-bold text-white tracking-tight text-center mb-12">
              Frequently asked questions
            </h2>
            <div className="divide-y divide-[#272733] border-y border-[#272733]">
              {FAQS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      onClick={() => setOpenFaq(open ? null : idx)}
                      aria-expanded={open}
                      className="w-full py-5 flex items-center justify-between gap-4 text-left text-base font-medium text-white hover:text-violet-300 transition-colors"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`w-5 h-5 text-zinc-400 shrink-0 transition-transform duration-200 ${
                          open ? 'rotate-180 text-violet-400' : ''
                        }`}
                      />
                    </button>
                    {open && (
                      <p className="pb-5 text-sm text-zinc-400 leading-relaxed max-w-3xl">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#272733] bg-[#09090b]">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-zinc-200 font-[var(--font-display)]">WatchTogether</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()}</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <button onClick={() => setLegalNotice('WatchTogether connects friends for synchronized movie screenings, voice/video calls, and live chat in private rooms.')} className="hover:text-zinc-200 transition-colors">
              About
            </button>
            <button onClick={() => setLegalNotice('For questions or support, reach out to your WatchTogether administrator or review the project setup documentation.')} className="hover:text-zinc-200 transition-colors">
              Contact
            </button>
            <button onClick={() => setLegalNotice('Your email is stored privately and never exposed in public friend search. Room password hashes remain strictly on the server.')} className="hover:text-zinc-200 transition-colors">
              Privacy Policy
            </button>
            <button onClick={() => setLegalNotice('Only stream legally hosted video URLs or personal video files you have permission to share and watch.')} className="hover:text-zinc-200 transition-colors">
              Terms
            </button>
          </div>
        </div>
        {legalNotice && (
          <div className="border-t border-[#272733]/60 bg-[#111116]">
            <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-4 text-xs text-zinc-300">
              <span>{legalNotice}</span>
              <button onClick={() => setLegalNotice(null)} className="text-violet-400 hover:text-violet-300 shrink-0">
                Dismiss
              </button>
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}
