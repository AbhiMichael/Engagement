import { useEffect, useLayoutEffect, useRef, useState, useCallback } from "react";

// ---- Frame sequence config ----
// There are now two back-to-back sequences sharing one canvas:
//  1. "primary"  — /public/images/frame_01.webp ... frame_240.webp
//  2. "welcome"  — /public/welcome/frame_01.webp ... frame_240.webp
// The visitor scrolls through the primary sequence first; only once it has
// fully finished (reached its last frame) does further scrolling start
// advancing the welcome sequence. They never blend/crossfade — it's a hard
// handoff at the boundary, and scrolling back up unwinds welcome -> primary
// in the same way.
const PRIMARY_TOTAL_FRAMES = 166;
const PRIMARY_FRAME_PATH = (i) => `/images/frame_${String(i + 24).padStart(2, "0")}.webp`;

const WELCOME_TOTAL_FRAMES = 240;
const WELCOME_FRAME_PATH = (i) => `/welcome/frame_${String(i).padStart(2, "0")}.webp`;

// How much vertical scroll room (inside this panel's own internal scroll
// area) drives each sequence. Total internal scroll travel is the sum of
// the two.
const PRIMARY_SECTION_VH = 350;
const WELCOME_SECTION_VH = 250;
const TOTAL_SECTION_VH = PRIMARY_SECTION_VH + WELCOME_SECTION_VH;

// ---- Cloud/snow closeup transition, centered exactly on the primary ->
// welcome handoff point. Rather than a hard cut from the last primary
// frame to the first welcome frame, the screen ramps into a soft blurred
// whiteout (like flying through a snow cloud close to the lens) as the
// split point is approached, then clears back out of it on the other
// side. `transitionT` (0 -> 1 -> 0) drives all of it: overlay opacity,
// canvas blur, and a slight push-in scale. It's a pure function of scroll
// position, so it reverses correctly when scrolling back up too.
const TRANSITION_HALF_VH = 18; // scroll distance (in vh) on each side of the split over which it ramps
const TRANSITION_MAX_BLUR_PX = 26;
const TRANSITION_MAX_SCALE = 1.06;

// Swipe/scroll-up-at-the-top thresholds for triggering "back to landing".
const BACK_WHEEL_THRESHOLD = -40;
const BACK_TOUCH_THRESHOLD = 50;
// Symmetric thresholds for continuing forward once the visitor has
// scrolled all the way to the bottom of the welcome sequence — scrolling/
// swiping further in the same "forward" direction advances to the next
// page (e.g. the RSVP section) instead of doing nothing.
const FORWARD_WHEEL_THRESHOLD = 40;
const FORWARD_TOUCH_THRESHOLD = 50;
// How close to the bottom (in px) counts as "at the bottom" for triggering
// the forward handoff, to absorb sub-pixel rounding in scrollHeight math.
const BOTTOM_EPSILON_PX = 2;

// ---- Venue text choreography, driven purely by scroll progress (0 -> 1) ----
// NOTE: this progress is *primary-sequence-local* progress (0 at frame 1,
// 1 at frame 240) — see the update() loop below. It has no meaning during
// the welcome phase, where all of this overlay is simply hidden.
const CLUSTER_END = 0.04;
const SPREAD_END = 0.12;
const HOLD_END = 0.16;
const FADE_END = 0.208;

function lerp(a, b, t) {
  return a + (b - a) * t;
}
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

// Maps a 0..1 progress value within a sequence to a 1..totalFrames frame
// number. Shared by both the primary and welcome sequences so they behave
// identically.
function frameFromProgress(progress, totalFrames) {
  return Math.min(
    totalFrames,
    Math.max(1, Math.round(progress * (totalFrames - 1)) + 1)
  );
}

function computeVenueStyle(progress) {
  let opacity = 1;

  if (progress >= HOLD_END) {
    const fadeT = clamp01((progress - HOLD_END) / (FADE_END - HOLD_END));
    opacity = 1 - fadeT;
    // Fades out fixed in place without changing position or size
  }

  return {
    opacity,
    top: 9.5,
    left: 93,
    translateX: -100,
    widthVw: 62,
    scale: 0.92,
    gap: 1,
    align: "right",
  };
}

// ---- Schedule-of-events strip (bottom of screen). Visibility is tied
// directly to the frame number: it fades in as frame_50 is reached, holds
// fully visible through the middle of the window, then fades back out
// approaching frame_120 — hidden outside that range entirely. No timers,
// no scroll-progress fades, no entrance-on-mount animation; the fade is
// purely a function of the current frame so it reverses correctly when
// scrolling back up. The Contessa car moves across the track linearly
// across that same frame window, fast and un-eased, tracking forward/
// backward with the frame exactly as the visitor scrolls.
//
// All frame numbers below refer to the PRIMARY sequence only — the
// schedule strip, and everything else in this block, never appears during
// the welcome phase.
const SCHEDULE_START_FRAME = 26;
const SCHEDULE_END_FRAME = 76;
const SCHEDULE_FADE_FRAMES = 8; // frames over which it fades in/out at each end

// Generic helper: returns 0 outside [startFrame, endFrame], ramps 0->1 over
// the first `fadeFrames` frames, holds at 1, then ramps 1->0 over the last
// `fadeFrames` frames. Used for every fade-driven overlay below so they all
// share the exact same behavior and reverse correctly on scroll-up.
function computeWindowOpacity(frame, startFrame, endFrame, fadeFrames) {
  if (frame < startFrame || frame > endFrame) return 0;
  const fadeInEnd = startFrame + fadeFrames;
  const fadeOutStart = endFrame - fadeFrames;
  if (frame < fadeInEnd) return clamp01((frame - startFrame) / fadeFrames);
  if (frame > fadeOutStart) return clamp01((endFrame - frame) / fadeFrames);
  return 1;
}

function computeScheduleOpacity(frame) {
  return computeWindowOpacity(
    frame,
    SCHEDULE_START_FRAME,
    SCHEDULE_END_FRAME,
    SCHEDULE_FADE_FRAMES
  );
}

// The venue text (top block) should fade out at the exact same moment the
// schedule strip finishes its fade-out — i.e. approaching frame_120 — rather
// than on its own separate scroll-progress timeline. This multiplier is 1
// up until the schedule's fade-out begins, ramps to 0 in step with it, and
// stays 0 afterward (it never needs to come back once past this point).
function computeTopFadeMultiplier(frame) {
  return 1; // Church fade out is now handled directly in computeVenueStyle
}

// ---- Parents-of-the-couple text, shown near the end of the primary
// sequence over the stage/mandap backdrop. It fades in immediately after
// the schedule strip has fully faded out (no gap, no overlap — one
// disappears, the next appears), and holds at full opacity through the
// rest of the primary sequence. Once the welcome phase begins it is
// hidden along with everything else in this overlay block (see the
// `inPrimaryPhase` gating in the render below), rather than trying to
// keep it visible over the welcome frames.
const PARENTS_FADE_FRAMES = 8;
const PARENTS_START_FRAME = SCHEDULE_END_FRAME + 2; // frame 122 — right after schedule is gone

// Fades in only — holds at full opacity all the way through the last
// primary frame, no fade-out at the end (the phase gating below handles
// hiding it once the welcome sequence takes over).
function computeParentsOpacity(frame) {
  if (frame < PARENTS_START_FRAME) return 0;
  const fadeInEnd = PARENTS_START_FRAME + PARENTS_FADE_FRAMES;
  if (frame < fadeInEnd) {
    return clamp01((frame - PARENTS_START_FRAME) / PARENTS_FADE_FRAMES);
  }
  return 1;
}

// ---- "Welcome & Thank You" text card, shown over the WELCOME sequence
// (not the primary one). Frame numbers here refer to the welcome
// sequence's own local frame count (1..WELCOME_TOTAL_FRAMES). It fades in
// starting at welcome frame 150 and then holds at full opacity through
// the rest of the sequence — same fade-in-only shape as the parents block
// above, just on the second sequence's timeline instead of the first's.
const WELCOME_TEXT_START_FRAME = 150;
const WELCOME_TEXT_FADE_FRAMES = 16;

function computeWelcomeTextOpacity(frame) {
  if (frame < WELCOME_TEXT_START_FRAME) return 0;
  const fadeInEnd = WELCOME_TEXT_START_FRAME + WELCOME_TEXT_FADE_FRAMES;
  if (frame < fadeInEnd) {
    return clamp01((frame - WELCOME_TEXT_START_FRAME) / WELCOME_TEXT_FADE_FRAMES);
  }
  return 1;
}

const SCHEDULE_STOPS = [
  { time: "9 AM", label: "Guest Arrival", pct: 0 },
  { time: "10 AM", label: "Welcoming", pct: 25 },
  { time: "11 AM", label: "Engagement", pct: 50 },
  { time: "12:30 PM", label: "Welcome Toast", pct: 75 },
  { time: "1 PM", label: "Lunch", pct: 100 },
];

function computeScheduleCarPercent(frame) {
  const raw =
    (frame - SCHEDULE_START_FRAME) / (SCHEDULE_END_FRAME - SCHEDULE_START_FRAME);
  return clamp01(raw) * 100;
}

// Gentle falling snow, same visual language as the landing page's snowfall.
function FjSnowflake() {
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
      className="fj-snowflake"
      style={style}
      viewBox="0 0 30 30"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="15" cy="15" r="4" fill="#ffffff" fillOpacity="0.85" />
    </svg>
  );
}

function MapPinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
      <path d="M12 22s7-7.58 7-13a7 7 0 1 0-14 0c0 5.42 7 13 7 13z" fill="#f0dcae" />
      <circle cx="12" cy="9" r="2.6" fill="#2c2418" />
    </svg>
  );
}

function LeafFlourish({ flip }) {
  return (
    <svg
      className={`fj-venue__leaf ${flip ? "fj-venue__leaf--flip" : ""}`}
      viewBox="0 0 40 20"
      aria-hidden="true"
    >
      <path d="M2 18C10 6 26 2 38 2c-4 10-16 18-36 16z" fill="#f0dcae" fillOpacity="0.9" />
      <path d="M6 15 C14 9 24 6 34 5" stroke="#fff7e6" strokeWidth="0.6" fill="none" />
    </svg>
  );
}

// Splits "St. Sebastian Church" into per-letter spans so it can reveal
// letter-by-letter on arrival instead of popping in all at once.
function RevealText({ text, active, baseDelay = 0, step = 0.028 }) {
  return (
    <>
      {text.split("").map((ch, i) => (
        <span
          key={i}
          className={`fj-reveal-letter ${active ? "fj-reveal-letter--in" : ""}`}
          style={{ transitionDelay: `${baseDelay + i * step}s` }}
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
    </>
  );
}

// `active` = true once this panel has slid into view — replays the entrance
// choreography on the venue text on arrival, and is also what gates the
// scroll-driven frame update loop below (see the big scroll effect).
// `onBack` = called when the visitor scrolls/swipes up at the very top of
// this page's internal scroll.
// `onNext` = called when the visitor scrolls/swipes further forward while
// already at the very bottom of this page's internal scroll (i.e. the
// welcome sequence has fully finished) — used to advance to whatever comes
// after this page.
export default function FrameJourney({ active = false, onBack, onNext }) {
  const scrollerRef = useRef(null);
  const canvasRef = useRef(null);
  const imagesRef = useRef([]); // primary sequence <img> elements
  const welcomeImagesRef = useRef([]); // welcome sequence <img> elements
  const rafRef = useRef(null);
  const touchStartYRef = useRef(null);
  // Tracks which sequence + frame *should* currently be on screen. Used so
  // that if a frame's image is still fetching when it becomes "current",
  // the moment it finishes loading it draws itself — instead of the canvas
  // staying blank/stale until the next scroll event forces a redraw.
  const currentSequenceRef = useRef("primary"); // "primary" | "welcome"
  const currentFrameRef = useRef(1);
  // Tracks the last scroll progress (0-1, across the *combined* scroll
  // range) we actually rendered. Lets the per-animation-frame loop below
  // skip all work when the scroll position hasn't changed since the
  // previous tick, instead of doing anything expensive on every single
  // rAF regardless of movement.
  const lastProgressRef = useRef(-1);

  const [venueStyle, setVenueStyle] = useState(() => computeVenueStyle(0));
  const [carPercent, setCarPercent] = useState(() => computeScheduleCarPercent(1));
  const [scheduleOpacity, setScheduleOpacity] = useState(0);
  const [topFade, setTopFade] = useState(1);
  const [parentsOpacity, setParentsOpacity] = useState(0);
  // Whether the visitor is still within the primary sequence's scroll
  // range. All of the venue/schedule/parents overlay is only ever shown
  // while this is true — once the welcome sequence takes over, that whole
  // block is hidden rather than trying to keep any of it on screen over
  // the welcome frames.
  const [inPrimaryPhase, setInPrimaryPhase] = useState(true);
  // 0 -> 1 -> 0 across the primary/welcome handoff — see TRANSITION_* above.
  const [transitionT, setTransitionT] = useState(0);
  // Fade for the "Welcome & Thank You" card, driven by the welcome
  // sequence's own local frame number (see computeWelcomeTextOpacity).
  const [welcomeTextOpacity, setWelcomeTextOpacity] = useState(0);
  const [entered, setEntered] = useState(false);

  // ---- Force this panel's internal scroll back to the very top before
  // first paint. Browsers (Chrome/Firefox in particular) will sometimes
  // restore the scrollTop of a scrollable element across a reload, keyed
  // off its position in the DOM rather than any app state — since this
  // panel is mounted once and just slid off-screen rather than unmounted,
  // that stale offset is what was causing the sequence to sometimes open
  // on a late/end frame instead of frame 1. useLayoutEffect runs before
  // the browser paints, so this reset happens before anything is drawn. ----
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = 0;
  }, []);

  useEffect(() => {
    if (!active) {
      setEntered(false);
      return;
    }
    setEntered(false);
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [active]);

  // ---- Draw a single frame from a given sequence to canvas, cover-fit,
  // DPR-aware. `images` is whichever ref array (primary or welcome) the
  // frame belongs to. ----
  const drawFrame = useCallback((images, frameNumber) => {
    const canvas = canvasRef.current;
    const img = images[frameNumber - 1];
    if (!canvas || !img || !img.complete || img.naturalWidth === 0) return;

    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;

    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;

    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, dx, dy, dw, dh);
  }, []);

  // ---- Preload every frame of both sequences up front. Each image
  // redraws itself the instant it finishes loading IF it's the
  // sequence+frame currently meant to be showing — this is what fixes the
  // "blank until you scroll" issue: the very first frame no longer has to
  // wait for a scroll event to appear, it paints itself as soon as it's
  // actually ready. This applies equally to the welcome sequence so that
  // by the time the visitor scrolls into it, its frames are already
  // warm/cached rather than starting a fetch cold at the handoff. ----
  useEffect(() => {
    const primaryImgs = new Array(PRIMARY_TOTAL_FRAMES);
    for (let i = 1; i <= PRIMARY_TOTAL_FRAMES; i++) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (currentSequenceRef.current === "primary" && currentFrameRef.current === i) {
          drawFrame(primaryImgs, i);
        }
      };
      img.src = PRIMARY_FRAME_PATH(i);
      primaryImgs[i - 1] = img;
    }
    imagesRef.current = primaryImgs;

    const welcomeImgs = new Array(WELCOME_TOTAL_FRAMES);
    for (let i = 1; i <= WELCOME_TOTAL_FRAMES; i++) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (currentSequenceRef.current === "welcome" && currentFrameRef.current === i) {
          drawFrame(welcomeImgs, i);
        }
      };
      img.src = WELCOME_FRAME_PATH(i);
      welcomeImgs[i - 1] = img;
    }
    welcomeImagesRef.current = welcomeImgs;
  }, [drawFrame]);

  // ---- Scroll INSIDE this panel's own container -> progress -> frame +
  // venue/schedule choreography ----
  //
  // This used to run purely off the native "scroll" event, throttled with a
  // requestAnimationFrame flag. Two problems with that:
  //  1. Scroll events can be irregular/coalesced by the browser (especially
  //     with trackpads or momentum scrolling on Safari), which made frame
  //     playback look sticky/uneven rather than smooth.
  //  2. The throttle flag (rafRef.current) was only ever cleared *inside*
  //     the rAF callback. If that callback ever threw, the flag stayed set
  //     forever and every future scroll event would silently no-op — the
  //     page would look permanently stuck until a full reload.
  //
  // Fix: while this panel is active, run a self-scheduling
  // requestAnimationFrame loop that polls scrollTop every frame (smooth,
  // independent of how scroll events are dispatched) and is wrapped in
  // try/finally so it always reschedules itself even if a single tick
  // errors. It skips all work when scroll position hasn't changed since
  // the last tick, so it's cheap while the visitor is reading rather than
  // scrolling.
  //
  // The combined scrollable range is split proportionally between the two
  // sequences (PRIMARY_SECTION_VH then WELCOME_SECTION_VH). While scrollTop
  // is within the first portion, only the primary sequence + overlay is
  // driven; the welcome sequence doesn't start advancing until the visitor
  // has scrolled all the way through the primary portion. Scrolling back up
  // unwinds the welcome sequence back to its frame 1 before primary frames
  // start moving again, so it's fully reversible either direction.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    function update() {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const scrollTop = scroller.scrollTop;
      const progress = maxScroll > 0 ? clamp01(scrollTop / maxScroll) : 0;

      if (progress === lastProgressRef.current) return;
      lastProgressRef.current = progress;

      // Where, within the combined scroll range, the primary sequence ends
      // and the welcome sequence begins.
      const splitScroll = maxScroll * (PRIMARY_SECTION_VH / TOTAL_SECTION_VH);

      // Triangular ramp (0 -> 1 -> 0) for the cloud/snow closeup
      // transition, peaking exactly at the split point regardless of which
      // phase we're currently in.
      const pxPerVh = maxScroll > 0 ? maxScroll / TOTAL_SECTION_VH : 0;
      const transitionHalfPx = pxPerVh * TRANSITION_HALF_VH;
      let t = 0;
      if (transitionHalfPx > 0) {
        const dist = Math.abs(scrollTop - splitScroll);
        t = dist >= transitionHalfPx ? 0 : 1 - dist / transitionHalfPx;
      }
      setTransitionT(t);

      if (scrollTop < splitScroll || splitScroll <= 0) {
        // ---- Primary phase ----
        const primaryProgress = splitScroll > 0 ? clamp01(scrollTop / splitScroll) : 0;
        const frame = frameFromProgress(primaryProgress, PRIMARY_TOTAL_FRAMES);

        currentSequenceRef.current = "primary";
        currentFrameRef.current = frame;
        drawFrame(imagesRef.current, frame);

        setInPrimaryPhase(true);
        setVenueStyle(computeVenueStyle(primaryProgress));
        setScheduleOpacity(computeScheduleOpacity(frame));
        setCarPercent(computeScheduleCarPercent(frame));
        setTopFade(computeTopFadeMultiplier(frame));
        setParentsOpacity(computeParentsOpacity(frame));
        setWelcomeTextOpacity(0);
      } else {
        // ---- Welcome phase (only reachable once the primary sequence has
        // fully finished) ----
        const welcomeMaxScroll = maxScroll - splitScroll;
        const welcomeScrollTop = scrollTop - splitScroll;
        const welcomeProgress =
          welcomeMaxScroll > 0 ? clamp01(welcomeScrollTop / welcomeMaxScroll) : 0;
        const frame = frameFromProgress(welcomeProgress, WELCOME_TOTAL_FRAMES);

        currentSequenceRef.current = "welcome";
        currentFrameRef.current = frame;
        drawFrame(welcomeImagesRef.current, frame);

        // Hide the venue/schedule/parents overlay entirely during the
        // welcome phase — it belongs to the primary sequence only.
        setInPrimaryPhase(false);
        setScheduleOpacity(0);
        setParentsOpacity(0);
        setTopFade(0);
        setWelcomeTextOpacity(computeWelcomeTextOpacity(frame));
      }
    }

    function onWheel(e) {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const atBottom = scroller.scrollTop >= maxScroll - BOTTOM_EPSILON_PX;

      if (scroller.scrollTop <= 0 && e.deltaY < BACK_WHEEL_THRESHOLD) {
        onBack && onBack();
      } else if (atBottom && e.deltaY > FORWARD_WHEEL_THRESHOLD) {
        onNext && onNext();
      }
    }

    function onTouchStart(e) {
      touchStartYRef.current = e.touches[0].clientY;
    }
    function onTouchMove(e) {
      if (touchStartYRef.current == null) return;
      const dy = e.touches[0].clientY - touchStartYRef.current;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const atBottom = scroller.scrollTop >= maxScroll - BOTTOM_EPSILON_PX;

      if (scroller.scrollTop <= 0 && dy > BACK_TOUCH_THRESHOLD) {
        onBack && onBack();
        touchStartYRef.current = null;
      } else if (atBottom && -dy > FORWARD_TOUCH_THRESHOLD) {
        onNext && onNext();
        touchStartYRef.current = null;
      }
    }
    function onTouchEnd() {
      touchStartYRef.current = null;
    }

    scroller.addEventListener("wheel", onWheel, { passive: true });
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: true });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("resize", update);

    let running = false;

    function loop() {
      if (!running) return;
      try {
        update();
      } finally {
        // Always reschedule, even if update() threw above — this is what
        // guarantees the loop can never get permanently stuck.
        if (running) rafRef.current = requestAnimationFrame(loop);
      }
    }

    if (active) {
      running = true;
      // Force a redraw on (re)entry even if scrollTop happens to match the
      // last value we rendered before this panel was hidden.
      lastProgressRef.current = -1;
      update();
      rafRef.current = requestAnimationFrame(loop);
    }

    return () => {
      running = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("resize", update);
    };
  }, [drawFrame, onBack, onNext, active]);

  return (
    <div ref={scrollerRef} className="fj-page">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Great+Vibes&family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400;1,600&family=Playfair+Display:wght@700&display=swap');

        .fj-page {
          position: relative;
          height: 100vh;
          height: 100dvh;
          overflow-y: auto;
          overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior-y: contain;
          overflow-anchor: none;
          background: #0d1b2a;
        }
        .fj-page__spacer { height: ${PRIMARY_SECTION_VH}vh; }
        .fj-page__spacer--welcome { height: ${WELCOME_SECTION_VH}vh; }
        .fj-canvas-wrap {
          position: sticky;
          top: 0;
          left: 0;
          width: 100%;
          height: 100vh;
          height: 100dvh;
          overflow: hidden;
        }
        .fj-canvas {
          position: absolute;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
          z-index: 1;
        }

        .fj-snow-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: hidden;
          z-index: 2;
        }

        /* Cloud/snow closeup transition between the primary and welcome
           sequences. Several soft, overscanned, heavily blurred white
           blobs stand in for an out-of-focus cloud/snowbank passing right
           in front of the lens — opacity is driven by transitionT so it
           ramps in approaching the split point and clears back out on the
           other side, masking the hard cut between the two frame sets. */
        .fj-transition-cloud {
          position: absolute;
          inset: -12%;
          pointer-events: none;
          filter: blur(22px);
          z-index: 3;
          background:
            radial-gradient(circle at 22% 32%, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.85) 22%, rgba(235,244,255,0.5) 46%, rgba(235,244,255,0) 68%),
            radial-gradient(circle at 76% 58%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.75) 26%, rgba(230,241,255,0.4) 52%, rgba(230,241,255,0) 72%),
            radial-gradient(circle at 50% 18%, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.55) 30%, transparent 66%),
            radial-gradient(circle at 34% 80%, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.6) 28%, transparent 64%),
            radial-gradient(circle at 88% 14%, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.45) 30%, transparent 62%),
            #eef5ff;
        }
        .fj-snowflake {
          position: absolute;
          top: -10%;
          width: 14px;
          height: 14px;
          animation-name: fj-fall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        @keyframes fj-fall {
          from { transform: translateY(-10vh) translateX(0); }
          to { transform: translateY(110vh) translateX(10px); }
        }

        .fj-venue {
          position: absolute;
          z-index: 10;
          box-sizing: border-box;
          pointer-events: none;
          transform-origin: top center;
          will-change: transform, opacity;
        }
        .fj-venue__leaves {
          display: flex;
          align-items: center;
          gap: 12px;
          opacity: 0;
          transform: translateY(-10px);
          transition: opacity 0.7s ease, transform 0.7s ease;
        }
        .fj-venue--align-center .fj-venue__leaves { justify-content: center; }
        .fj-venue--align-right .fj-venue__leaves { justify-content: flex-end; }

        .fj-venue__leaf {
          width: 38px;
          height: 19px;
          display: block;
          filter: drop-shadow(0 1px 4px rgba(0,0,0,0.35));
          animation: fj-leaf-sway 4.5s ease-in-out infinite;
        }
        .fj-venue__leaf--flip { transform: scaleX(-1); animation-delay: 0.3s; }
        @keyframes fj-leaf-sway {
          0%, 100% { transform: rotate(0deg); }
          50% { transform: rotate(-6deg); }
        }
        .fj-venue__spark {
          color: #f0dcae;
          font-size: 12px;
          display: inline-block;
          animation: fj-twinkle 2.2s ease-in-out infinite;
        }
        @keyframes fj-twinkle {
          0%, 100% { opacity: 0.4; transform: scale(0.85) rotate(0deg); }
          50% { opacity: 1; transform: scale(1.15) rotate(90deg); }
        }

        .fj-venue__eyebrow {
          margin-top: calc(0.45em * var(--fj-gap, 1));
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-size: 0.8rem;
          letter-spacing: 0.3em;
          font-weight: 600;
          color: #f3e2b8;
          text-shadow: 0 2px 10px rgba(10, 20, 40, 0.55);
          opacity: 0;
          transform: translateY(10px);
          transition: opacity 0.7s ease 0.12s, transform 0.7s ease 0.12s;
        }

        .fj-venue__church {
          margin: calc(0.12em * var(--fj-gap, 1)) 0 calc(0.05em * var(--fj-gap, 1));
          font-family: 'Great Vibes', cursive;
          font-weight: 400;
          line-height: 1.2;
          color: #ffffff;
          font-size: clamp(2.2rem, 8.4vw, 4rem);
          white-space: nowrap;
        }
        .fj-reveal-letter {
          display: inline-block;
          opacity: 0;
          transform: translateY(14px);
          filter: blur(4px);
          transition: opacity 0.55s ease, transform 0.55s ease, filter 0.55s ease;
          text-shadow: 0 3px 18px rgba(10, 20, 40, 0.6), 0 1px 3px rgba(0,0,0,0.4);
        }
        .fj-reveal-letter--in {
          opacity: 1;
          transform: translateY(0);
          filter: blur(0);
          animation: fj-glow-pulse 3.4s ease-in-out 1.2s infinite;
        }
        @keyframes fj-glow-pulse {
          0%, 100% { text-shadow: 0 3px 18px rgba(10, 20, 40, 0.6), 0 1px 3px rgba(0,0,0,0.4); }
          50% { text-shadow: 0 3px 22px rgba(255, 244, 214, 0.65), 0 1px 3px rgba(0,0,0,0.4); }
        }

        .fj-venue__time {
          margin-top: calc(0.3em * var(--fj-gap, 1));
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-style: italic;
          font-size: 1.05rem;
          color: #f7ecd3;
          text-shadow: 0 2px 10px rgba(10, 20, 40, 0.55);
          opacity: 0;
          transform: translateY(10px);
          transition: opacity 0.7s ease 0.85s, transform 0.7s ease 0.85s;
        }

        .fj-venue__map {
          margin-top: calc(0.5em * var(--fj-gap, 1));
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          text-decoration: none;
          color: #f3e2b8;
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-weight: 600;
          font-size: 0.8rem;
          letter-spacing: 0.02em;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.55);
          opacity: 0;
          transform: translateY(10px);
          transition: opacity 0.7s ease 1s, transform 0.7s ease 1s, color 0.2s ease;
        }
        .fj-venue--align-right .fj-venue__map { flex-direction: row-reverse; }
        .fj-venue__map:hover { color: #ffffff; }
        .fj-venue__map-sub {
          display: block;
          font-size: 0.78em;
          font-weight: 700;
          letter-spacing: 0.14em;
          opacity: 0.9;
        }

        .fj-venue--entered .fj-venue__leaves,
        .fj-venue--entered .fj-venue__eyebrow,
        .fj-venue--entered .fj-venue__time,
        .fj-venue--entered .fj-venue__map {
          opacity: 1;
          transform: translateY(0);
        }

        .fj-schedule {
          position: absolute;
          z-index: 10;
          left: 50%;
          top: 50%;
          width: min(76vw, 560px);
          transform: translate(-50%, -50%) translateZ(0);
          -webkit-transform: translate(-50%, -50%) translateZ(0);
          pointer-events: none;
          text-align: center;
          will-change: opacity;
        }
        .fj-schedule__title-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
          margin-bottom: 4.5rem;
        }
        .fj-schedule__sprig {
          width: 52px;
          height: 14px;
          opacity: 0.85;
        }
        .fj-schedule__sprig--flip { transform: scaleX(-1); }
        .fj-schedule__title {
          font-family: 'Great Vibes', cursive;
          font-size: clamp(1.9rem, 6vw, 2.8rem);
          color: #ffffff;
          text-shadow: 0 3px 16px rgba(10, 20, 40, 0.6), 0 1px 3px rgba(0,0,0,0.4);
          white-space: nowrap;
        }

        .fj-schedule__track {
          position: relative;
          width: 100%;
          height: 2px;
          background: rgba(255, 255, 255, 0.65);
        }
        .fj-schedule__stop {
          position: absolute;
          top: 50%;
          width: 9px;
          height: 9px;
          background: #ffffff;
          transform: translate(-50%, -50%) rotate(45deg);
          box-shadow: 0 0 8px rgba(255, 255, 255, 0.6);
        }
        .fj-schedule__times,
        .fj-schedule__labels {
          position: relative;
          width: 100%;
        }
        .fj-schedule__time,
        .fj-schedule__label {
          position: absolute;
          transform: translateX(-50%);
          white-space: nowrap;
        }
        .fj-schedule__time {
          bottom: 1.8em;
          font-family: Georgia, 'Times New Roman', serif;
          font-weight: 700;
          font-size: clamp(0.95rem, 3vw, 1.3rem);
          color: #ffffff;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.55);
        }
        .fj-schedule__label {
          top: 0.9em;
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-size: clamp(0.62rem, 2vw, 0.82rem);
          font-weight: 500;
          color: #f3ecd8;
          text-shadow: 0 2px 6px rgba(10, 20, 40, 0.5);
        }

        .fj-schedule__car {
          position: absolute;
          top: 50%;
          width: 64px;
          height: auto;
          transform: translate(-50%, -68%) translateZ(0);
          -webkit-transform: translate(-50%, -68%) translateZ(0);
          filter: drop-shadow(0 4px 10px rgba(0,0,0,0.45));
          -webkit-filter: drop-shadow(0 4px 10px rgba(0,0,0,0.45));
          will-change: transform;
        }

        /* Parents-of-the-couple text, shown near the end of the primary
           sequence over the stage backdrop. Opacity is frame-driven (see
           computeParentsOpacity) — fades in the instant the schedule strip
           has fully faded out, then holds through the rest of the primary
           sequence. It is hidden outright (via inPrimaryPhase) once the
           welcome sequence takes over. Text content here is copied exactly
           (verbatim) from the original invite section. */
        .fj-parents {
          position: absolute;
          z-index: 10;
          top: 8%;
          left: 50%;
          transform: translateX(-50%) translateZ(0);
          -webkit-transform: translateX(-50%) translateZ(0);
          width: min(90vw, 640px);
          pointer-events: none;
          text-align: center;
          will-change: opacity;
        }
        .fj-parents__invited {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-style: italic;
          font-size: clamp(0.95rem, 3vw, 1.3rem);
          letter-spacing: 0.04em;
          color: #f7ecd3;
          text-shadow: 0 2px 10px rgba(10, 20, 40, 0.55);
          margin: 0 0 0.3em;
        }
        .fj-parents__ceremony {
          font-family: 'Playfair Display', Georgia, serif;
          font-weight: 700;
          font-size: clamp(1.1rem, 3.6vw, 1.5rem);
          letter-spacing: 0.06em;
          color: #ffffff;
          text-shadow: 0 3px 16px rgba(10, 20, 40, 0.6), 0 1px 3px rgba(0,0,0,0.4);
          margin: 0 0 0.7em;
        }
        .fj-parents__parent-line {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: clamp(0.9rem, 2.9vw, 1.15rem);
          letter-spacing: 0.02em;
          color: #f3ecd8;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.5);
          line-height: 1.3;
          margin: 0.2em 0;
        }
        .fj-parents__name {
          font-family: 'Great Vibes', cursive;
          font-size: clamp(2.6rem, 9vw, 3.8rem);
          line-height: 1;
          color: #ffffff;
          text-shadow: 0 3px 18px rgba(10, 20, 40, 0.6), 0 1px 3px rgba(0,0,0,0.4);
          margin: 0.15em 0;
        }
        .fj-parents__amp {
          font-family: 'Great Vibes', cursive;
          font-size: clamp(1.6rem, 5.2vw, 2.2rem);
          color: #f0dcae;
          margin: 0.05em 0;
        }
        .fj-parents__divider {
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-size: clamp(0.65rem, 2vw, 0.8rem);
          letter-spacing: 0.1em;
          color: #f3e2b8;
          margin: 0.8em 0 0.5em;
        }
        .fj-parents__divider::before,
        .fj-parents__divider::after {
          content: "";
          display: inline-block;
          width: 14vw;
          max-width: 90px;
          height: 1px;
          background: rgba(255, 255, 255, 0.55);
          margin: 0 0.8em;
        }
        .fj-parents__date {
          font-family: 'Playfair Display', Georgia, serif;
          font-weight: 700;
          font-size: clamp(0.95rem, 3vw, 1.25rem);
          color: #ffffff;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.55);
          margin: 0 0 0.25em;
        }
        .fj-parents__time {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: clamp(0.9rem, 2.9vw, 1.15rem);
          color: #f7ecd3;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.55);
          margin: 0 0 0.5em;
        }
        .fj-parents__compliments {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-style: italic;
          font-weight: 600;
          font-size: clamp(0.8rem, 2.5vw, 1rem);
          letter-spacing: 0.03em;
          color: #f3e2b8;
          text-shadow: 0 2px 8px rgba(10, 20, 40, 0.5);
          margin: 0;
        }

        /* "Welcome & Thank You" card — shown over the WELCOME sequence
           only, fading in at that sequence's own frame 150 (see
           computeWelcomeTextOpacity). Sits in the bottom half of the
           screen, light blue/white, Great Vibes for the display type,
           Cormorant Garamond for the body copy. No card/box — just a
           soft, edge-less dark radial glow behind the text (smoothly
           fading to fully transparent) so it stays legible over whatever
           is in the frame behind it. Text is carried over verbatim from
           the previous WelcomeSection component. */
        .fj-thanks {
          position: absolute;
          z-index: 10;
          left: 50%;
          bottom: 6%;
          top: auto;
          transform: translateX(-50%) translateZ(0);
          -webkit-transform: translateX(-50%) translateZ(0);
          width: min(90vw, 520px);
          pointer-events: none;
          will-change: opacity;
        }
        .fj-thanks__card {
          position: relative;
          box-sizing: border-box;
          padding: 34px 24px;
          text-align: center;
          /* No box: a soft, edge-less dark glow that fades smoothly to
             transparent, just enough to lift the text off the frame
             behind it. */
          background: radial-gradient(
            ellipse 92% 88% at 50% 50%,
            rgba(4, 12, 22, 0.46) 0%,
            rgba(4, 12, 22, 0.3) 40%,
            rgba(4, 12, 22, 0.14) 65%,
            rgba(4, 12, 22, 0) 85%
          );
        }
        .fj-thanks__hairline {
          width: 42px;
          height: 1px;
          margin: 0 auto 12px;
          background: linear-gradient(90deg, transparent, #9fc7e3, transparent);
        }
        .fj-thanks__eyebrow {
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-size: 0.7rem;
          font-weight: 600;
          letter-spacing: 0.32em;
          text-transform: uppercase;
          color: #cfe8f9;
          text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
          margin: 0 0 6px;
        }
        .fj-thanks__title {
          font-family: 'Great Vibes', cursive;
          font-weight: 400;
          font-size: clamp(2rem, 6.5vw, 2.8rem);
          line-height: 1.15;
          color: #ffffff;
          text-shadow: 0 2px 16px rgba(0, 0, 0, 0.6), 0 1px 4px rgba(0, 0, 0, 0.5);
          margin: 0 0 14px;
        }
        .fj-thanks__body {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-weight: 500;
          font-size: clamp(0.92rem, 2.7vw, 1.08rem);
          line-height: 1.7;
          letter-spacing: 0.01em;
          color: #f2f8fd;
          text-shadow: 0 1px 10px rgba(0, 0, 0, 0.55);
          margin: 0 0 16px;
        }
        .fj-thanks__signature {
          font-family: 'Great Vibes', cursive;
          font-size: clamp(1.7rem, 5vw, 2.3rem);
          color: #cfe8f9;
          text-shadow: 0 2px 14px rgba(0, 0, 0, 0.6);
          margin: 4px 0 2px;
        }
        .fj-thanks__sub-signature {
          font-family: 'Helvetica Neue', Arial, sans-serif;
          font-size: 0.66rem;
          font-weight: 600;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: #d9ecf9;
          text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
        }
      `}</style>

      <div className="fj-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="fj-canvas"
          style={{
            filter: transitionT > 0 ? `blur(${transitionT * TRANSITION_MAX_BLUR_PX}px)` : undefined,
            transform: `scale(${1 + transitionT * (TRANSITION_MAX_SCALE - 1)})`,
          }}
        />

        <div
          className="fj-snow-layer"
          aria-hidden="true"
          style={{ opacity: 0.55 + transitionT * 0.45 }}
        >
          {Array.from({ length: 26 }).map((_, i) => (
            <FjSnowflake key={i} />
          ))}
        </div>

        {transitionT > 0 && (
          <div
            className="fj-transition-cloud"
            aria-hidden="true"
            style={{ opacity: transitionT }}
          />
        )}

        {inPrimaryPhase && (
          <>
            <div
              className={`fj-venue fj-venue--align-${venueStyle.align} ${entered ? "fj-venue--entered" : ""
                }`}
              style={{
                top: `${venueStyle.top}%`,
                left: `${venueStyle.left}%`,
                width: `clamp(260px, ${venueStyle.widthVw}vw, 560px)`,
                opacity: venueStyle.opacity * topFade,
                textAlign: venueStyle.align,
                transform: `translateX(${venueStyle.translateX}%) scale(${venueStyle.scale}) translateZ(0)`,
                WebkitTransform: `translateX(${venueStyle.translateX}%) scale(${venueStyle.scale}) translateZ(0)`,
                "--fj-gap": venueStyle.gap,
              }}
            >
              <div className="fj-venue__leaves">
                {/* <LeafFlourish /> */}
                <span className="fj-venue__spark">✦</span>
                {/* <LeafFlourish flip /> */}
              </div>

              <div className="fj-venue__eyebrow">WEDDING VENUE</div>

              <div className="fj-venue__church">
                <RevealText text="St. Sebastian Church" active={entered} baseDelay={0.25} />
              </div>

              <div className="fj-venue__time">24th August, 2026 10:30 AM</div>

              <a
                href="https://maps.app.goo.gl/xcwfSR9YDX5vrW3o8"
                target="_blank"
                rel="noopener noreferrer"
                className="fj-venue__map"
              >
                <MapPinIcon />
                <span>
                  4CWV+56 Karunapuram, Kerala
                  <span className="fj-venue__map-sub">OPEN IN GOOGLE MAPS</span>
                </span>
              </a>
            </div>

            {scheduleOpacity > 0 && (
              <div className="fj-schedule" style={{ opacity: scheduleOpacity }}>
                <div className="fj-schedule__title-row">
                  {/* <LeafFlourish /> */}
                  <span className="fj-schedule__title">Schedule of Events</span>
                  {/* <LeafFlourish flip /> */}
                </div>

                <div className="fj-schedule__times">
                  {SCHEDULE_STOPS.map((s) => (
                    <span
                      key={`time-${s.pct}`}
                      className="fj-schedule__time"
                      style={{ left: `${s.pct}%` }}
                    >
                      {s.time}
                    </span>
                  ))}
                </div>

                <div className="fj-schedule__track">
                  {SCHEDULE_STOPS.map((s) => (
                    <span
                      key={`stop-${s.pct}`}
                      className="fj-schedule__stop"
                      style={{ left: `${s.pct}%` }}
                    />
                  ))}
                  <img
                    src="/contessa.webp"
                    alt=""
                    aria-hidden="true"
                    className="fj-schedule__car"
                    style={{ left: `${carPercent}%` }}
                  />
                </div>

                <div className="fj-schedule__labels">
                  {SCHEDULE_STOPS.map((s) => (
                    <span
                      key={`label-${s.pct}`}
                      className="fj-schedule__label"
                      style={{ left: `${s.pct}%` }}
                    >
                      {s.label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {parentsOpacity > 0 && (
              <div className="fj-parents" style={{ opacity: parentsOpacity }}>
                <p className="fj-parents__invited">You are Cordially Invited to the</p>
                <p className="fj-parents__ceremony">ENGAGEMENT OF</p>

                <p className="fj-parents__parent-line">
                  S/o Late Mr. Joseph P.J &amp; Dr. Lalimma Joseph, Puthiyedath House
                </p>

                <p className="fj-parents__name">Joel</p>

                <p className="fj-parents__amp">&amp;</p>

                <p className="fj-parents__name">Jismy</p>

                <p className="fj-parents__parent-line">
                  D/o Mr. Saji Joseph &amp; Mrs. Reji Saji, Thaimattathil House
                </p>

                <div className="fj-parents__divider" />

                <p className="fj-parents__date">On Saturday, 24th August, 2026</p>
                <p className="fj-parents__time">at 10:30 am</p>

                <p className="fj-parents__compliments">
                  Best wishes from<br />
                  <span style={{ fontStyle: 'normal', display: 'inline-block', marginTop: '6px', opacity: 0.9 }}>
                    Tom Joseph &bull; Geo Kurian &bull; Jisna Kurian
                  </span>
                </p>
              </div>
            )}
          </>
        )}

        {welcomeTextOpacity > 0 && (
          <div className="fj-thanks" style={{ opacity: welcomeTextOpacity }}>
            <div className="fj-thanks__card">
              <div className="fj-thanks__hairline" />
              <div className="fj-thanks__eyebrow">A Note From The Couple</div>
              <div className="fj-thanks__title">Welcome &amp; Thank You</div>

              <p className="fj-thanks__body">
                As we step into this beautiful new chapter of our lives, we
                are overwhelmingly grateful for your love, support, and
                presence. Having you here to witness our union fills our
                hearts with immense joy. Thank you for being a part of our
                story and celebrating this unforgettable milestone with us.
              </p>

              <div className="fj-thanks__signature">Joel &amp; Jismy</div>
              <div className="fj-thanks__sub-signature">With Love &amp; Gratitude</div>
            </div>
          </div>
        )}
      </div>

      {/* Primary sequence's scroll travel */}
      <div className="fj-page__spacer" aria-hidden="true" />
      {/* Welcome sequence's scroll travel — only reachable after the
          primary spacer above has been fully scrolled through. */}
      <div className="fj-page__spacer fj-page__spacer--welcome" aria-hidden="true" />
    </div>
  );
}