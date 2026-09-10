const fs = require('fs');
const crypto = require('crypto');
const readline = require('readline');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, hidden = false) => new Promise(resolve => {
  if (!hidden) return rl.question(q, answer => resolve(answer.trim()));
  const stdin = process.stdin;
  const stdout = process.stdout;
  stdout.write(q);
  const onData = ch => {
    ch = ch.toString();
    if (ch === '\n' || ch === '\r' || ch === '\u0004') {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stdout.write('\n');
      resolve(answer);
    } else if (ch === '\u0003') {
      process.exit(130);
    } else if (ch === '\u007f') {
      answer = answer.slice(0, -1);
    } else {
      answer += ch;
    }
  };
  let answer = '';
  stdin.setRawMode(true);
  stdin.resume();
  stdin.on('data', onData);
});

(async () => {
  const envPath = require('path').join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    console.log('.env already exists. It was left unchanged. Delete it only if you want to recreate it.');
    rl.close();
    return;
  }

  console.log('\nSabiLinka local setup\n');
  console.log('Keep your Brevo API key private. It is written only to this local .env file.\n');

  const brevoKey = await ask('Brevo API key (paste locally; input is hidden): ', true);
  const fromEmail = await ask('Verified Brevo sender email: ');
  const fromName = await ask('Brevo sender name [SabiLinka]: ') || 'SabiLinka';
  const adminEmail = await ask('Admin email [sabilinka12@gmail.com]: ') || 'sabilinka12@gmail.com';
  const adminPassword = await ask('Admin login password (min 8 chars; hidden): ', true);
  if (adminPassword.length < 8) {
    console.error('Admin passwords must be at least 8 characters. No .env was created.');
    rl.close();
    process.exit(1);
  }

  const jwtSecret = crypto.randomBytes(48).toString('base64url');
  const lines = [
    '# Generated locally by npm run setup:local. Never commit this file.',
    'NODE_ENV=development',
    'PORT=10000',
    'DATABASE_URL=postgresql://sabilinka@127.0.0.1:5432/sabilinka',
    'DB_POOL_MAX=10',
    `JWT_SECRET=${jwtSecret}`,
    'JWT_EXPIRES_IN=2h',
    `ADMIN_EMAIL=${adminEmail}`,
    `ADMIN_PASSWORD=${adminPassword}`,
    'SITE_URL=http://localhost:10000',
    'FRONTEND_URL=*',
    `BREVO_API_KEY=${brevoKey}`,
    `BREVO_FROM_EMAIL=${fromEmail}`,
    `BREVO_FROM_NAME=${fromName}`,
    'OTP_TTL_MINUTES=10',
    'OTP_RESEND_SECONDS=60',
    'RESET_TTL_MINUTES=15'
  ];

  fs.writeFileSync(envPath, lines.join('\n') + '\n', { mode: 0o600 });
  console.log('\n.env created successfully with restrictive permissions.');
  console.log('Next: run npm run db:setup, then npm start.\n');
  rl.close();
})();
