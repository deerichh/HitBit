import { useEffect, useRef, type RefObject } from "react";

/**
 * Device permissions — ask once and remember (Derek's
 * "Phone Connectivity" rule, 2026-11-28): once the user has
 * allowed the microphone or the camera in this app, voice and
 * camera features proceed on later uses WITHOUT asking for
 * confirmation again — the platform itself remembers the
 * grant, and the app adds no confirmation of its own on top.
 * A feature re-surfaces the question only when the permission
 * was never granted (the platform's own one-time prompt) or
 * was revoked in the phone's settings — and then it says
 * plainly why, instead of failing silently or with a generic
 * "couldn't open" (see devicePermissionDeniedMessage).
 *
 * This is about the permission, never about a live session:
 * remembering the microphone grant does not keep a voice
 * session running — tapping out of a search bar still ends
 * the session; the next session simply starts without a
 * confirmation prompt.
 *
 * The state comes from the Permissions API where the view
 * offers it. Views that don't (the state stays "unknown")
 * keep the plain platform behaviour: the feature just runs,
 * and the platform asks or doesn't according to its own
 * memory.
 */
export type DevicePermissionState =
  | "granted"
  | "denied"
  | "prompt"
  | "unknown";

export type DevicePermissionKind = "microphone" | "camera";

/** The permission's current state, asked of the platform. */
export async function devicePermissionState(
  kind: DevicePermissionKind,
): Promise<DevicePermissionState> {
  try {
    const status = await navigator.permissions?.query({
      name: kind as PermissionName,
    });
    return status?.state ?? "unknown";
  } catch {
    // The Permissions API doesn't know this permission name
    // in this view: unknown — the feature proceeds and the
    // platform's own behaviour governs.
    return "unknown";
  }
}

/**
 * Keeps a ref holding the permission's live state: read once
 * on mount and updated whenever the platform reports a change
 * (the user granting it, or revoking it in settings), so a
 * feature's start path can check the grant synchronously —
 * no await between the user's tap and the feature starting,
 * which the keyboard-raising tap handling depends on.
 */
export function useDevicePermissionRef(
  kind: DevicePermissionKind,
): RefObject<DevicePermissionState> {
  const ref = useRef<DevicePermissionState>("unknown");
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let cancelled = false;
    void (async () => {
      try {
        status =
          (await navigator.permissions?.query({
            name: kind as PermissionName,
          })) ?? null;
        if (cancelled || !status) return;
        ref.current = status.state;
        status.onchange = () => {
          ref.current = status?.state ?? "unknown";
        };
      } catch {
        /* API unsupported: the ref stays "unknown". */
      }
    })();
    return () => {
      cancelled = true;
      if (status) status.onchange = null;
    };
  }, [kind]);
  return ref;
}

/**
 * The plain-words explanation shown when a permission was
 * revoked (or refused) in the phone's settings: why the
 * feature can't run and where to turn the access back on.
 * `fallback` names the way to proceed without the device
 * ("type the code instead", …).
 */
export function devicePermissionDeniedMessage(
  kind: DevicePermissionKind,
  fallback: string,
): string {
  return kind === "microphone"
    ? `Microphone access is turned off for this app — turn it on in your phone's settings to use voice, or ${fallback}.`
    : `Camera access is turned off for this app — turn it on in your phone's settings to use the camera, or ${fallback}.`;
}
