"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

const SEGMENTS = 8;
const R = 140;
const C = 150;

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
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [loser, setLoser] = useState<"a" | "b" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const known = useRef(initialLoser);

  const landOn = (who: "a" | "b") => {
    // Segment k covers [45k, 45k + 45) clockwise from the top; even = A.
    const choices = Array.from({ length: SEGMENTS }, (_, k) => k).filter((k) => (k % 2 === 0) === (who === "a"));
    const k = choices[Math.floor(Math.random() * choices.length)];
    const angle = k * 45 + 8 + Math.random() * 29;
    const target = (360 - angle) % 360;
    setRotation((r) => r + 5 * 360 + ((target - (r % 360) + 360) % 360));
    setSpinning(true);
    setTimeout(() => {
      setSpinning(false);
      setLoser(who);
      router.refresh();
    }, 4200);
  };

  const onSpin = async () => {
    if (spinning) return;
    setError(null);
    setLoser(null);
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

  return (
    <>
      <div className="wheel-wrap">
        <svg className="wheel-pointer" width="34" height="30" viewBox="0 0 34 30" aria-hidden="true">
          <path d="M2 2h30L17 28z" fill="#171717" stroke="#F2F1ED" strokeWidth="3" strokeLinejoin="round" />
        </svg>
        <div
          className="wheel"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? "transform 4s cubic-bezier(0.15, 0.85, 0.2, 1)" : "none",
          }}
        >
          <svg width="300" height="300" viewBox="0 0 300 300" role="img" aria-label={`Wheel split between ${nameA} and ${nameB}`}>
            <circle cx={C} cy={C} r={146} fill="#171717" />
            {Array.from({ length: SEGMENTS }, (_, k) => {
              const [x1, y1] = point(k * 45);
              const [x2, y2] = point(k * 45 + 45);
              const [tx, ty] = point(k * 45 + 22.5, 95);
              const isA = k % 2 === 0;
              return (
                <g key={k}>
                  <path d={`M${C} ${C}L${x1} ${y1}A${R} ${R} 0 0 1 ${x2} ${y2}Z`} fill={isA ? colorA : tint(colorB, 0.78)} />
                  <text
                    x={tx}
                    y={ty}
                    fill={isA ? "#FFFFFF" : "#171717"}
                    fontFamily="var(--display)"
                    fontSize="15"
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${k * 45 + 22.5} ${tx} ${ty})`}
                  >
                    {isA ? labelA : labelB}
                  </text>
                </g>
              );
            })}
            <circle cx={C} cy={C} r={24} fill="#171717" stroke="#F2F1ED" strokeWidth={4} />
          </svg>
        </div>
      </div>

      <div style={{ minHeight: 56, display: "grid", placeItems: "center" }} role="status">
        {loser ? (
          <div className="banner" style={{ width: "100%", justifyContent: "center", textAlign: "center" }}>
            <span><b>{loserName}</b> {loserName === "You" ? "do" : "does"} both days. It&apos;s on the week now.</span>
          </div>
        ) : error ? (
          <p className="error-box">{error}</p>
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
          {spinning ? "Spinning…" : initialLoser || loser ? "Watch again" : "Spin"}
        </button>
      )}
    </>
  );
}
