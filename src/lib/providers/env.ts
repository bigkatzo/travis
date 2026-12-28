/**
 * Provider configuration probes. Never return secret values.
 */

export function getDuffelAccessToken(): string | null {
  const token =
    process.env.DUFFEL_ACCESS_TOKEN?.trim() ||
    process.env.DUFFEL_TEST_API_KEY?.trim() ||
    "";
  return token || null;
}

export function isDuffelConfigured(): boolean {
  return Boolean(getDuffelAccessToken());
}

export function getNuiteeApiKey(): string | null {
  const key =
    process.env.NUITEE_API_KEY?.trim() ||
    process.env.NUITEE_SANDBOX_API_KEY?.trim() ||
    "";
  return key || null;
}

export function isNuiteeConfigured(): boolean {
  return Boolean(getNuiteeApiKey());
}

export function getGoogleMapsApiKey(): string | null {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim() || "";
  return key || null;
}

export function isGoogleMapsConfigured(): boolean {
  return Boolean(getGoogleMapsApiKey());
}

export function getMapboxAccessToken(): string | null {
  const key = process.env.MAPBOX_ACCESS_TOKEN?.trim() || "";
  return key || null;
}

export function isMapboxConfigured(): boolean {
  return Boolean(getMapboxAccessToken());
}

/** Public Mapbox token safe for browser GL tiles (optional). */
export function getPublicMapboxToken(): string | null {
  const key = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim() || "";
  return key || null;
}

export function providerNotConfiguredResponse(provider: string, message: string) {
  return {
    ok: false as const,
    provider,
    error: message,
  };
}
