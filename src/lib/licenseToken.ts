/**
 * licenseToken — Legacy compatibility shim.
 *
 * Edge functions are now authenticated via the Supabase JWT that the JS
 * client automatically attaches to `supabase.functions.invoke()`. The old
 * `x-license-token` header is no longer needed. These helpers are kept
 * (returning empty values) so legacy call-sites compile unchanged.
 */
export function setLicenseCredentials(_username: string, _password: string) {}
export function clearLicenseCredentials() {}
export function getLicenseToken(): string | null { return null; }
export function getLicenseHeaders(): Record<string, string> { return {}; }
export function appendLicenseTokenToUrl(url: string): string { return url; }
