const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const failures = [];
const mustContain = [
  'app.disable("x-powered-by")',
  'app.use(helmet(',
  'Permissions-Policy',
  'Cross-Origin-Opener-Policy',
  'express.json({ limit: "2mb"',
  'jwtUser',
  'jwtAdmin',
  'crypto.scrypt',
  'crypto.timingSafeEqual',
  'process.env.JWT_SECRET',
  'file contents do not match',
  'JWT_SECRET must be at least 32 characters in production.',
  'FRONTEND_URL must contain one or more explicit HTTPS origins in production',
  'SITE_URL must use HTTPS in production.',
  '/api/auth/google/config',
  'oauth2.googleapis.com/tokeninfo'
];
for (const x of mustContain) if (!server.includes(x)) failures.push(`Missing security control: ${x}`);
if (!server.includes('Listing payment boundary')) failures.push('Launch promotion listing-payment boundary guard is missing.');
if (!server.includes('app.post("/api/payment/initialize", jwtUser, paymentLimiter, submitFreeLaunchListing)')) failures.push('Legacy payment initialize route is not authenticated.');
if (!server.includes("app.post('/api/payment/renew-listing', jwtUser, paymentLimiter")) failures.push('Renewal endpoint is not authenticated.');
if (/FRONTEND_URL.*\*.*production/i.test(server)) failures.push('Production CORS must not allow wildcard origins.');
for (const f of ['public/login.html','public/signup.html','public/admin.js']) {
  if (!fs.existsSync(path.join(root,f))) failures.push(`Missing security-sensitive file: ${f}`);
}
try { execFileSync(process.execPath, ['--check', path.join(root,'server.js')], {stdio:'pipe'}); } catch { failures.push('server.js syntax check failed.'); }
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('SabiLinka security checks passed.');
