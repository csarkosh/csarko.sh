import { parseAllowlist } from "./auth.mjs";
/**
 * The service's configuration, read once from the environment.
 *
 * Every credential arrives as an environment variable (Terraform mounts the
 * Secret Manager versions that way), so a missing one is a plain `null` here
 * and the collector that needs it answers "not configured" rather than
 * failing the page. A credential that is empty or the placeholder `unset`
 * (see `secret`) is missing. Only the allowlist is required: without `ADMIN_EMAILS`
 * nothing may read the admin routes, so they answer 503.
 * 503 instead.
 */

export const DEFAULT_ALLOWED_ORIGINS = ["https://admin.csarko.sh", "http://localhost:8788"];
/** The GitHub account whose public repositories are reported, every one of them (`GITHUB_OWNER`). */
export const DEFAULT_GITHUB_OWNER = "csarkosh";

function list(raw, fallback) {
  if (raw === undefined || raw === null || raw.trim() === "") return [...fallback];
  return raw.split(",").map((s) => s.trim()).filter((s) => s !== "");
}

function text(raw, fallback = null) {
  if (raw === undefined || raw === null || raw.trim() === "") return fallback;
  return raw.trim();
}

/**
 * The placeholder a secret holds before Cyrus has created it. Cloud Run
 * refuses a revision whose referenced secret has no version, so Terraform
 * seeds each one with the literal `unset`; to the collectors that is the same
 * as no credential at all.
 */
export const UNSET = "unset";

export function secret(raw) {
  const value = text(raw);
  return value === null || value === UNSET ? null : value;
}

/**
 * The Search Console key is the service account JSON itself, not a path: a
 * Cloud Run secret arrives as a value. A value that is not JSON is treated as
 * missing and logged, since the alternative is a 500 on every search card.
 */
export function parseServiceAccountKey(raw, log = console) {
  const value = secret(raw);
  if (value === null) return null;
  try {
    const key = JSON.parse(value);
    if (typeof key.client_email !== "string" || typeof key.private_key !== "string") {
      log.error("GSC_SA_KEY is JSON but not a service account key (no client_email or private_key); treating as unset");
      return null;
    }
    return key;
  } catch {
    log.error("GSC_SA_KEY is not JSON; it must be the service account key's content, not a path; treating as unset");
    return null;
  }
}

/**
 * The YouTube Analytics credential (2026-11-01): the channel owner's consent as JSON
 * `{ client_id, client_secret, refresh_token }`, written into Secret Manager by
 * admin/tools/youtube-consent.mjs and never typed by hand. Anything else is logged (the
 * shape, never the value) and treated as missing, as the Search Console key is.
 */
export function parseOAuth(raw, log = console) {
  const value = secret(raw);
  if (value === null) return null;
  try {
    const oauth = JSON.parse(value);
    const fields = ["client_id", "client_secret", "refresh_token"];
    if (oauth === null || typeof oauth !== "object" || fields.some((f) => typeof oauth[f] !== "string" || oauth[f].trim() === "")) {
      log.error("YOUTUBE_OAUTH is JSON but not { client_id, client_secret, refresh_token }; treating as unset");
      return null;
    }
    return { client_id: oauth.client_id.trim(), client_secret: oauth.client_secret.trim(), refresh_token: oauth.refresh_token.trim() };
  } catch {
    log.error("YOUTUBE_OAUTH is not JSON; run admin/tools/youtube-consent.mjs to write it; treating as unset");
    return null;
  }
}

/**
 * `GAMES_LOG`, the games' telemetry as `<project>.<dataset>` (a linked log dataset, its view
 * `_AllLogs`): `{ project, dataset }`, or null when unset or, logged, when it is anything else.
 */
export function parseGamesLog(raw, log = console) {
  const value = text(raw);
  if (value === null) return null;
  const match = /^([a-z][a-z0-9-]{4,28}[a-z0-9])\.([A-Za-z0-9_]+)$/.exec(value);
  if (match === null) {
    log.error("GAMES_LOG is not <project>.<dataset>; treating as unset");
    return null;
  }
  return { project: match[1], dataset: match[2] };
}

export function readConfig(env = process.env, log = console) {
  const siteUrl = text(env.SITE_URL, "https://csarko.sh").replace(/\/+$/, "");
  return {
    adminEmails: parseAllowlist(env.ADMIN_EMAILS),
    firebaseProject: text(env.FIREBASE_PROJECT, text(env.GOOGLE_CLOUD_PROJECT)),
    visits: { dataset: text(env.VISITS_DATASET, ""), historyDataset: text(env.VISITS_HISTORY_DATASET, ""), historyUntil: text(env.VISITS_HISTORY_UNTIL, "") || null },
    games: parseGamesLog(env.GAMES_LOG, log),
    gsc: { key: parseServiceAccountKey(env.GSC_SA_KEY, log), property: text(env.GSC_PROPERTY, "sc-domain:csarko.sh") },
    youtube: { key: secret(env.YOUTUBE_KEY), handle: text(env.YOUTUBE_HANDLE, "csarkosh") },
    // The channel owner's OAuth consent, for YouTube Analytics (the Films card, 2026-11-01).
    youtubeAnalytics: parseOAuth(env.YOUTUBE_OAUTH, log),
    github: { token: secret(env.GITHUB_TOKEN), owner: text(env.GITHUB_OWNER, DEFAULT_GITHUB_OWNER) },
    psiKey: secret(env.PSI_KEY),
    // The finance page: the AWS role the service assumes by web identity federation (no key
    // stored) and the Google ID token's audience it trusts, the local escape hatch, the GCP
    // billing export's dataset and table, the film ledgers' bucket, and whether the Modal job
    // exists (Terraform sets MODAL_CONFIGURED=1 with it; the job writes the snapshot itself).
    // There is no spend goal (Cyrus, 2026-10-30).
    finance: {
      awsRoleArn: text(env.AWS_COST_ROLE_ARN),
      awsAudience: text(env.AWS_COST_AUDIENCE),
      awsLocal: env.AWS_COST_LOCAL === "1",
      billingDataset: text(env.BILLING_DATASET, ""),
      billingTable: text(env.BILLING_TABLE, ""),
      ledgersBucket: text(env.FILM_LEDGERS_BUCKET),
      modalConfigured: env.MODAL_CONFIGURED === "1",
    },
    fal: { adminKey: secret(env.FAL_ADMIN_KEY) },
    // Donations (Cyrus, 2026-10-30): a restricted Stripe key, read-only on balance transactions, charges and payouts.
    stripe: { key: secret(env.STRIPE_KEY) },
    // Tips by door (Cyrus, 2026-10-30): the write key that makes the month's prices, the bucket the public prices object goes in and the donate site's address.
    donate: { bucket: text(env.DONATE_BUCKET), url: text(env.DONATE_URL, "https://donate.csarko.sh"), stripeWriteKey: secret(env.STRIPE_WRITE_KEY) },
    siteUrl,
    sitemapUrl: text(env.SITEMAP_URL, `${siteUrl}/sitemap.xml`),
    hostingSite: text(env.HOSTING_SITE, "csarko-sh"),
    allowedOrigins: list(env.ALLOWED_ORIGINS, DEFAULT_ALLOWED_ORIGINS),
    snapshotInvoker: text(env.SNAPSHOT_INVOKER),
    serviceUrl: text(env.SERVICE_URL),
    projectId: text(env.GOOGLE_CLOUD_PROJECT),
    port: Number(text(env.PORT, "8080")),
  };
}
