// Shared barcode decoding for the HIT List scan-to-add and the
// BIT Inventory Checks scanner.
//
// Decoding happens in two layers:
//  1. The platform's BarcodeDetector, where the browser offers
//     one (Chrome / Edge / Android WebView). It is fast and
//     exact — but Safari and Firefox have never shipped it, so
//     on an iPhone the camera scanner used to stop at "Camera
//     scanning isn't available here" even though the camera
//     itself works fine there.
//  2. A bundled ZXing decoder (@zxing/browser), which reads the
//     bars from camera frames / photo pixels in any browser
//     that can open the camera or load an image. This is the
//     fallback that makes the scanner work on Safari.
//
// Only a device with no camera API at all (no getUserMedia)
// still reports the scanner as unavailable.

import type { BrowserMultiFormatReader } from "@zxing/browser";
import type { DecodeHintType } from "@zxing/library";

type NativeDetector = new () => {
  detect: (
    source: ImageBitmap | HTMLVideoElement,
  ) => Promise<
    {
      rawValue?: string;
      boundingBox?: {
        x: number;
        y: number;
        width: number;
        height: number;
      };
    }[]
  >;
};

function nativeDetectorCtor(): NativeDetector | undefined {
  return (window as unknown as { BarcodeDetector?: NativeDetector })
    .BarcodeDetector;
}

/** True when this browser can open a camera at all. Barcode
    decoding itself no longer depends on the platform detector,
    so this is the only availability gate left. */
export function barcodeCameraSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

// One shared ZXing reader, created on first use so the decoder
// only loads when a scan actually needs it. Hints limit the
// formats to the ones inventory labels actually carry (the TFS
// Material # labels are Code 39 / Code 128; retail goods are
// UPC / EAN) plus QR and Data Matrix, and TRY_HARDER trades a
// little speed for reading worn or angled labels.
//
// Lazy loading (Audit #29, 2026-12-16): the ZXing packages are
// imported DYNAMICALLY here, not at the top of the module —
// this module is imported by the HIT List and BIT shells for
// its small helpers (viewfinder geometry, camera support), and
// a static ZXing import made that whole decoder evaluate the
// moment either shell opened, even on devices whose platform
// BarcodeDetector does every scan and even when no scan ever
// runs. Now the decoder code loads only when a decode actually
// falls through to ZXing: a photo decode with no native hit,
// or a live scan on a browser with no native detector (Safari).
let sharedReaderPromise: Promise<BrowserMultiFormatReader> | null =
  null;
function loadZxingReader(): Promise<BrowserMultiFormatReader> {
  if (!sharedReaderPromise) {
    sharedReaderPromise = (async () => {
      const [{ BrowserMultiFormatReader }, lib] = await Promise.all([
        import("@zxing/browser"),
        import("@zxing/library"),
      ]);
      const { BarcodeFormat, DecodeHintType } = lib;
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.CODE_93,
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.ITF,
        BarcodeFormat.CODABAR,
        BarcodeFormat.QR_CODE,
        BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.PDF_417,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      return new BrowserMultiFormatReader(hints);
    })();
  }
  return sharedReaderPromise;
}

/**
 * Decode one still image (a photo the user picked). Tries the
 * platform detector first, then ZXing on the same pixels.
 * Returns the decoded code, or null when neither finds one —
 * callers then fall back to reading the photo itself.
 */
export async function decodeBarcodeFromBitmap(
  bitmap: ImageBitmap,
): Promise<string | null> {
  const Ctor = nativeDetectorCtor();
  if (Ctor) {
    try {
      const codes = await new Ctor().detect(bitmap);
      const code = codes[0]?.rawValue?.trim();
      if (code) return code;
    } catch {
      // Fall through to the bundled decoder.
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0);
  try {
    const reader = await loadZxingReader();
    const text = reader.decodeFromCanvas(canvas).getText().trim();
    return text ? text : null;
  } catch {
    return null;
  }
}

/** A located barcode's box, as fractions of the camera frame
    (0..1 on each axis) — the client draws the highlight from
    these, so they line up with the video element's box. */
export interface BarcodeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The viewfinder region of the camera frame (fractions): the
 * guide overlay drawn on the camera view. It used to also be
 * the only region decoding looked at — the user had to fit
 * the barcode inside this small frame, which meant holding
 * the phone so close the camera lost focus and the label
 * blurred (Derek's phone diagnosis, 2026-11-19). Detection
 * now scans the WHOLE camera view (see startLiveBarcodeDecode)
 * and the focus highlight locks onto the pattern wherever it
 * is; this frame remains as the aiming guide, and the HIT
 * numbers scanner still uses it as the manual capture region
 * when no pattern has been located. Shrunk 25% in each
 * dimension (Derek, 2026-11-19), still centred.
 */
export const BARCODE_VIEWFINDER: BarcodeBox = {
  x: 0.1775,
  y: 0.35,
  w: 0.645,
  h: 0.3,
};

/**
 * Digital camera zoom (cameraZoom.tsx): when the view is
 * digitally zoomed by `zoom`, the screen shows the centre
 * 1/zoom of the source frame. This maps a region given in
 * DISPLAY fractions (what the user sees — the viewfinder
 * overlay) to the region of the SOURCE frame it covers, for
 * cropping decode / capture pixels. At zoom 1 it is the
 * identity.
 */
export function digitalZoomRegion(
  region: BarcodeBox,
  zoom: number,
): BarcodeBox {
  if (!(zoom > 1)) return region;
  const crop = (1 - 1 / zoom) / 2;
  return {
    x: crop + region.x / zoom,
    y: crop + region.y / zoom,
    w: region.w / zoom,
    h: region.h / zoom,
  };
}

/** The inverse of digitalZoomRegion for a located barcode's
    box: a box in SOURCE fractions becomes the box to draw on
    the zoomed display. Boxes partly outside the visible crop
    simply draw partly off-screen, like the real barcode. */
export function sourceBoxToDisplay(
  box: BarcodeBox,
  zoom: number,
): BarcodeBox {
  if (!(zoom > 1)) return box;
  const crop = (1 - 1 / zoom) / 2;
  return {
    x: (box.x - crop) * zoom,
    y: (box.y - crop) * zoom,
    w: box.w * zoom,
    h: box.h * zoom,
  };
}

/**
 * Continuously decode a live camera view until a barcode is
 * found ANYWHERE in the view (Derek's direction, 2026-11-19):
 * the whole frame is scanned for a code pattern at a normal,
 * focusable holding distance — the user no longer has to fit
 * the barcode into the small guide frame up close, where the
 * camera couldn't focus. onLocate reports the located
 * barcode's box (fractions of the frame) as soon as one is
 * sighted — and null when the sighting is lost — so the
 * caller can draw the focus highlight locked onto the pattern
 * itself; onCode fires once, after the same code has stayed
 * located for a short lock-on moment (~450ms), so the
 * highlight is seen before the capture lands. Uses the
 * platform detector where offered and ZXing frame grabs
 * everywhere else. Returns the stop function; stopping is
 * idempotent.
 */
export function startLiveBarcodeDecode(
  video: HTMLVideoElement,
  onCode: (code: string) => void,
  onLocate?: (box: BarcodeBox | null) => void,
  opts?: {
    /** The live digital zoom on the video element (1 when
        the camera's own zoom is in use — its frames arrive
        zoomed). Read on every tick, so changing the zoom
        mid-scan needs no restart: the viewfinder region and
        the reported highlight box are mapped through it. */
    getDigitalZoom?: () => number;
  },
): () => void {
  const digitalZoom = () => opts?.getDigitalZoom?.() ?? 1;
  let stopped = false;
  let fired = false;
  let timer: number | null = null;
  let pending: { code: string; since: number } | null = null;
  const stop = () => {
    stopped = true;
    if (timer != null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  // One sighting of a code in the viewfinder: report its box,
  // and fire onCode once the same code has been held in the
  // frame for the lock-on moment.
  const sight = (code: string, box: BarcodeBox) => {
    if (stopped || fired) return;
    onLocate?.(box);
    const now = Date.now();
    if (pending && pending.code === code) {
      if (now - pending.since >= 450) {
        fired = true;
        onCode(code);
      }
    } else {
      pending = { code, since: now };
    }
  };
  const lose = () => {
    if (stopped || fired) return;
    if (pending) {
      pending = null;
      onLocate?.(null);
    }
  };

  const Ctor = nativeDetectorCtor();
  if (Ctor) {
    const detector = new Ctor();
    timer = window.setInterval(() => {
      void (async () => {
        if (stopped) return;
        try {
          const codes = await detector.detect(video);
          const vw = video.videoWidth || 1;
          const vh = video.videoHeight || 1;
          const dz = digitalZoom();
          let sighted = false;
          for (const c of codes) {
            const code = c.rawValue?.trim();
            if (!code || !c.boundingBox) continue;
            const box: BarcodeBox = {
              x: c.boundingBox.x / vw,
              y: c.boundingBox.y / vh,
              w: c.boundingBox.width / vw,
              h: c.boundingBox.height / vh,
            };
            // Anywhere in the view counts — the highlight is
            // drawn on the zoomed display, so the source box
            // is mapped back through the digital zoom before
            // it is reported.
            sight(code, sourceBoxToDisplay(box, dz));
            sighted = true;
            break;
          }
          if (!sighted) lose();
        } catch {
          // Keep trying on the next tick.
        }
      })();
    }, 300);
    return stop;
  }

  // ZXing fallback: grab the WHOLE frame every 350ms and
  // decode it — the pattern can sit anywhere in the view, so
  // the label never has to be held close enough to fill a
  // small crop. Frames are capped at 1280px wide, which keeps
  // each decode fast; the scanners open at a default 2× zoom
  // and ask the camera for its higher resolutions, so a label
  // at a focusable distance still carries plenty of pixels.
  // The decoder itself loads asynchronously (Audit #29): the
  // interval runs from the start but skips frames until the
  // reader lands, which is imperceptible beside the camera's
  // own startup.
  let reader: BrowserMultiFormatReader | null = null;
  void loadZxingReader()
    .then((r) => {
      reader = r;
    })
    .catch(() => {
      // Decoder failed to load — scans simply never fire,
      // exactly as a decode that finds nothing.
    });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  timer = window.setInterval(() => {
    if (stopped || !ctx || !reader) return;
    if (video.readyState < 2 || video.videoWidth === 0) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const dz = digitalZoom();
    const scale = Math.min(1, 1280 / vw);
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const result = reader.decodeFromCanvas(canvas);
      const text = result.getText().trim();
      if (!text) {
        lose();
        return;
      }
      // The result points sit in full-frame canvas
      // coordinates; turn them into fractions of the whole
      // frame, with a little padding so the highlight clears
      // the bars — then through the digital zoom, since the
      // highlight is drawn on the zoomed display.
      const points = result.getResultPoints();
      let box: BarcodeBox = { x: 0.25, y: 0.35, w: 0.5, h: 0.3 };
      if (points.length > 0) {
        const xs = points.map((p) => p.getX() / canvas.width);
        const ys = points.map((p) => p.getY() / canvas.height);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const padX = 0.02;
        const padY = 0.03;
        box = sourceBoxToDisplay(
          {
            x: Math.max(0, minX - padX),
            y: Math.max(0, minY - padY),
            w: Math.min(1, maxX - minX + padX * 2),
            h: Math.min(1, maxY - minY + padY * 2),
          },
          dz,
        );
      }
      sight(text, box);
    } catch {
      // No barcode in this frame yet — keep watching.
      lose();
    }
  }, 350);
  return stop;
}
