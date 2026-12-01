"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "@/app/actions/push";
import { Icon } from "./Icon";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

const DISMISS_KEY = "chorbros-reminder-banner-dismissed";

function keyBytes(base64url: string) {
  const padded = base64url + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

function registerServiceWorker() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

/** Works out where this phone stands, and re-sends an existing subscription so the server never loses it. */
async function detect(): Promise<State> {
  if (!pushSupported()) return isIOS() && !installed() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registerServiceWorker();
  const sub = await reg.pushManager.getSubscription();
  if (sub) await savePushSubscription(JSON.parse(JSON.stringify(sub)));
  return sub ? "on" : "off";
}

async function turnOn(publicKey: string): Promise<State> {
  // Must be the first thing after the tap, or iPhones refuse to ask.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  await registerServiceWorker();
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const saved = await savePushSubscription(JSON.parse(JSON.stringify(sub)));
  return saved.ok ? "on" : "off";
}

async function turnOff(): Promise<State> {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await removePushSubscription(sub.endpoint);
    await sub.unsubscribe();
  }
  return "off";
}

function usePushState() {
  const [state, setState] = useState<State>("loading");
  useEffect(() => {
    let alive = true;
    detect()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);
  return [state, setState] as const;
}

/** Keeps the service worker installed on every signed-in screen. */
export function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) registerServiceWorker().catch(() => {});
  }, []);
  return null;
}

/** Account page: turn reminders on/off for this phone, send a test. */
export function ReminderSettings({ publicKey }: { publicKey: string }) {
  const [state, setState] = usePushState();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (fn: () => Promise<State>) => {
    setBusy(true);
    setNote(null);
    try {
      setState(await fn());
    } catch {
      setNote("Couldn't change reminders on this phone. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    const { sent } = await sendTestPush();
    setNote(sent ? "Sent. It should pop up in a few seconds." : "Couldn't reach this phone. Try turning reminders off and on.");
    setBusy(false);
  };

  return (
    <div className="card pad">
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <Icon name="bell" size={22} />
        <div className="stack grow" style={{ gap: 4 }}>
          <b>Reminders on this phone</b>
          <span className="small muted">
            A notification in the morning with your chores, and one in the evening if something isn&apos;t ticked off.
            Nudges from roommates come through too.
          </span>
        </div>
      </div>

      {state === "loading" && <span className="small muted">Checking…</span>}
      {state === "ios-install" && (
        <p className="note-box">
          <b>On iPhone, add chorbros to your Home Screen first</b> (Share → Add to Home Screen), then open it from
          there and turn reminders on here.
        </p>
      )}
      {state === "unsupported" && <p className="note-box">This browser can&apos;t show notifications. Try Chrome or Safari.</p>}
      {state === "denied" && (
        <p className="note-box">
          <b>Notifications are blocked for chorbros.</b> Allow them in your phone&apos;s settings for this app (or
          site), then come back here.
        </p>
      )}
      {state === "off" && (
        <button className="btn primary block" disabled={busy} onClick={() => run(() => turnOn(publicKey))}>
          {busy ? "Turning on…" : "Turn on reminders"}
        </button>
      )}
      {state === "on" && (
        <>
          <span className="small" style={{ color: "var(--green)", fontWeight: 700 }}>Reminders are on.</span>
          <div className="grid-2">
            <button className="btn" disabled={busy} onClick={test}>Send a test</button>
            <button className="btn" disabled={busy} onClick={() => run(turnOff)}>Turn off</button>
          </div>
        </>
      )}
      {note && <span className="small muted" role="status">{note}</span>}
    </div>
  );
}

/** Week page: a one-time nudge to turn reminders on. */
export function RemindersBanner({ publicKey }: { publicKey: string }) {
  const [state, setState] = usePushState();
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);

  if (hidden || (state !== "off" && state !== "ios-install")) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // private mode: the banner just comes back next time
    }
  };

  return (
    <div className="card pad" role="region" aria-label="Reminders">
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Icon name="bell" size={22} />
        <span className="grow">
          <b>Get a reminder when it&apos;s your turn</b>
          {state === "ios-install" && (
            <span className="small muted" style={{ display: "block" }}>
              Add chorbros to your Home Screen first, then turn it on in <Link href="/account">your account</Link>.
            </span>
          )}
        </span>
      </div>
      <div className="grid-2">
        <button className="btn" onClick={dismiss}>Not now</button>
        {state === "off" ? (
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setState(await turnOn(publicKey).catch(() => "off" as State));
              setBusy(false);
            }}
          >
            {busy ? "…" : "Turn on"}
          </button>
        ) : (
          <Link href="/account" className="btn primary">How</Link>
        )}
      </div>
    </div>
  );
}
