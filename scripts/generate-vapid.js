const { generateKeyPairSync } = require('crypto');
const { publicKey, privateKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  publicKeyEncoding: { format: 'jwk' },
  privateKeyEncoding: { format: 'jwk' }
});
const b64 = value => Buffer.from(value, 'base64').toString('base64url');
console.log('VAPID_PUBLIC_KEY=' + b64(publicKey.x));
console.log('VAPID_PRIVATE_KEY=' + b64(privateKey.d));
console.log('VAPID_SUBJECT=mailto:sabilinka12@gmail.com');
