"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const SEGMENTS = 8;
const SEG = 360 / SEGMENTS;
const R = 140;
const C = 150;
const SPIN_MS = 7500;
const WINDUP = 0.07; // share of the spin spent pulling back before launch
const CONFETTI_COLORS = ["#1D4ED8", "#C2410C", "#0F766E", "#7E22CE", "#F5B700", "#171717"];

function point(deg: number, r = R) {
  const rad = (deg * Math.PI) / 180;
  return [C + r * Math.sin(rad), C - r * Math.cos(rad)];
}

/** Mixes a hex colour with white; used for the second player's segments. */
function tint(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

/** Which segment sits under the pointer at a given wheel rotation. */
const segmentAt = (rotation: number) => Math.floor((((360 - (rotation % 360)) % 360) + 360) % 360 / SEG);

/** Pull back a little, launch, then crawl to a stop. */
function angleAt(t: number, start: number, delta: number, windup: number) {
  if (t < WINDUP && windup) return start - windup * Math.sin((Math.PI / 2) * (t / WINDUP));
  const p = windup ? (t - WINDUP) / (1 - WINDUP) : t;
  const eased = 1 - Math.pow(1 - p, 5);
  return start - windup + (delta + windup) * eased;
}

type Sound = { tick: () => void; fanfare: () => void };

function makeSound(): Sound | null {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const note = (freq: number, at: number, length: number, volume: number, type: OscillatorType) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + length + 0.02);
    };
    return {
      tick: () => note(1500, 0, 0.03, 0.04, "square"),
      fanfare: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.11, i === 3 ? 0.5 : 0.18, 0.12, "triangle")),
    };
  } catch {
    return null;
  }
}

type Confetti = { left: number; dx: number; rot: number; delay: number; duration: number; color: string; wide: boolean };

export function WheelSpinner({
  tradeId,
  nameA,
  nameB,
  colorA,
  colorB,
  initialLoser,
  canSpin,
  waiting,
  spinAction,
  idA,
}: {
  tradeId: number;
  nameA: string;
  nameB: string;
  colorA: string;
  colorB: string;
  initialLoser: "a" | "b" | null;
  canSpin: boolean;
  waiting: boolean;
  spinAction: (id: number) => Promise<{ loser: number } | { error: string }>;
  idA: number;
}) {
  const router = useRouter();
  const wheel = useRef<HTMLDivElement>(null);
  const pointer = useRef<SVGSVGElement>(null);
  const rotation = useRef(0);
  const frame = useRef(0);
  const sound = useRef<Sound | null>(null);
  const known = useRef(initialLoser);
  const [spinning, setSpinning] = useState(false);
  const [phase, setPhase] = useState("");
  const [loser, setLoser] = useState<"a" | "b" | null>(null);
  const [landed, setLanded] = useState<number | null>(null);
  const [confetti, setConfetti] = useState<Confetti[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const tickPointer = () => {
    const el = pointer.current;
    if (!el) return;
    el.classList.remove("tick");
    void el.getBoundingClientRect(); // restart the CSS animation
    el.classList.add("tick");
  };

  const celebrate = (who: "a" | "b", segment: number, calm: boolean) => {
    setLanded(segment);
    setLoser(who);
    if (!calm) {
      sound.current?.fanfare();
      navigator.vibrate?.([40, 60, 40]);
      setConfetti(
        Array.from({ length: 60 }, () => ({
          left: Math.random() * 100,
          dx: (Math.random() - 0.5) * 160,
          rot: (Math.random() - 0.5) * 1080,
          delay: Math.random() * 0.35,
          duration: 1.8 + Math.random() * 1.4,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          wide: Math.random() < 0.5,
        })),
      );
    }
    router.refresh();
  };

  const landOn = (who: "a" | "b") => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Segment k covers [45k, 45k + 45) clockwise from the top; even = A.
    const choices = Array.from({ length: SEGMENTS }, (_, k) => k).filter((k) => (k % 2 === 0) === (who === "a"));
    const k = choices[Math.floor(Math.random() * choices.length)];
    // Usually stop just past a line, for a "did it make it?" finish.
    const inside = Math.random() < 0.6 ? 2 + Math.random() * 5 : 10 + Math.random() * 25;
    const angle = k * SEG + (Math.random() < 0.5 ? inside : SEG - inside);
    const start = rotation.current;
    const target = (360 - angle) % 360;
    const turns = calm ? 2 : 8;
    const delta = turns * 360 + ((target - (start % 360) + 360) % 360);
    const duration = calm ? 1500 : SPIN_MS;
    const windup = calm ? 0 : 20;

    setSpinning(true);
    setLoser(null);
    setLanded(null);
    setConfetti([]);
    setPhase("Spinning…");
    let lastSegment = segmentAt(start);
    let lastPhase = "Spinning…";
    const began = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - began) / duration);
      const angleNow = angleAt(t, start, delta, windup);
      rotation.current = angleNow;
      if (wheel.current) wheel.current.style.transform = `rotate(${angleNow}deg)`;

      const seg = segmentAt(angleNow);
      if (seg !== lastSegment) {
        lastSegment = seg;
        if (!calm) {
          tickPointer();
          sound.current?.tick();
          if (t > 0.6) navigator.vibrate?.(8);
        }
      }
      const nextPhase = t < 0.45 ? "Spinning…" : t < 0.8 ? "Slowing down…" : "Almost…";
      if (nextPhase !== lastPhase) {
        lastPhase = nextPhase;
        setPhase(nextPhase);
      }

      if (t < 1) {
        frame.current = requestAnimationFrame(step);
      } else {
        setSpinning(false);
        setPhase("");
        // A beat of silence before the reveal.
        setTimeout(() => celebrate(who, k, calm), calm ? 0 : 450);
      }
    };
    frame.current = requestAnimationFrame(step);
  };

  const onSpin = async () => {
    if (spinning) return;
    setError(null);
    sound.current ??= makeSound(); // must be created from a tap
    if (known.current) return landOn(known.current);
    const result = await spinAction(tradeId);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    known.current = result.loser === idA ? "a" : "b";
    landOn(known.current);
  };

  const labelA = nameA.toUpperCase().slice(0, 7);
  const labelB = nameB.toUpperCase().slice(0, 7);
  const loserName = loser === "a" ? nameA : loser === "b" ? nameB : "";
  const winnerName = loser === "a" ? nameB : loser === "b" ? nameA : "";

  return (
    <>
      <div className="wheel-wrap">
        <svg ref={pointer} className="wheel-pointer" width="34" height="30" viewBox="0 0 34 30" aria-hidden="true">
          <path d="M2 2h30L17 28z" style={{ fill: "var(--ink)", stroke: "var(--bg)" }} strokeWidth="3" strokeLinejoin="round" />
        </svg>
        {/* Rotation is driven frame by frame in landOn(), not through React state. */}
        <div ref={wheel} className={`wheel ${spinning ? "spinning" : ""}`}>
          <svg width="300" height="300" viewBox="0 0 300 300" role="img" aria-label={`Wheel split between ${nameA} and ${nameB}`}>
            <circle cx={C} cy={C} r={146} style={{ fill: "var(--ink)" }} />
            {Array.from({ length: SEGMENTS }, (_, k) => {
              const [x1, y1] = point(k * SEG);
              const [x2, y2] = point(k * SEG + SEG);
              const [tx, ty] = point(k * SEG + SEG / 2, 95);
              const isA = k % 2 === 0;
              const d = `M${C} ${C}L${x1} ${y1}A${R} ${R} 0 0 1 ${x2} ${y2}Z`;
              return (
                <g key={k}>
                  <path d={d} fill={isA ? colorA : tint(colorB, 0.78)} />
                  {landed === k && <path d={d} className="seg-flash" />}
                  <text
                    x={tx}
                    y={ty}
                    fill={isA ? "#FFFFFF" : "#171717"}
                    fontFamily="var(--display)"
                    fontSize="15"
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${k * SEG + SEG / 2} ${tx} ${ty})`}
                  >
                    {isA ? labelA : labelB}
                  </text>
                </g>
              );
            })}
            <circle cx={C} cy={C} r={24} style={{ fill: "var(--ink)", stroke: "var(--bg)" }} strokeWidth={4} />
          </svg>
        </div>
      </div>

      <div style={{ minHeight: 64, display: "grid", placeItems: "center" }} role="status" aria-live="polite">
        {loser ? (
          <div key={`${loser}-${landed}`} className="banner win-pop" style={{ width: "100%", justifyContent: "center", textAlign: "center" }}>
            <span>
              <b style={{ fontFamily: "var(--display)", fontSize: 20 }}>{winnerName} {winnerName === "You" ? "win" : "wins"}!</b>
              <br />
              {loserName} {loserName === "You" ? "do" : "does"} both days. It&apos;s on the week now.
            </span>
          </div>
        ) : error ? (
          <p className="error-box">{error}</p>
        ) : spinning ? (
          <span className="num" style={{ fontSize: 20 }}>{phase}</span>
        ) : waiting ? (
          <span className="small muted">Waiting for them to accept.</span>
        ) : initialLoser ? (
          <span className="small muted">Already spun. Tap to watch it again.</span>
        ) : (
          <span className="small muted">Both said yes. The result is final.</span>
        )}
      </div>

      {(canSpin || initialLoser) && (
        <button
          className="btn blue big block"
          style={{ fontFamily: "var(--display)", fontSize: 20, fontWeight: 800, minHeight: 60 }}
          onClick={onSpin}
          disabled={spinning}
        >
          {spinning ? "…" : initialLoser || loser ? "Watch again" : "Spin"}
        </button>
      )}

      {confetti.length > 0 && (
        <div className="confetti" aria-hidden="true">
          {confetti.map((c, i) => (
            <span
              key={i}
              style={
                {
                  left: `${c.left}%`,
                  background: c.color,
                  width: c.wide ? 10 : 6,
                  height: c.wide ? 6 : 14,
                  animationDelay: `${c.delay}s`,
                  animationDuration: `${c.duration}s`,
                  "--dx": `${c.dx}px`,
                  "--rot": `${c.rot}deg`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
