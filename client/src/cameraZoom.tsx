import {
useCallback,
useRef,
useState,
type CSSProperties,
type PointerEvent as ReactPointerEvent,
} from "react";

/**
 * Camera zoom for the barcode scanners (Derek, 2026-11-19):
 * while lining up a barcode in the live viewfinder, the view
 * can be zoomed — pinch with two fingers on the viewfinder,
 * or the − / slider / + row under it. Aimed at the scanner's
 * trouble locking onto a label held at a distance: zooming
 * makes the barcode (and the digits under it) bigger in the
 * frame before anything is scanned or captured.
 *
 * Where the camera itself offers zoom — the video track's
 * `zoom` capability, Chrome / Android — the zoom is the
 * camera's own: the frames the track delivers are already
 * zoomed, so decoding and photo captures see the zoomed view
 * with nothing more to do. Where it doesn't (Safari / the
 * in-app view), the zoom is DIGITAL: the video element is
 * centre-scaled with a CSS transform, and the decode /
 * capture code converts the framed region back to source
 * pixels with the helpers in barcodeDecode.ts
 * (digitalZoomRegion / sourceBoxToDisplay) using this hook's
 * `digitalZoom` — so the zoomed view is still exactly what
 * gets scanned and captured.
 */

const DIGITAL_MIN = 1;
const DIGITAL_MAX = 4;

/** The zoom the scanners OPEN at (Derek's phone diagnosis,
    2026-11-19): filling the small capture frame used to mean
    holding the phone so close to the label that the camera
    lost focus and the numbers blurred. Opening at 2× makes
    the barcode big in the view from a normal, focusable
    distance — the user zooms instead of moving in close.
    Clamped to whatever range the camera offers. */
const DEFAULT_START_ZOOM = 2;

interface ZoomCaps {
  min: number;
  max: number;
  step?: number;
}

export interface CameraZoom {
  /** The current zoom factor (display value for the label). */
  zoom: number;
  minZoom: number;
  maxZoom: number;
  /** True when the camera track's own zoom is in use. */
  isNative: boolean;
  /** The digital zoom the decode/capture mapping must apply:
      the zoom factor in digital mode, 1 in native mode (the
      frames arrive zoomed already). Read it live — it is a
      getter so a running decode loop can be handed
      `() => ctl.digitalZoom` once and always see the current
      value. */
  readonly digitalZoom: number;
  /** Style for the <video>: the centre scale in digital mode. */
  videoStyle: CSSProperties | undefined;
  /** Learn the stream's track zoom capability and apply the
      current zoom. Call when the camera stream starts. */
  attachStream: (stream: MediaStream | null) => void;
  /** Forget the track and reset to 1×. Call when it stops. */
  detach: () => void;
  setZoom: (z: number) => void;
  /** One multiplicative step in (dir 1) or out (dir −1). */
  stepZoom: (dir: 1 | -1) => void;
  /** Spread on the viewfinder container for pinch-to-zoom. */
  pinchProps: {
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerMove: (e: ReactPointerEvent) => void;
    onPointerUp: (e: ReactPointerEvent) => void;
    onPointerCancel: (e: ReactPointerEvent) => void;
  };
}

export function useCameraZoom(): CameraZoom {
  const [zoom, setZoomState] = useState(1);
  const [caps, setCaps] = useState<ZoomCaps | null>(null);
  const zoomRef = useRef(1);
  const capsRef = useRef<ZoomCaps | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);

  const minZoom = caps ? caps.min : DIGITAL_MIN;
  const maxZoom = caps ? caps.max : DIGITAL_MAX;

  const applyNative = useCallback((z: number) => {
    const track = trackRef.current;
    if (!track || !capsRef.current) return;
    void track
      .applyConstraints({
        advanced: [{ zoom: z } as unknown as MediaTrackConstraintSet],
      })
      .catch(() => undefined);
  }, []);

  // Focus (Derek's phone diagnosis, 2026-11-19): where the
  // track exposes focus control (Chrome / Android), keep
  // continuous autofocus on, and let a tap on the viewfinder
  // ask for a fresh single-shot focus before continuous
  // resumes. Platforms that expose no focus control (Safari /
  // the in-app view) reject or ignore these — every attempt
  // is best-effort and silent, and the system's own autofocus
  // carries on there; the default 2× start zoom is what keeps
  // the label at a focusable distance on those.
  const applyFocus = useCallback((mode: "continuous" | "single-shot") => {
    const track = trackRef.current;
    if (!track) return;
    void track
      .applyConstraints({
        advanced: [
          { focusMode: mode } as unknown as MediaTrackConstraintSet,
        ],
      })
      .catch(() => undefined);
  }, []);
  const refocus = useCallback(() => {
    applyFocus("single-shot");
    window.setTimeout(() => applyFocus("continuous"), 900);
  }, [applyFocus]);

  const setZoom = useCallback(
    (z: number) => {
      const c = capsRef.current;
      const min = c ? c.min : DIGITAL_MIN;
      const max = c ? c.max : DIGITAL_MAX;
      const next = Math.round(Math.min(max, Math.max(min, z)) * 100) / 100;
      zoomRef.current = next;
      setZoomState(next);
      applyNative(next);
    },
    [applyNative],
  );

  const stepZoom = useCallback(
    (dir: 1 | -1) => setZoom(zoomRef.current * (dir === 1 ? 1.25 : 0.8)),
    [setZoom],
  );

  const attachStream = useCallback(
    (stream: MediaStream | null) => {
      const track = stream?.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      let found: ZoomCaps | null = null;
      if (track?.getCapabilities) {
        try {
          const all = track.getCapabilities() as { zoom?: ZoomCaps };
          if (
            all.zoom &&
            typeof all.zoom.min === "number" &&
            typeof all.zoom.max === "number" &&
            all.zoom.max > all.zoom.min
          ) {
            found = all.zoom;
          }
        } catch {
          found = null;
        }
      }
      capsRef.current = found;
      setCaps(found);
      // Open at the default 2× (see DEFAULT_START_ZOOM),
      // clamped to the camera's own range when it has one.
      const start = found
        ? Math.min(found.max, Math.max(found.min, DEFAULT_START_ZOOM))
        : DEFAULT_START_ZOOM;
      zoomRef.current = start;
      setZoomState(start);
      if (found) applyNative(start);
      applyFocus("continuous");
    },
    [applyNative, applyFocus],
  );

  const detach = useCallback(() => {
    trackRef.current = null;
    capsRef.current = null;
    setCaps(null);
    zoomRef.current = 1;
    setZoomState(1);
  }, []);

  // Pinch-to-zoom on the viewfinder container: two pointers'
  // spread drives the zoom from where the pinch started. A
  // single quick tap asks the camera to refocus (see
  // applyFocus); anything else about a single pointer is left
  // entirely alone.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const tapRef = useRef<{ x: number; y: number; at: number } | null>(
    null,
  );
  const pinchProps = {
    onPointerDown: (e: ReactPointerEvent) => {
      pointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (pointersRef.current.size === 1) {
        tapRef.current = { x: e.clientX, y: e.clientY, at: Date.now() };
      } else {
        tapRef.current = null;
      }
      if (pointersRef.current.size === 2) {
        const [a, b] = [...pointersRef.current.values()];
        if (a && b) {
          pinchRef.current = {
            dist: Math.hypot(a.x - b.x, a.y - b.y),
            zoom: zoomRef.current,
          };
        }
      }
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      const start = pinchRef.current;
      if (start && pointersRef.current.size === 2 && start.dist > 0) {
        const [a, b] = [...pointersRef.current.values()];
        if (a && b) {
          setZoom(
            (start.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / start.dist,
          );
        }
      }
    },
    onPointerUp: (e: ReactPointerEvent) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) pinchRef.current = null;
      // A single quick, near-still tap = tap-to-focus.
      const tap = tapRef.current;
      tapRef.current = null;
      if (
        tap &&
        pointersRef.current.size === 0 &&
        Date.now() - tap.at < 300 &&
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12
      ) {
        refocus();
      }
    },
    onPointerCancel: (e: ReactPointerEvent) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) pinchRef.current = null;
      tapRef.current = null;
    },
  };

  return {
    zoom,
    minZoom,
    maxZoom,
    isNative: caps != null,
    get digitalZoom() {
      return capsRef.current ? 1 : zoomRef.current;
    },
    videoStyle: caps
      ? undefined
      : {
          transform: `scale(${zoom})`,
          transformOrigin: "center center",
        },
    attachStream,
    detach,
    setZoom,
    stepZoom,
    pinchProps,
  };
}

/** The zoom control row under a scanner viewfinder: a −
    button, the slider, a + button and the current level.
    The buttons carry the app's 48px tap standard; the slider
    is a native range input (its own 48px row height comes
    from the global input floor). */
export function CameraZoomControls({ ctl }: { ctl: CameraZoom }) {
  const step = ctl.isNative ? 0.1 : 0.05;
  return (
    <div className="mt-2 flex items-center gap-2">
      <button
        type="button"
        aria-label="Zoom the camera view out"
        disabled={ctl.zoom <= ctl.minZoom}
        onClick={() => ctl.stepZoom(-1)}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold disabled:opacity-40"
        style={{
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
        }}
      >
        −
      </button>
      <input
        type="range"
        aria-label="Camera zoom level"
        min={ctl.minZoom}
        max={ctl.maxZoom}
        step={step}
        value={ctl.zoom}
        onChange={(e) => ctl.setZoom(Number(e.target.value))}
        className="min-w-0 flex-1"
      />
      <button
        type="button"
        aria-label="Zoom the camera view in"
        disabled={ctl.zoom >= ctl.maxZoom}
        onClick={() => ctl.stepZoom(1)}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold disabled:opacity-40"
        style={{
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
        }}
      >
        +
      </button>
      <span
        className="w-11 shrink-0 text-center text-sm font-bold tabular-nums"
        aria-hidden="true"
      >
        {ctl.zoom.toFixed(1)}×
      </span>
    </div>
  );
}
