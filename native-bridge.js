// Bridges the existing web-only code paths (navigator.geolocation,
// navigator.vibrate, Notification, localStorage) to their native Capacitor
// equivalents when this app is running inside the Android/iOS shell built
// from ../mobile. On the plain web build (GitHub Pages) window.Capacitor is
// simply undefined, so every function here falls straight through to the
// exact same web API app.js already used before this file existed - nothing
// changes for the deployed web app.
//
// No bundler is involved: Capacitor's native runtime auto-injects
// `window.Capacitor.Plugins.<Name>` for every plugin whose native code is
// compiled into the app (via `npx cap sync` in ../mobile), so plain
// `<script type="module">` works with zero build step on both platforms.

const CAP = typeof window !== "undefined" ? window.Capacitor : undefined;
const PLUGINS = (CAP && CAP.Plugins) || {};

export function isNative() {
  return !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
}

export function nativePlatform() {
  return CAP && CAP.getPlatform ? CAP.getPlatform() : "web";
}

// ---------- App shell bootstrap (status bar, splash, back button) ----------
// onBackButton: called on every Android hardware-back press; app.js decides
// what "back" means for whatever screen is currently showing.
export async function nativeBootstrap(onBackButton) {
  if (!isNative()) return;
  const { StatusBar, SplashScreen, App, ScreenOrientation } = PLUGINS;
  try { await StatusBar?.setBackgroundColor?.({ color: "#0B192C" }); } catch (e) { /* not fatal - app still usable */ }
  try { await StatusBar?.setStyle?.({ style: "DARK" }); } catch (e) { /* DARK = light/white status-bar text, for our dark navy bar */ }
  try { await ScreenOrientation?.lock?.({ orientation: "portrait" }); } catch (e) { /* AndroidManifest/Info.plist already lock this; JS lock is belt-and-braces */ }
  if (App?.addListener) {
    App.addListener("backButton", () => { try { onBackButton && onBackButton(); } catch (e) {} });
  }
  // Called once app.js has painted its first real screen (not from here,
  // since app.js knows when that actually happened).
  nativeBootstrap.hideSplash = async () => { try { await SplashScreen?.hide?.(); } catch (e) {} };
}

export async function exitApp() {
  if (isNative() && PLUGINS.App?.exitApp) {
    try { await PLUGINS.App.exitApp(); } catch (e) {}
  }
}

// ---------- Geolocation watch (web geolocation <-> native background-geolocation) ----------
// Returns a "handle" object; pass it to stopLocationWatch() to clear it.
// onFix always receives a plain web-GeolocationPosition-shaped object
// ({coords: {latitude, longitude, accuracy, speed, heading}, timestamp}) so
// existing callers (handleJourneyFix, the arrival-alert watcher) need no
// changes at all - only the start/stop call sites switch to these wrappers.
function toWebLikePosition(loc) {
  return {
    coords: {
      latitude: loc.latitude,
      longitude: loc.longitude,
      accuracy: loc.accuracy,
      speed: loc.speed,
      heading: loc.bearing,
    },
    timestamp: loc.time || Date.now(),
  };
}

export async function startLocationWatch(onFix, onError, opts) {
  if (isNative() && PLUGINS.BackgroundGeolocation) {
    try {
      const id = await PLUGINS.BackgroundGeolocation.addWatcher(
        {
          backgroundMessage: (opts && opts.backgroundMessage) || "Tracking your journey",
          backgroundTitle: (opts && opts.backgroundTitle) || "Mumbaikar Yatri - Journey Mode running",
          requestPermissions: true,
          stale: false,
          distanceFilter: 15,
        },
        (location, error) => {
          if (error) { onError && onError(error); return; }
          if (location) onFix(toWebLikePosition(location));
        }
      );
      return { kind: "native", id };
    } catch (e) {
      onError && onError(e);
      return null;
    }
  }
  if ("geolocation" in navigator) {
    const id = navigator.geolocation.watchPosition(
      (pos) => onFix(pos),
      (err) => onError && onError(err),
      { enableHighAccuracy: true, maximumAge: 10000 }
    );
    return { kind: "web", id };
  }
  return null;
}

// One-shot fix, web-GeolocationPositionError-shaped (code/PERMISSION_DENIED/
// POSITION_UNAVAILABLE/TIMEOUT all present on the error) so existing callers
// written against navigator.geolocation.getCurrentPosition's error shape
// (e.g. `err.code === err.PERMISSION_DENIED`) work unchanged either way.
//
// Native matters here: the plain `navigator.geolocation.getCurrentPosition`
// web call only ever reaches the WebView's own onGeolocationPermissionsShowPrompt,
// which grants/denies based on whatever OS permission state already exists -
// it never itself triggers the Android runtime permission popup. Routing
// through BackgroundGeolocation (requestPermissions: true) is what actually
// pops that dialog the first time, exactly as it already does for the
// arrival-alert/live-journey watches below; this just adds the equivalent
// for the one-shot "use my location" tap.
function webLikeError(code, message) {
  const err = new Error(message || "");
  err.code = code;
  err.PERMISSION_DENIED = 1;
  err.POSITION_UNAVAILABLE = 2;
  err.TIMEOUT = 3;
  return err;
}

export async function getCurrentPosition(onFix, onError, opts) {
  if (isNative() && PLUGINS.BackgroundGeolocation) {
    let settled = false;
    let watcherId = null;
    const timeoutMs = (opts && opts.timeout) || 15000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (watcherId != null) PLUGINS.BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
      onError && onError(webLikeError(3, "Timed out waiting for a location fix"));
    }, timeoutMs);
    try {
      watcherId = await PLUGINS.BackgroundGeolocation.addWatcher(
        { requestPermissions: true, stale: false, distanceFilter: 0 },
        (location, error) => {
          if (settled) return;
          if (error) {
            settled = true;
            clearTimeout(timer);
            if (watcherId != null) PLUGINS.BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
            const denied = /not.?authorized|denied|permission/i.test(`${error.code || ""} ${error.message || ""}`);
            onError && onError(webLikeError(denied ? 1 : 2, String(error.message || error.code || "")));
            return;
          }
          if (location) {
            settled = true;
            clearTimeout(timer);
            PLUGINS.BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
            onFix(toWebLikePosition(location));
          }
        }
      );
    } catch (e) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        onError && onError(webLikeError(1, String((e && e.message) || e)));
      }
    }
    return;
  }
  if ("geolocation" in navigator) {
    navigator.geolocation.getCurrentPosition(onFix, onError, opts);
    return;
  }
  onError && onError(webLikeError(2, "Geolocation not supported"));
}

export async function stopLocationWatch(handle) {
  if (!handle) return;
  if (handle.kind === "native" && PLUGINS.BackgroundGeolocation) {
    try { await PLUGINS.BackgroundGeolocation.removeWatcher({ id: handle.id }); } catch (e) {}
  } else if (handle.kind === "web") {
    navigator.geolocation.clearWatch(handle.id);
  }
}

// ---------- Haptics (vibration pattern) ----------
// navigator.vibrate takes a [vibrate, pause, vibrate, ...] pattern in one
// call; Capacitor's Haptics plugin only vibrates a single duration per call,
// so a pattern is replayed as sequential awaits to match the same felt
// rhythm the web version already uses.
export async function vibratePattern(pattern) {
  if (isNative() && PLUGINS.Haptics) {
    for (let i = 0; i < pattern.length; i++) {
      if (i % 2 === 0) {
        try { await PLUGINS.Haptics.vibrate({ duration: Math.min(pattern[i], 5000) }); } catch (e) {}
      } else {
        await new Promise((resolve) => setTimeout(resolve, pattern[i]));
      }
    }
    return;
  }
  if (navigator.vibrate) navigator.vibrate(pattern);
}

// ---------- Notifications ----------
let localNotifPermissionAsked = false;

export async function notifyNative(title) {
  if (isNative() && PLUGINS.LocalNotifications) {
    try {
      if (!localNotifPermissionAsked) {
        await PLUGINS.LocalNotifications.requestPermissions();
        localNotifPermissionAsked = true;
      }
      await PLUGINS.LocalNotifications.schedule({
        notifications: [{ id: Date.now() % 1000000, title, body: "" }],
      });
    } catch (e) { /* notification just won't show - beep/vibration still fire */ }
    return;
  }
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification(title); } catch (e) {}
  }
}

export async function requestNotificationPermission() {
  if (isNative() && PLUGINS.LocalNotifications) {
    try {
      await PLUGINS.LocalNotifications.requestPermissions();
      localNotifPermissionAsked = true;
    } catch (e) {}
  }
}

// ---------- RailONE native launch (Android only; see mobile/android's
// RailOneLauncherPlugin.java - there is no generic "open another installed
// app by package name" web/Capacitor-core API, so that one call needs real
// native code) ----------
export async function tryLaunchRailOneNative() {
  if (isNative() && nativePlatform() === "android" && PLUGINS.RailOneLauncher) {
    try {
      const res = await PLUGINS.RailOneLauncher.launch();
      return !!(res && res.launched);
    } catch (e) {
      return false;
    }
  }
  return false;
}

// ---------- QR scanner (RailONE ATVM guide) ----------
export async function scanBarcode() {
  if (!isNative() || !PLUGINS.BarcodeScanner) return null;
  try {
    const { camera } = await PLUGINS.BarcodeScanner.requestPermissions();
    if (camera !== "granted" && camera !== "limited") return { error: "permission_denied" };
    const result = await PLUGINS.BarcodeScanner.scan();
    const value = result && result.barcodes && result.barcodes[0] ? result.barcodes[0].rawValue : null;
    return { value };
  } catch (e) {
    return { error: "scan_failed" };
  }
}

// ---------- Offline write queue (crowd check-ins / exit reports) ----------
// Used only when a Firestore write fails (offline, or App Check rejecting
// the request) - queues the write and replays it once connectivity returns.
// Uses @capacitor/preferences on native, localStorage on web: same simple
// queue either way, no new storage concept introduced for existing synced
// data (language/favorites/recents stay on localStorage - see app.js, it
// already persists correctly inside a Capacitor WebView and a rewrite to
// async Preferences would risk the app's synchronous startup logic for no
// real benefit).
const QUEUE_KEY = "mitra_write_queue";

async function readQueue() {
  if (isNative() && PLUGINS.Preferences) {
    try {
      const { value } = await PLUGINS.Preferences.get({ key: QUEUE_KEY });
      return value ? JSON.parse(value) : [];
    } catch (e) { return []; }
  }
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
}

async function writeQueue(list) {
  if (isNative() && PLUGINS.Preferences) {
    try { await PLUGINS.Preferences.set({ key: QUEUE_KEY, value: JSON.stringify(list) }); } catch (e) {}
    return;
  }
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(list)); } catch (e) {}
}

export async function queueWrite(kind, payload) {
  const list = await readQueue();
  list.push({ kind, payload, queued_at: Date.now() });
  await writeQueue(list);
}

// handler(kind, payload) => Promise<boolean> (true = sent, drop from queue)
export async function drainQueue(handler) {
  const list = await readQueue();
  if (!list.length) return;
  const remaining = [];
  for (const record of list) {
    const ok = await handler(record.kind, record.payload).catch(() => false);
    if (!ok) remaining.push(record);
  }
  await writeQueue(remaining);
}
