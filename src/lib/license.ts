import { z } from 'zod';

// License data schema
export const licenseSchema = z.object({
  version: z.string(),
  username: z.string().min(3),
  passwordHash: z.string().optional().default(''),
  passwordSalt: z.string().nullable().optional(),
  expiresAt: z.string(),
  roles: z.array(z.enum(['editor', 'media', 'presenter', 'podcast', 'uploader'])).min(1),
  defaultAdminName: z.string().nullable().optional(),
  allowedCourseIds: z.array(z.string()).nullable().optional(),
  allowedTopicIds: z.array(z.string()).nullable().optional(),
  allowedCourseNames: z.array(z.string()).nullable().optional(),
  allowedTopicNames: z.array(z.string()).nullable().optional(),
  aiCreditsLimit: z.number().nullable().optional(),
  adminName: z.string().nullable().optional(),
  adminDisplayName: z.string().nullable().optional(),
  isSuperAdmin: z.boolean().nullable().optional(),
  viewableAdmins: z.array(z.string()).nullable().optional(),
  createdAt: z.string(),
  issuerId: z.string(),
  signature: z.string(),
});

export type LicenseData = z.infer<typeof licenseSchema>;

export interface LicenseState {
  isValid: boolean;
  data: LicenseData | null;
  error: string | null;
}

export type LicenseRole = 'editor' | 'media' | 'presenter' | 'podcast' | 'uploader';

export function getDefaultAdminName(license: LicenseData | null): string | null {
  if (!license) return null;
  return license.defaultAdminName ?? null;
}

/**
 * Validate a file-based license by sending the file + credentials to the server.
 * All cryptographic verification happens server-side — no secrets in the client.
 */
export async function validateLicenseFile(
  fileContent: string,
  username: string,
  password: string
): Promise<LicenseState> {
  try {
    const content = JSON.parse(fileContent);
    
    if (content.type !== 'inkd-license' && content.type !== 'courseminds-license') {
      return { isValid: false, data: null, error: 'Invalid license file format' };
    }

    // Send credentials to server for verification — server decrypts and validates
    const resp = await fetch('/api/functions/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username, password }),
    });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      return { isValid: false, data: null, error: errData.error || 'Invalid credentials' };
    }

    const { license: licenseData } = await resp.json();
    if (!licenseData) {
      return { isValid: false, data: null, error: 'Server returned no license data' };
    }

    const result = licenseSchema.safeParse(licenseData);
    if (!result.success) {
      return { isValid: false, data: null, error: 'Invalid license structure from server' };
    }

    if (new Date(result.data.expiresAt) < new Date()) {
      return { isValid: false, data: null, error: 'License has expired' };
    }

    return { isValid: true, data: result.data, error: null };
  } catch {
    return { isValid: false, data: null, error: 'Failed to read license file' };
  }
}

/**
 * Verify password is no longer done client-side.
 * This is kept for backward compat but always returns false — use server login instead.
 */
export async function verifyLicensePassword(_password: string, _license: LicenseData): Promise<boolean> {
  // Password verification now happens server-side only
  return false;
}

export function hasRole(license: LicenseData | null, role: LicenseRole): boolean {
  if (!license) return false;
  return license.roles.includes(role);
}

// Access-scope checks live in `LicenseContext` (`canAccessCourse` / `canAccessTopic`).
// The previous duplicates here were unused and applied a different (name-based) rule.

export function getAiCreditsLimit(license: LicenseData | null): number | null {
  if (!license) return null;
  return license.aiCreditsLimit ?? null;
}

export function getAdminName(license: LicenseData | null): string | null {
  if (!license) return null;
  return license.adminName ?? license.defaultAdminName ?? license.username ?? null;
}

export function isSuperAdmin(license: LicenseData | null): boolean {
  if (!license) return false;
  return license.isSuperAdmin === true;
}

export function getViewableAdmins(license: LicenseData | null): string[] | null {
  if (!license) return null;
  return license.viewableAdmins ?? null;
}

// In-memory cache populated by LicenseContext on every identity load.
// Replaces the old sessionStorage-backed license blob now that auth lives in
// supabase.auth. Synchronous callers (hooks/components) keep working.
let _currentLicense: LicenseData | null = null;

export function setCurrentLicense(license: LicenseData | null): void {
  _currentLicense = license;
}

export function getLicenseFromSession(): LicenseData | null {
  return _currentLicense;
}

// Kept as no-ops for backwards compatibility with old call-sites.
export function saveLicenseToSession(_license: LicenseData): void {}
export function clearLicenseFromSession(): void { _currentLicense = null; }

// (verifyLicensePassword is defined above and kept for backwards compat.)
