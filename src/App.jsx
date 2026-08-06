import { useEffect, useRef, useState, useCallback } from "react";
import FrameJourney from "./components/FrameJourney";
import RsvpSection from "./components/rsvp";


// Any of these count as "the visitor did something" and unlock real (unmuted) audio.
const UNLOCK_EVENTS = [
  "pointerdown",
  "touchstart",
  "keydown",
  "scroll",
  "wheel",
];

// Real project images (used across sections below) that we preload alongside
// the hero video and music, so the site is actually ready when we reveal it.
const ASSET_IMAGES = [
  "/church.webp",
  "/church1.webp",
  "/couple.webp",
  "/floral.webp",
  "/flower.webp",
  "/frame.webp",
  "/frame_186.webp",
  "/frame_d.webp",
  "/rsvp.webp",
  "/s2.webp",
  "/ss.webp",
  "/welcome.webp",
  "/welcome2.webp",
  "/welcomed.webp",
  "/contessa.webp",
];

// The frame-sequence images used by FrameJourney (page 2). Preloading these
// here — during the landing-page loading screen — means the browser already
// has them cached by the time the visitor reaches that page, instead of
// FrameJourney having to fetch them itself on first paint.
const JOURNEY_TOTAL_FRAMES = 166;
const JOURNEY_FRAME_PATH = (i) =>
  `/images/frame_${String(i + 24).padStart(2, "0")}.webp`;
const JOURNEY_FRAME_IMAGES = Array.from(
  { length: JOURNEY_TOTAL_FRAMES },
  (_, idx) => JOURNEY_FRAME_PATH(idx + 1),
);

// The "welcome" frame sequence that plays after the primary one inside
// FrameJourney. Preloaded here too, for the same reason as above.
const WELCOME_TOTAL_FRAMES = 240;
const WELCOME_FRAME_PATH = (i) =>
  `/welcome/frame_${String(i).padStart(2, "0")}.webp`;
const WELCOME_FRAME_IMAGES = Array.from(
  { length: WELCOME_TOTAL_FRAMES },
  (_, idx) => WELCOME_FRAME_PATH(idx + 1),
);

// The on-screen "Loading X%" counter always runs 0 -> 100 over exactly this
// many ms, purely for display. It is NOT tied to real asset progress.
const DISPLAY_LOAD_DURATION = 6000;
const DISPLAY_TICK_MS = 50;

// Small delay after the loader starts fading before the hero text/decor
// cascades in, so it feels like one continuous reveal.
const HERO_REVEAL_DELAY = 2500;

// How long the hero cascade itself takes to fully finish, from the moment
// it starts (ornament -> eyebrow -> names -> rule -> date). Kept in sync
// with the CSS transition-delay values below (last one is the gold rule,
// at 1.1s delay + 1s duration = 2.1s).
const HERO_CASCADE_DURATION = 2100;

// Once everything on the landing page is fully displayed, hold on it for
// this long before sliding into the next page.
const LANDING_HOLD_DURATION = 4000;

// Page indices for the horizontal track: 0 = landing, 1 = frame journey.
// RSVP is NOT part of this horizontal track — it's a separate full-screen
// overlay that slides up from the bottom of the screen (see rsvpOpen /
// .wc-rsvp-overlay below), reached once the journey sequence finishes.
const PAGE_LANDING = 0;
const PAGE_JOURNEY = 1;
const HORIZONTAL_PAGE_COUNT = 2;

// Wheel/swipe thresholds for the RSVP overlay's own back navigation
// (scrolling/swiping up while already at its very top slides it back down
// to reveal the journey page) — mirrors the thresholds FrameJourney itself
// uses for its back/forward handoffs, kept local here since this overlay
// isn't scroll-driven the way FrameJourney is.
const RSVP_BACK_WHEEL_THRESHOLD = -40;
const RSVP_BACK_TOUCH_THRESHOLD = 50;

// How long the RSVP overlay's slide-up/slide-down transition takes — kept
// in sync with the .wc-rsvp-overlay transition duration below.
const RSVP_TRANSITION_LOCK_MS = 1250;

// Gentle falling snow used as the ambient background effect across the
// landing stage.
function SnowflakeParticle() {
  const [style, setStyle] = useState({});

  useEffect(() => {
    const randomLeft = Math.random() * 100;
    const randomDelay = Math.random() * 8;
    const randomDuration = 7 + Math.random() * 7;
    const randomScale = 0.3 + Math.random() * 0.8;

    setStyle({
      left: `${randomLeft}%`,
      animationDelay: `${randomDelay}s`,
      animationDuration: `${randomDuration}s`,
      transform: `scale(${randomScale})`,
    });
  }, []);

  return (
    <svg
      className="wc-global-snowflake"
      style={style}
      viewBox="0 0 30 30"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="15" cy="15" r="4" fill="#ffffff" fillOpacity="0.85" />
    </svg>
  );
}

function SpeakerOnIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <polygon points="4 9 8 9 12 5 12 19 8 15 4 15 4 9" fill="#016390" />
      <path
        d="M15.8 8.2a5 5 0 0 1 0 7.6"
        stroke="#016390"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M18.3 5.6a9 9 0 0 1 0 12.8"
        stroke="#016390"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SpeakerOffIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <polygon points="4 9 8 9 12 5 12 19 8 15 4 15 4 9" fill="#016390" />
      <line
        x1="16.2"
        y1="9"
        x2="21.5"
        y2="15"
        stroke="#016390"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <line
        x1="21.5"
        y1="9"
        x2="16.2"
        y2="15"
        stroke="#016390"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

// Small decorative interlocking wedding rings with a flower blossom resting
// above them and thin leaf sprigs on either side — used above the hero names.
function RingsIcon() {
  return (
    <svg
      className="wc-hero__ornament"
      viewBox="0 0 64 46"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Interlocking rings */}
      <circle cx="24" cy="26" r="11" stroke="#c9a66b" strokeWidth="1.6" />
      <circle cx="40" cy="26" r="11" stroke="#c9a66b" strokeWidth="1.6" />
      {/* Flower blossom resting above the rings */}
      <g transform="translate(32,9)">
        <circle cx="0" cy="-3" r="2.1" fill="#c9a66b" fillOpacity="0.85" />
        <circle cx="2.7" cy="-1" r="2.1" fill="#c9a66b" fillOpacity="0.85" />
        <circle cx="1.7" cy="2.2" r="2.1" fill="#c9a66b" fillOpacity="0.85" />
        <circle cx="-1.7" cy="2.2" r="2.1" fill="#c9a66b" fillOpacity="0.85" />
        <circle cx="-2.7" cy="-1" r="2.1" fill="#c9a66b" fillOpacity="0.85" />
        <circle cx="0" cy="0" r="1.4" fill="#8c6a41" />
      </g>
      {/* Thin leaf sprigs either side */}
      <path
        d="M11 30 C6 32 4 36 1 37"
        stroke="#c9a66b"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <path
        d="M53 30 C58 32 60 36 63 37"
        stroke="#c9a66b"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <path
        d="M14 33 C11 34 10 36 9 38"
        stroke="#c9a66b"
        strokeWidth="0.8"
        strokeLinecap="round"
      />
      <path
        d="M50 33 C53 34 54 36 55 38"
        stroke="#c9a66b"
        strokeWidth="0.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function App() {
  const videoRef = useRef(null);
  const heroRef = useRef(null);
  const hasSlidRef = useRef(false);

  // Background music: Default state is Speaker ON (isMuted = false)
  const audioRef = useRef(null);
  const [isMuted, setIsMuted] = useState(false);

  const [isLoaded, setIsLoaded] = useState(false);
  const [loaderHidden, setLoaderHidden] = useState(false);

  // Purely cosmetic 0->100 counter driven by a 6s clock, independent of
  // real asset loading below.
  const [displayPct, setDisplayPct] = useState(0);

  // Controls the hero text/decoration entrance cascade, triggered once
  // loading is fully done.
  const [heroVisible, setHeroVisible] = useState(false);

  // Which of the 2 horizontally-tracked pages is currently showing:
  // 0 = landing, 1 = frame journey. The track's translateX is driven
  // directly off this (see .wc-track__inner style below).
  const [page, setPage] = useState(PAGE_LANDING);
  // True for the duration of a landing<->journey transition — toggles the
  // "wind blowing through" blur-clear effect on those two panels.
  const [isTransitioning, setIsTransitioning] = useState(false);

  // Whether the RSVP overlay is currently slid up into view. This is
  // separate from `page` on purpose: RSVP isn't part of the horizontal
  // landing/journey track — it's a full-screen overlay that slides up
  // from the bottom over whatever's currently showing (in practice, the
  // journey page, since that's the only place it's triggered from).
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const [rsvpTransitioning, setRsvpTransitioning] = useState(false);

  // Delays the scroll indicator appearance on the landing page
  // so it only shows when the video is nearly finished.
  const [scrollIndicatorVisible, setScrollIndicatorVisible] = useState(false);

  // Guards against overlapping triggers while the slide is mid-animation,
  // and lets a manual swipe cancel the pending auto-timer.
  const autoTimerRef = useRef(null);
  const transitionLockRef = useRef(null);
  const rsvpTransitionLockRef = useRef(null);
  const TRANSITION_LOCK_MS = 1250; // matches the .wc-track__inner transition + buffer

  const upperParticles = Array.from({ length: 25 }, (_, i) => i);

  // ---- Music: warm it up muted immediately, unlock real sound on first interaction ----
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    audio.volume = 0.5;

    const markPlaying = () => setIsMuted(false);
    const markPaused = () => setIsMuted(true);
    audio.addEventListener("playing", markPlaying);
    audio.addEventListener("pause", markPaused);

    const tryUnmutedPlay = () => {
      audio.muted = false;
      const p = audio.play();
      if (p !== undefined) p.catch(() => { });
    };

    const cleanupListeners = () => {
      UNLOCK_EVENTS.forEach((evt) => window.removeEventListener(evt, unlock));
    };

    const unlock = () => {
      tryUnmutedPlay();
      cleanupListeners();
    };

    audio.muted = true;
    audio.play().catch(() => { });
    tryUnmutedPlay();

    UNLOCK_EVENTS.forEach((evt) =>
      window.addEventListener(evt, unlock, { once: true, passive: true }),
    );

    return () => {
      cleanupListeners();
      audio.removeEventListener("playing", markPlaying);
      audio.removeEventListener("pause", markPaused);
    };
  }, []);

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (audio.paused || audio.muted) {
      audio.muted = false;
      audio.play().catch(() => { });
    } else {
      audio.muted = true;
      audio.pause();
    }
  };

  // ---- Landing video: play only AFTER everything is loaded ----
  useEffect(() => {
    if (!isLoaded) return;
    const video = videoRef.current;
    if (!video) return;
    video.muted = true; // required for reliable autoplay
    video.playbackRate = 1.7; // Speed up video
    const p = video.play();
    if (p !== undefined) p.catch(() => { });
  }, [isLoaded]);

  // ---- Landing <-> journey horizontal navigation ----
  const goToPage = useCallback((targetPage, { clearAutoTimer = false } = {}) => {
    if (transitionLockRef.current) return;
    if (clearAutoTimer && autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (targetPage !== PAGE_LANDING) hasSlidRef.current = true;

    transitionLockRef.current = true;
    setPage(targetPage);
    setIsTransitioning(true);
    setTimeout(() => {
      transitionLockRef.current = false;
      setIsTransitioning(false);
    }, TRANSITION_LOCK_MS);
  }, []);

  const slideToJourney = useCallback(
    () => goToPage(PAGE_JOURNEY, { clearAutoTimer: true }),
    [goToPage],
  );
  const slideToLanding = useCallback(() => goToPage(PAGE_LANDING), [goToPage]);

  // ---- RSVP overlay: slides up from the bottom of the screen over the
  // journey page, and back down again — independent of the horizontal
  // landing/journey track above. ----
  const setRsvpVisible = useCallback((open) => {
    if (rsvpTransitionLockRef.current) return;
    rsvpTransitionLockRef.current = true;
    setRsvpOpen(open);
    setRsvpTransitioning(true);
    setTimeout(() => {
      rsvpTransitionLockRef.current = false;
      setRsvpTransitioning(false);
    }, RSVP_TRANSITION_LOCK_MS);
  }, []);

  const openRsvp = useCallback(() => setRsvpVisible(true), [setRsvpVisible]);
  const closeRsvp = useCallback(() => setRsvpVisible(false), [setRsvpVisible]);

  // ---- Landing panel: swipe up / scroll down jumps straight to the journey page ----
  const landingTouchStartYRef = useRef(null);
  const FORWARD_WHEEL_THRESHOLD = 40;
  const FORWARD_TOUCH_THRESHOLD = 50;

  function handleLandingWheel(e) {
    if (page !== PAGE_LANDING) return;
    if (e.deltaY > FORWARD_WHEEL_THRESHOLD) slideToJourney();
  }
  function handleLandingTouchStart(e) {
    landingTouchStartYRef.current = e.touches[0].clientY;
  }
  function handleLandingTouchMove(e) {
    if (page !== PAGE_LANDING || landingTouchStartYRef.current == null) return;
    const dy = landingTouchStartYRef.current - e.touches[0].clientY;
    if (dy > FORWARD_TOUCH_THRESHOLD) {
      slideToJourney();
      landingTouchStartYRef.current = null;
    }
  }
  function handleLandingTouchEnd() {
    landingTouchStartYRef.current = null;
  }

  // ---- RSVP overlay: scroll/swipe-up-at-the-top slides it back down to
  // reveal the journey page, mirroring how FrameJourney's own
  // top-of-scroll swipe takes the visitor back to the landing page. Only
  // relevant if the overlay's content ever needs to scroll internally
  // (see .wc-rsvp-overlay's overflow-y below) — otherwise scrollTop is
  // always 0 and any upward wheel/swipe triggers it immediately. ----
  const rsvpTouchStartYRef = useRef(null);

  function handleRsvpWheel(e) {
    if (!rsvpOpen) return;
    const panel = e.currentTarget;
    if (panel.scrollTop <= 0 && e.deltaY < RSVP_BACK_WHEEL_THRESHOLD) {
      closeRsvp();
    }
  }
  function handleRsvpTouchStart(e) {
    rsvpTouchStartYRef.current = e.touches[0].clientY;
  }
  function handleRsvpTouchMove(e) {
    if (!rsvpOpen || rsvpTouchStartYRef.current == null) return;
    const panel = e.currentTarget;
    const dy = e.touches[0].clientY - rsvpTouchStartYRef.current;
    if (panel.scrollTop <= 0 && dy > RSVP_BACK_TOUCH_THRESHOLD) {
      closeRsvp();
      rsvpTouchStartYRef.current = null;
    }
  }
  function handleRsvpTouchEnd() {
    rsvpTouchStartYRef.current = null;
  }

  // ---- Real asset preloading with accurate progress and priority ----
  useEffect(() => {
    let cancelled = false;

    function loadImage(src) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = resolve;
        img.onerror = resolve;
        img.src = src;
      });
    }

    function loadMediaReady(mediaEl) {
      return new Promise((resolve) => {
        if (!mediaEl) return resolve();
        if (mediaEl.readyState >= 3) return resolve(); // HAVE_FUTURE_DATA+
        const cleanup = () => {
          mediaEl.removeEventListener("canplaythrough", onReady);
          mediaEl.removeEventListener("error", onReady);
        };
        const onReady = () => {
          cleanup();
          resolve();
        };
        mediaEl.addEventListener("canplaythrough", onReady, { once: true });
        mediaEl.addEventListener("error", onReady, { once: true });
        mediaEl.load();
      });
    }

    async function performLoading() {
      // 1. Prioritize landing page video first
      await loadMediaReady(videoRef.current);
      if (cancelled) return;

      const itemsToLoad = [
        ...ASSET_IMAGES,
        ...JOURNEY_FRAME_IMAGES,
        ...WELCOME_FRAME_IMAGES,
      ];

      const totalItems = itemsToLoad.length + 2; // +1 for video (already loaded), +1 for audio
      let loadedCount = 1; // Video is done

      const updateProgress = () => {
        if (cancelled) return;
        loadedCount++;
        const pct = Math.min(100, Math.round((loadedCount / totalItems) * 100));
        setDisplayPct(pct);
      };

      updateProgress(); // Ensure progress starts updating

      // 2. Load audio and all images in parallel
      const audioPromise = loadMediaReady(audioRef.current).then(updateProgress);
      const imgPromises = itemsToLoad.map((src) =>
        loadImage(src).then(updateProgress)
      );

      await Promise.all([audioPromise, ...imgPromises]);

      if (cancelled) return;
      setLoaderHidden(true);
      setIsLoaded(true);
    }

    performLoading();

    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Trigger the hero text/decoration cascade once loading finishes ----
  useEffect(() => {
    if (!isLoaded) return;
    const t = setTimeout(() => setHeroVisible(true), HERO_REVEAL_DELAY);
    return () => clearTimeout(t);
  }, [isLoaded]);

  // ---- Delay the scroll indicator fade-in on landing page ----
  useEffect(() => {
    if (!isLoaded) return;
    
    // If we've already left the landing page, show it immediately
    if (page !== PAGE_LANDING || rsvpOpen) {
      setScrollIndicatorVisible(true);
      return;
    }

    // Otherwise delay it on the landing page so the video nearly finishes first
    // (Video plays at 1.7x, so 3.5s is a solid delay for a ~5s video)
    const t = setTimeout(() => setScrollIndicatorVisible(true), 3500);
    return () => clearTimeout(t);
  }, [isLoaded, page, rsvpOpen]);

  // ---- Auto-slide to the journey panel has been disabled.
  // The user must scroll or swipe down to advance. ----
  useEffect(() => {
    // Timer removed.
  }, []);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Parisienne&display=swap');

        :root{
          --bg:       #c9c2ad;
          --stage-bg: #bfe3f0;
          --ivory:    #f4efe6;
          --gold:     #c9a66b;
          --grey:     #8c8579;
          --line:     rgba(244, 239, 230, 0.14);
          --serif:    'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, 'Times New Roman', serif;
          --sans:     -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif;
          --script:   'Parisienne', cursive;
        }
        *{ margin:0; padding:0; box-sizing:border-box; }
        html, body, #root{
          background:var(--stage-bg);
          overflow:hidden;
          height:100%;
          width:100%;
        }
        body{ color:var(--ivory); font-family:var(--sans); -webkit-font-smoothing:antialiased; }

        /* ---- Single-screen horizontal track: landing / journey / rsvp panels ---- */
        .wc-track{
          position: fixed;
          inset: 0;
          overflow: hidden;
        }
        .wc-track__inner{
          display: flex;
          width: ${HORIZONTAL_PAGE_COUNT * 100}vw;
          height: 100%;
          transition: transform 1.15s cubic-bezier(.16,.84,.44,1);
          will-change: transform;
        }
        .wc-panel{
          width: 100vw;
          height: 100%;
          flex-shrink: 0;
          position: relative;
          overflow: hidden;
        }
        /* Blur clears on the panels while a landing<->journey slide is
           happening, giving the "wind blowing through" feel as the new
           page arrives. */
        .wc-track__inner--transitioning .wc-panel{
          animation: wc-panel-blur-clear 1.15s cubic-bezier(.16,.84,.44,1);
        }
        @keyframes wc-panel-blur-clear{
          0%{ filter: blur(16px); }
          100%{ filter: blur(0); }
        }
        @media (prefers-reduced-motion: reduce){
          .wc-track__inner{ transition: transform .4s ease; }
          .wc-track__inner--transitioning .wc-panel{ animation: none; filter: none; }
        }

        /* ---- RSVP overlay: NOT part of the horizontal track. A
           full-screen fixed layer that slides up from the bottom of the
           screen over whatever's currently showing (the journey page, in
           practice) when opened, and slides back down when closed — a
           vertical transition rather than the horizontal one used between
           landing and journey. ---- */
        .wc-rsvp-overlay{
          position: fixed;
          inset: 0;
          z-index: 50;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          transform: translateY(100%);
          transition: transform 1.15s cubic-bezier(.16,.84,.44,1);
          will-change: transform;
        }
        .wc-rsvp-overlay--open{
          transform: translateY(0);
        }
        .wc-rsvp-overlay--transitioning{
          animation: wc-panel-blur-clear 1.15s cubic-bezier(.16,.84,.44,1);
        }
        @media (prefers-reduced-motion: reduce){
          .wc-rsvp-overlay{ transition: transform .4s ease; }
          .wc-rsvp-overlay--transitioning{ animation: none; filter: none; }
        }
        
        .wc-global-snow-field {
          position: absolute;
          inset: 0;
          pointer-events: none;
          z-index: 5; 
          overflow: hidden;
        }
        .wc-global-snowflake {
          position: absolute;
          top: -30px;
          width: 14px;
          height: 14px;
          opacity: 0;
          filter: blur(0.3px);
          animation: wc-global-snow-fall linear infinite;
        }
        @keyframes wc-global-snow-fall {
          0% { top: -5%; opacity: 0; transform: translateX(0); }
          10% { opacity: 0.85; }
          50% { transform: translateX(24px); }
          90% { opacity: 0.85; }
          100% { top: 105%; opacity: 0; transform: translateX(-12px); }
        }

        .wc-video-loading{
          position:fixed; inset:0; z-index:100;
          display:flex; align-items:center; justify-content:center;
          background:var(--stage-bg);
          transition: opacity .6s ease;
          pointer-events:none;
        }
        .wc-video-loading.is-hidden{ opacity:0; }
        .wc-video-loading__text{
          font-size:.72rem; letter-spacing:.25em; text-transform:uppercase;
          color:var(--ivory);
          background:rgba(0, 0, 0, 0.15);
          padding:10px 22px;
          border-radius:999px;
          backdrop-filter:blur(2px);
          z-index: 6;
        }
        
        .wc-scroll-indicator {
          position: fixed;
          right: 8px;
          bottom: 12vh;
          z-index: 60;
          display: flex;
          flex-direction: column;
          align-items: center;
          color: #016390;
          font-family: var(--sans);
          font-weight: 700;
          font-size: 0.65rem;
          pointer-events: none;
          background: transparent;
          opacity: 0;
          transition: opacity 1s ease;
        }
        .wc-scroll-indicator.is-visible {
          opacity: 1;
        }
        .wc-scroll-indicator--up {
          animation: bounce-up 2s infinite ease-in-out;
        }
        .wc-scroll-indicator--down {
          flex-direction: column-reverse;
          animation: bounce-down 2s infinite ease-in-out;
        }
        .wc-scroll-indicator__arrow {
          font-size: 1.2rem;
          line-height: 1;
        }
        .wc-scroll-indicator--up .wc-scroll-indicator__arrow {
          margin-bottom: 6px;
        }
        .wc-scroll-indicator--down .wc-scroll-indicator__arrow {
          margin-top: 6px;
        }
        .wc-scroll-indicator__text {
          writing-mode: vertical-rl;
          text-orientation: upright;
          letter-spacing: 0.2em;
        }
        @keyframes bounce-up {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        @keyframes bounce-down {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(10px); }
        }

        .wc-stage{
          position:relative; height:100%; width:100%;
          overflow:hidden; background:var(--stage-bg);
          display:flex; align-items:center; justify-content:center;
        }
        .wc-canvas{
          display:block; width:100%; height:100%;
          object-fit:cover; object-position:center center;
          background:var(--stage-bg);
        }

        /* ---- Hero text + wedding decorations, left-aligned over the video ---- */
        .wc-hero{
          position:absolute; inset:0; z-index:2;
          display:flex; align-items:center; justify-content:flex-start;
          text-align:left; padding:0 20px 0 26px; pointer-events:none;
        }
        .wc-hero__content{ position:relative; max-width:66%; }
        @media (min-width:768px){
          .wc-hero{ padding-left:64px; }
          .wc-hero__content{ max-width:420px; }
        }

        .wc-hero__ornament{
          width:52px; height:auto; margin-bottom:12px; display:block;
          opacity:0; transform:translateY(-10px) rotate(-8deg);
          transition:opacity .9s ease, transform .9s ease;
          animation: wc-ornament-sway 6s ease-in-out infinite;
          animation-play-state: paused;
        }
        .wc-hero.is-visible .wc-hero__ornament{
          opacity:1; transform:translateY(0) rotate(0deg);
          transition-delay:.15s;
          animation-play-state: running;
        }
        @keyframes wc-ornament-sway{
          0%,100%{ transform:rotate(-3deg); }
          50%{ transform:rotate(3deg); }
        }

        .wc-hero__eyebrow{
          font-size:.62rem; letter-spacing:.3em; text-transform:uppercase;
          color:var(--gold); text-shadow:0 1px 8px rgba(0,0,0,.2);
          opacity:0; transform:translateY(10px);
          transition:opacity .8s ease, transform .8s ease;
        }
        .wc-hero.is-visible .wc-hero__eyebrow{
          opacity:1; transform:translateY(0); transition-delay:.35s;
        }

        .wc-hero__names{
          margin-top:10px;
          display:flex; flex-direction:column; align-items:flex-start;
          line-height:1.05;
        }
        .wc-hero__names-line{
          font-family:var(--script); font-weight:400;
          font-size:clamp(2.4rem, 12.5vw, 4.2rem);
          color:var(--ivory);
          text-shadow:0 2px 18px rgba(0,0,0,.3);
          opacity:0; transform:translateX(-26px);
          transition:opacity .9s ease, transform .9s ease;
        }
        .wc-hero.is-visible .wc-hero__names-line--joel{ transition-delay:.5s; }
        .wc-hero.is-visible .wc-hero__names-line--jismy{ transition-delay:.9s; }
        .wc-hero.is-visible .wc-hero__names-line{
          opacity:1; transform:translateX(0);
        }

        .wc-hero__amp{
          font-family:var(--script); font-size:clamp(1.4rem, 6vw, 2rem);
          color:var(--gold); margin:0 0 2px 4px; font-weight:400;
          text-shadow:0 1px 10px rgba(0,0,0,.22);
          opacity:0; transform:translateX(-26px) scale(.92);
          transition:opacity .9s ease, transform .9s ease;
        }
        .wc-hero.is-visible .wc-hero__amp{
          opacity:1; transform:translateX(0) scale(1); transition-delay:.7s;
        }

        .wc-hero__rule{
          width:0; height:1px;
          background:linear-gradient(90deg, var(--gold), transparent);
          margin-top:18px;
          transition:width 1s ease;
        }
        .wc-hero.is-visible .wc-hero__rule{ width:84px; transition-delay:1.1s; }

        .wc-hero__date{
          margin-top:12px;
          font-family:var(--serif); font-style:italic;
          font-size:.78rem; letter-spacing:.05em; color:var(--ivory);
          text-shadow:0 1px 10px rgba(0,0,0,.25);
          opacity:0; transform:translateY(10px);
          transition:opacity .8s ease, transform .8s ease;
        }
        .wc-hero.is-visible .wc-hero__date{
          opacity:1; transform:translateY(0); transition-delay:1.25s;
        }

        .wc-hero__sparkles{ position:absolute; inset:0; pointer-events:none; }
        .wc-hero__sparkle{
          position:absolute; color:var(--gold); font-size:.85rem;
          opacity:0;
          animation: wc-sparkle-twinkle 2.6s ease-in-out infinite;
          animation-play-state: paused;
        }
        .wc-hero.is-visible .wc-hero__sparkle{ animation-play-state: running; }
        .wc-hero__sparkle--1{ top:-6%; left:96%; animation-delay:1.4s; }
        .wc-hero__sparkle--2{ top:52%; left:104%; font-size:.6rem; animation-delay:2s; }
        .wc-hero__sparkle--3{ top:92%; left:60%; font-size:.65rem; animation-delay:2.6s; }
        @keyframes wc-sparkle-twinkle{
          0%,100%{ opacity:0; transform:scale(.6) rotate(0deg); }
          50%{ opacity:.85; transform:scale(1) rotate(15deg); }
        }

        @media (prefers-reduced-motion: reduce){
          .wc-hero__ornament, .wc-hero__sparkle{ animation:none !important; }
        }

        /* ---- Transparent Sound Toggle ---- */
        .wc-sound-toggle{
          position: fixed;
          left: 16px;
          bottom: 16px;
          z-index: 1000;
          width: 32px;
          height: 32px;
          border: none;
          background: transparent;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          cursor: pointer;
          transition: transform .2s ease;
        }
        .wc-sound-toggle:hover{ transform: scale(1.15); }
        .wc-sound-toggle:active{ transform: scale(0.9); }
        .wc-sound-toggle:focus-visible{ outline: 2px solid var(--gold); outline-offset: 4px; border-radius: 4px; }
        .wc-sound-toggle svg{ width: 24px; height: 24px; display: block; }
      `}</style>

      {/* HTML5 audio element with autoplay attribute set */}
      <audio ref={audioRef} src="/music.mp3" loop autoPlay preload="auto" />

      <button
        type="button"
        className="wc-sound-toggle"
        onClick={toggleMute}
        aria-pressed={!isMuted}
        aria-label={
          isMuted ? "Unmute background music" : "Mute background music"
        }
        title={isMuted ? "Unmute music" : "Mute music"}
      >
        {isMuted ? <SpeakerOffIcon /> : <SpeakerOnIcon />}
      </button>

      {/* Explicit Full-Screen Loading Overlay */}
      <div className={`wc-video-loading ${loaderHidden ? "is-hidden" : ""}`}>
        <div className="wc-global-snow-field">
          {upperParticles.map((id) => (
            <SnowflakeParticle key={`load-snow-${id}`} />
          ))}
        </div>
        <p className="wc-video-loading__text">Loading {displayPct}%</p>
      </div>

      {/* Global Scroll Indicator */}
      {isLoaded && loaderHidden && (
        <div
          className={`wc-scroll-indicator ${scrollIndicatorVisible ? "is-visible" : ""} ${
            rsvpOpen ? "wc-scroll-indicator--down" : "wc-scroll-indicator--up"
          }`}
        >
          <div className="wc-scroll-indicator__arrow">
            {rsvpOpen ? "↓" : "↑"}
          </div>
          <div className="wc-scroll-indicator__text">
            {rsvpOpen ? "SCROLL DOWN" : "SCROLL UP"}
          </div>
        </div>
      )}

      <div className="wc-track">
        <div
          className={`wc-track__inner ${isTransitioning ? "wc-track__inner--transitioning" : ""}`}
          style={{ transform: `translateX(-${page * 100}vw)` }}
        >
          {/* ---- Panel 1: landing video stage ---- */}
          <div
            className="wc-panel wc-panel--landing"
            onWheel={handleLandingWheel}
            onTouchStart={handleLandingTouchStart}
            onTouchMove={handleLandingTouchMove}
            onTouchEnd={handleLandingTouchEnd}
          >
            <div className="wc-stage">
              <div className="wc-global-snow-field">
                {upperParticles.map((id) => (
                  <SnowflakeParticle key={`snow-${id}`} />
                ))}
              </div>
              <video
                className="wc-canvas"
                ref={videoRef}
                src="/car.mp4"
                muted
                playsInline
                preload="auto"
                aria-label="Landing video"
              />

              <div className={`wc-hero ${heroVisible ? "is-visible" : ""}`} ref={heroRef}>
                <div className="wc-hero__content">
                  <RingsIcon />
                  <p className="wc-hero__eyebrow">Together With Their Families</p>
                  <h1 className="wc-hero__names">
                    <span className="wc-hero__names-line wc-hero__names-line--joel">
                      Joel
                    </span>
                    <span className="wc-hero__amp">weds</span>
                    <span className="wc-hero__names-line wc-hero__names-line--jismy">
                      Jismy
                    </span>
                  </h1>
                  <div className="wc-hero__rule" />
                  <p className="wc-hero__date">A New Chapter Begins</p>
                  <div className="wc-hero__sparkles">
                    <span className="wc-hero__sparkle wc-hero__sparkle--1">✦</span>
                    <span className="wc-hero__sparkle wc-hero__sparkle--2">✦</span>
                    <span className="wc-hero__sparkle wc-hero__sparkle--3">✦</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ---- Panel 2: the frame journey, slides in from the right ---- */}
          <div className="wc-panel wc-panel--journey">
            {isLoaded && (
              <FrameJourney
                active={page === PAGE_JOURNEY}
                onBack={slideToLanding}
                onNext={openRsvp}
              />
            )}
          </div>
        </div>
      </div>

      {/* ---- RSVP overlay: slides up from the bottom over the journey
          page once its sequence finishes, instead of joining the
          horizontal landing/journey track. ---- */}
      <div
        className={`wc-rsvp-overlay ${rsvpOpen ? "wc-rsvp-overlay--open" : ""} ${rsvpTransitioning ? "wc-rsvp-overlay--transitioning" : ""
          }`}
        onWheel={handleRsvpWheel}
        onTouchStart={handleRsvpTouchStart}
        onTouchMove={handleRsvpTouchMove}
        onTouchEnd={handleRsvpTouchEnd}
        aria-hidden={!rsvpOpen}
      >
        {isLoaded && <RsvpSection />}
      </div>
    </>
  );
}