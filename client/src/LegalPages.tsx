// Legal pages (Audit fix sweep, 2026-12-23 — checks 43, 44, 72).
//
// The in-app Privacy Policy and Terms of Service, linked from
// Settings on both sides of the app (HIT and BIT drawers).
//
// The Privacy Policy page renders its data sections from the
// server's privacy declaration (getPrivacyDeclaration) — the same
// source the audit reconciles against the app's schema and
// dependency inventory — so the words on this page cannot drift
// from the declaration. The privacy label section at the bottom
// of the policy page is rendered from that declaration too, in
// the stores' collected / not-collected shape.
//
// Both documents are written from what the app actually does:
// accounts and roles, household and business inventory, receipt
// scans, backups, and the optional services the account holder
// can connect. Nothing here claims a practice the code doesn't
// have (no payments are taken in this version, no advertising,
// no third-party trackers).

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

const h2 = "mt-5 text-base font-extrabold";
const p = "mt-2 text-sm leading-relaxed";
const li = "mt-1 text-sm leading-relaxed";

export function PrivacyPolicyPage() {
  const decl = useQuery({
    queryKey: ["privacy-declaration"],
    queryFn: async () => await api.getPrivacyDeclaration({}),
  });

  return (
    <div className="pb-4">
      <p className="text-lg font-extrabold">Privacy Policy</p>
      <p className={p}>
        This policy describes what this app collects, why, and what it never
        collects. It is written from the app's actual behaviour and is kept
        in step with it: the data sections below are generated from the
        app's own privacy declaration, the same record used to reconcile
        the app's store privacy labels.
      </p>

      <p className={h2}>The short version</p>
      <p className={p}>
        Your inventory data lives in the app's own database, under your
        account. The app has no advertising, no third-party analytics and
        no cross-app tracking, and your data is never sold. Optional
        services (a calendar, a cloud backup account, a point-of-sale
        system) connect only when you connect them, with your own
        credentials, and can be disconnected at any time.
      </p>

      {decl.isPending ? (
        <p className={p}>Loading the data declaration…</p>
      ) : decl.isError || !decl.data ? (
        <p className={p}>
          The data declaration couldn't be loaded. Restart the app to see
          the full list of what the app collects.
        </p>
      ) : (
        <>
          <p className={h2}>What the app collects, and why</p>
          {decl.data.collected.map((c) => (
            <div key={c.type}>
              <p className="mt-3 text-sm font-bold">{c.type}</p>
              <p className={p}>{c.examples}</p>
              <p className={p}>
                <span className="font-bold">Purpose:</span> {c.purpose}
              </p>
              <p className={p}>
                <span className="font-bold">Sharing:</span> {c.sharedWith}
              </p>
            </div>
          ))}

          <p className={h2}>Services you can connect</p>
          <p className={p}>
            These are off until you connect them. Each uses your own
            account with that service, under that service's own privacy
            policy.
          </p>
          {decl.data.connectedServices.map((s) => (
            <div key={s.name}>
              <p className="mt-3 text-sm font-bold">{s.name}</p>
              <p className={p}>{s.data}</p>
              <p className={p}>{s.when}</p>
            </div>
          ))}

          <p className={h2}>What the app never collects</p>
          <ul className="list-disc pl-5">
            {decl.data.notCollected.map((n) => (
              <li key={n} className={li}>
                {n}
              </li>
            ))}
          </ul>

          <p className={h2}>Privacy label</p>
          <p className={p}>
            The summary the app stores use, in their terms:
          </p>
          <ul className="list-disc pl-5">
            <li className={li}>
              <span className="font-bold">Tracking:</span>{" "}
              {decl.data.tracking
                ? "This app tracks you across other companies' apps and websites."
                : "This app does not track you across other companies' apps or websites."}
            </li>
            <li className={li}>
              <span className="font-bold">Data sold:</span>{" "}
              {decl.data.dataSold ? "Yes." : "Never."}
            </li>
            <li className={li}>
              <span className="font-bold">Data collected:</span>{" "}
              {decl.data.collected.map((c) => c.type).join("; ")}.
            </li>
            <li className={li}>
              <span className="font-bold">Third-party trackers:</span>{" "}
              {decl.data.thirdPartyTrackers.length === 0
                ? "None."
                : decl.data.thirdPartyTrackers.join(", ")}
            </li>
          </ul>
          <p className={p}>
            Declaration version: {decl.data.version}. If the app's
            behaviour changes, this declaration changes with it — a label
            that no longer matches the app is treated as a defect.
          </p>
        </>
      )}

      <p className={h2}>Your choices</p>
      <p className={p}>
        You can disconnect any connected service in Settings, export or
        back up your data from the Backups page, and delete individual
        records and backups from inside the app at any time. To remove
        everything, delete the app and its database from your platform
        account, and delete any backup files you exported or saved to
        your own cloud account.
      </p>
      <p className={h2}>Changes to this policy</p>
      <p className={p}>
        When this policy changes, the new version appears here with a new
        declaration version date, before or as the changed behaviour
        ships.
      </p>
    </div>
  );
}

export function TermsOfServicePage() {
  return (
    <div className="pb-4">
      <p className="text-lg font-extrabold">Terms of Service</p>
      <p className={p}>
        These terms govern your use of this app. By using the app you
        accept them.
      </p>

      <p className={h2}>What the app is</p>
      <p className={p}>
        The app is an inventory tool for households and small businesses:
        it tracks stock, lists, meal plans, counts, requisitions and
        related records that you enter or import. It is a record-keeping
        aid — counts and figures in the app are only as accurate as the
        data entered into it, and the app does not verify them against
        the physical world.
      </p>

      <p className={h2}>Your account and your data</p>
      <ul className="list-disc pl-5">
        <li className={li}>
          You sign in with the account the platform provides; the roles
          and employee profiles you create inside the app are yours to
          manage, and you are responsible for activity under them.
        </li>
        <li className={li}>
          The content you enter — items, counts, prices, recipes, receipt
          scans, business records — is yours. You grant the app only the
          use needed to store, display and process it for you.
        </li>
        <li className={li}>
          You can export and back up your data from inside the app, and
          delete individual records and backups there at any time. Full
          removal is by deleting the app and its database from your
          platform account, plus any backup files you hold.
        </li>
      </ul>

      <p className={h2}>Connected services</p>
      <p className={p}>
        Features that connect to other services (calendars, cloud backup
        storage, point-of-sale systems, product and recipe lookups) are
        optional, use your own accounts and credentials with those
        services, and are governed by those services' own terms. The app
        is not responsible for a connected service's availability or
        handling of data you send to it through a connection you made.
      </p>

      <p className={h2}>Payments</p>
      <p className={p}>
        This version of the app takes no payments and offers no paid
        subscriptions or in-app purchases. If that changes, the terms
        for the paid offering will appear here and on the purchase
        surface before any charge.
      </p>

      <p className={h2}>Acceptable use</p>
      <ul className="list-disc pl-5">
        <li className={li}>
          Don't use the app to store or process data you have no right
          to, or to break the law.
        </li>
        <li className={li}>
          Don't attempt to break into accounts or data that aren't
          yours, or to disrupt the service for others.
        </li>
        <li className={li}>
          Prices and product information the app fetches from outside
          sources are provided as-is; confirm them before relying on
          them for a purchase or an order.
        </li>
      </ul>

      <p className={h2}>Availability and liability</p>
      <p className={p}>
        The app is provided as-is. We work to keep it running and your
        data safe — including the in-app backups and error reporting
        described in the Privacy Policy — but we don't promise it will
        be uninterrupted or error-free, and to the extent the law
        allows, we aren't liable for losses that follow from relying on
        the app's records without your own checks (for example, ordering
        against a count nobody has verified). Keep your own backups of
        anything you can't afford to lose.
      </p>

      <p className={h2}>Changes to these terms</p>
      <p className={p}>
        When these terms change, the new version appears here. Continuing
        to use the app after a change means you accept the new terms.
      </p>
    </div>
  );
}
