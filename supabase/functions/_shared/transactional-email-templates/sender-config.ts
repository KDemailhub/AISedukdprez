// Shared sender identity for all outgoing email in this project.
// Keep both call sites (React Email templates + database HTML templates) in sync.

export const SITE_NAME = 'Kartik Dholakia'
// Verified sender subdomain FQDN delegated to Lovable's nameservers.
export const SENDER_DOMAIN = 'info.edu.inkd.snaponbraces.com'
// Domain shown in the From: header (cosmetic).
export const FROM_DOMAIN = 'info.edu.inkd.snaponbraces.com'
// Bare address only — no display name in the From: header.
export const FROM_ADDRESS = `noreply@${FROM_DOMAIN}`
