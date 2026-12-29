/**
 * WhatsApp Cloud API env config. Feature is off cleanly when required secrets
 * are unset (routes return 503 / skip send). Never invent credentials.
 *
 * Zero long em dashes.
 */

export type WhatsAppConfig = {
  verifyToken: string;
  appSecret: string;
  accessToken: string;
  phoneNumberId: string;
  /** Graph API version, e.g. v21.0 */
  graphVersion: string;
  /**
   * When false (default), outbound Graph sends are dry-run logged only.
   * Set WHATSAPP_SEND_ENABLED=true to deliver to real numbers / groups.
   */
  sendEnabled: boolean;
  /** Public origin for /t/<slug> links (defaults to travis.run). */
  publicOrigin: string;
};

function trim(value: string | undefined): string {
  return value?.trim() || "";
}

/** True when webhook verify + receive can run (secret + verify token). */
export function isWhatsAppWebhookConfigured(): boolean {
  return Boolean(trim(process.env.WHATSAPP_VERIFY_TOKEN) && trim(process.env.WHATSAPP_APP_SECRET));
}

/** True when Graph send credentials are present (still gated by sendEnabled). */
export function isWhatsAppSendConfigured(): boolean {
  return Boolean(
    trim(process.env.WHATSAPP_ACCESS_TOKEN) &&
      trim(process.env.WHATSAPP_PHONE_NUMBER_ID),
  );
}

/** Full member feature: webhook secrets + send credentials. */
export function isWhatsAppConfigured(): boolean {
  return isWhatsAppWebhookConfigured() && isWhatsAppSendConfigured();
}

export function getWhatsAppConfig(): WhatsAppConfig | null {
  const verifyToken = trim(process.env.WHATSAPP_VERIFY_TOKEN);
  const appSecret = trim(process.env.WHATSAPP_APP_SECRET);
  if (!verifyToken || !appSecret) return null;

  const sendFlag = trim(process.env.WHATSAPP_SEND_ENABLED).toLowerCase();
  const sendEnabled = sendFlag === "1" || sendFlag === "true" || sendFlag === "yes";

  const origin =
    trim(process.env.BETTER_AUTH_URL)?.replace(/\/$/, "") ||
    trim(process.env.NEXT_PUBLIC_APP_URL)?.replace(/\/$/, "") ||
    "https://travis.run";

  return {
    verifyToken,
    appSecret,
    accessToken: trim(process.env.WHATSAPP_ACCESS_TOKEN),
    phoneNumberId: trim(process.env.WHATSAPP_PHONE_NUMBER_ID),
    graphVersion: trim(process.env.WHATSAPP_GRAPH_VERSION) || "v21.0",
    sendEnabled,
    publicOrigin: origin,
  };
}
