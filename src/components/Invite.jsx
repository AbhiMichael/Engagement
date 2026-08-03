import { useEffect, useRef, useState, useCallback } from "react";

// ---- Frame sequence config ----
const TOTAL_FRAMES = 240;
// Files at /public/images/frame_01.webp ... frame_240.webp
const FRAME_PATH = (i) => `/images/frame_${String(i).padStart(2, "0")}.webp`;

// How much vertical scroll room drives the frame sequence, inside this
// panel's own internal scroll area (400vh).
const SECTION_VH = 400;

// Swipe/scroll-up-at-the-top thresholds for triggering "back to landing".
const BACK_WHEEL_THRESHOLD = -40;
const BACK_TOUCH_THRESHOLD = 50;

// ---- Venue text choreography, driven purely by scroll progress (0 -> 1) ----
const CLUSTER_END = 0.08;
const SPREAD_END = 0.38;
const HOLD_END = 0.5;
const FADE_END = 0.66;

function lerp(a, b, t) {
  return a + (b - a) * t;
}
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function computeVenueStyle(progress) {
  const rawT =
    progress <= CLUSTER_END
      ? 0
      : progress >= SPREAD_END
      ? 1
      : (progress - CLUSTER_END) / (SPREAD_END - CLUSTER_END);
  const t = easeInOutCubic(clamp01(rawT));

  let opacity = 1;
  if (progress >= HOLD_END) {
    opacity =
      progress >= FADE_END ? 0 : 1 - (progress - HOLD_END) / (FADE_END - HOLD_END);
  }

  return {
    opacity,
    top: lerp(9.5, 17, t),
    left: lerp(93, 50, t),
    translateX: lerp(-100, -50, t),
    widthVw: lerp(62, 96, t),
    scale: lerp(0.92, 1.42, t),
    gap: lerp(1, 1.85, t),
    align: t < 0.5 ? "right" : "center",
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
const SCHEDULE_START_FRAME = 50;
const SCHEDULE_END_FRAME = 120;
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
  const fadeOutStart = SCHEDULE_END_FRAME - SCHEDULE_FADE_FRAMES;
  if (frame <= fadeOutStart) return 1;
  if (frame >= SCHEDULE_END_FRAME) return 0;
  return clamp01((SCHEDULE_END_FRAME - frame) / SCHEDULE_FADE_FRAMES);
}

// ---- Parents-of-the-couple text, shown near the end of the sequence over
// the stage/mandap backdrop. It fades in immediately after the schedule
// strip has fully faded out (no gap, no overlap — one disappears, the next
// appears), holds through the closing frames, then fades out before the
// very last frame.
const PARENTS_FADE_FRAMES = 8;
const PARENTS_START_FRAME = SCHEDULE_END_FRAME + 2; // frame 122 — right after schedule is gone

// Fades in only — holds at full opacity all the way through the last frame,
// no fade-out at the end.
function computeParentsOpacity(frame) {
  if (frame < PARENTS_START_FRAME) return 0;
  const fadeInEnd = PARENTS_START_FRAME + PARENTS_FADE_FRAMES;
  if (frame < fadeInEnd) {
    return clamp01((frame - PARENTS_START_FRAME) / PARENTS_FADE_FRAMES);
  }
  return 1;
}

const SCHEDULE_STOPS = [
  { time: "9 AM", label: "Guest Arrival", pct: 0 },
  { time: "10 AM", label: "Welcoming", pct: 25 },
  { time: "11 AM", label: "Wedding Ceremony", pct: 50 },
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
// choreography on the venue text on arrival.
// `onBack` = called when the visitor scrolls/swipes up at the very top of
// this page's internal scroll.
export default function FrameJourney({ active = false, onBack }) {
  const scrollerRef = useRef(null);
  const canvasRef = useRef(null);
  const imagesRef = useRef([]);
  const rafRef = useRef(null);
  const touchStartYRef = useRef(null);

  const [venueStyle, setVenueStyle] = useState(() => computeVenueStyle(0));
  const [carPercent, setCarPercent] = useState(() => computeScheduleCarPercent(1));
  const [scheduleOpacity, setScheduleOpacity] = useState(0);
  const [topFade, setTopFade] = useState(1);
  const [parentsOpacity, setParentsOpacity] = useState(0);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!active) {
      setEntered(false);
      return;
    }
    setEntered(false);
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [active]);

  // ---- Preload every frame up front ----
  useEffect(() => {
    const imgs = new Array(TOTAL_FRAMES);
    for (let i = 1; i <= TOTAL_FRAMES; i++) {
      const img = new Image();
      img.decoding = "async";
      img.src = FRAME_PATH(i);
      imgs[i - 1] = img;
    }
    imagesRef.current = imgs;
  }, []);

  // ---- Draw a single frame to canvas, cover-fit, DPR-aware ----
  const drawFrame = useCallback((frameNumber) => {
    const canvas = canvasRef.current;
    const img = imagesRef.current[frameNumber - 1];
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

  // ---- Scroll INSIDE this panel's own container -> progress -> frame + venue/schedule choreography ----
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    function update() {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const progress = maxScroll > 0 ? clamp01(scroller.scrollTop / maxScroll) : 0;

      const frame = Math.min(
        TOTAL_FRAMES,
        Math.max(1, Math.round(progress * (TOTAL_FRAMES - 1)) + 1)
      );
      drawFrame(frame);
      setVenueStyle(computeVenueStyle(progress));

      // Schedule strip: opacity is a pure function of the frame, so it
      // fades in near frame_50, holds, and fades out near frame_120 —
      // reversing correctly when scrolling back up.
      setScheduleOpacity(computeScheduleOpacity(frame));
      setCarPercent(computeScheduleCarPercent(frame));
      setTopFade(computeTopFadeMultiplier(frame));
      setParentsOpacity(computeParentsOpacity(frame));
    }

    function onScroll() {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        update();
      });
    }

    function onWheel(e) {
      if (scroller.scrollTop <= 0 && e.deltaY < BACK_WHEEL_THRESHOLD) {
        onBack && onBack();
      }
    }

    function onTouchStart(e) {
      touchStartYRef.current = e.touches[0].clientY;
    }
    function onTouchMove(e) {
      if (touchStartYRef.current == null) return;
      const dy = e.touches[0].clientY - touchStartYRef.current;
      if (scroller.scrollTop <= 0 && dy > BACK_TOUCH_THRESHOLD) {
        onBack && onBack();
        touchStartYRef.current = null;
      }
    }
    function onTouchEnd() {
      touchStartYRef.current = null;
    }

    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("wheel", onWheel, { passive: true });
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: true });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });

    update();
    window.addEventListener("resize", update);

    return () => {
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("resize", update);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [drawFrame, onBack]);

  return (
    <div ref={scrollerRef} className="fj-page">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Great+Vibes&family=Cormorant+Garamond:ital@0;1&family=Playfair+Display:wght@700&display=swap');

        .fj-page {
          position: relative;
          height: 100vh;
          overflow-y: auto;
          overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior-y: contain;
          background: #0d1b2a;
        }
        .fj-page__spacer { height: ${SECTION_VH}vh; }
        .fj-canvas-wrap {
          position: sticky;
          top: 0;
          left: 0;
          width: 100%;
          height: 100vh;
          overflow: hidden;
        }
        .fj-canvas { width: 100%; height: 100%; display: block; }

        .fj-snow-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: hidden;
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
          box-sizing: border-box;
          pointer-events: none;
          transform-origin: top center;
          transition: top 0.08s linear, left 0.08s linear, opacity 0.12s linear;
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

        /* Schedule strip: opacity is driven directly by the current frame
           (see computeScheduleOpacity) — fades in near frame_50, holds,
           fades out near frame_120. The short transition just smooths
           between per-scroll-tick opacity updates. */
        .fj-schedule {
          position: absolute;
          left: 50%;
          bottom: 9%;
          width: min(88vw, 640px);
          transform: translateX(-50%);
          pointer-events: none;
          text-align: center;
          transition: opacity 0.12s linear;
        }
        .fj-schedule__title-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
          margin-bottom: 2.6rem;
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
          transform: translate(-50%, -68%);
          filter: drop-shadow(0 4px 10px rgba(0,0,0,0.45));
          transition: left 0.05s linear;
        }

        /* Parents-of-the-couple text, shown near the end of the sequence
           over the stage backdrop. Opacity is frame-driven (see
           computeParentsOpacity) — fades in the instant the schedule strip
           has fully faded out, holds, then fades out near the last frame.
           Text content here is copied exactly (verbatim) from the original
           invite section. */
        .fj-parents {
          position: absolute;
          top: 8%;
          left: 50%;
          transform: translateX(-50%);
          width: min(90vw, 640px);
          pointer-events: none;
          text-align: center;
          transition: opacity 0.12s linear;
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
      `}</style>

      <div className="fj-canvas-wrap">
        <canvas ref={canvasRef} className="fj-canvas" />

        <div className="fj-snow-layer" aria-hidden="true">
          {Array.from({ length: 26 }).map((_, i) => (
            <FjSnowflake key={i} />
          ))}
        </div>

        <div
          className={`fj-venue fj-venue--align-${venueStyle.align} ${
            entered ? "fj-venue--entered" : ""
          }`}
          style={{
            top: `${venueStyle.top}%`,
            left: `${venueStyle.left}%`,
            width: `clamp(260px, ${venueStyle.widthVw}vw, 560px)`,
            opacity: venueStyle.opacity * topFade,
            textAlign: venueStyle.align,
            transform: `translateX(${venueStyle.translateX}%) scale(${venueStyle.scale})`,
            "--fj-gap": venueStyle.gap,
          }}
        >
          <div className="fj-venue__leaves">
            <LeafFlourish />
            <span className="fj-venue__spark">✦</span>
            <LeafFlourish flip />
          </div>

          <div className="fj-venue__eyebrow">WEDDING VENUE</div>

          <div className="fj-venue__church">
            <RevealText text="St. Sebastian Church" active={entered} baseDelay={0.25} />
          </div>

          <div className="fj-venue__time">10:30 AM</div>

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
              <LeafFlourish />
              <span className="fj-schedule__title">Schedule of Events</span>
              <LeafFlourish flip />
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
            <p className="fj-parents__ceremony">WEDDING CEREMONY OF</p>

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

            <p className="fj-parents__date">On Saturday, 29th August, 2026</p>
            <p className="fj-parents__time">at 10:30 am</p>

            <p className="fj-parents__compliments">
              Best compliments from family members
            </p>
          </div>
        )}
      </div>

      <div className="fj-page__spacer" aria-hidden="true" />
    </div>
  );
}