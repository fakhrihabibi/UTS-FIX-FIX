// File: generate-keys.js
const crypto = require('crypto');
const fs = require('fs');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

if (!fs.existsSync('keys')) {
  fs.mkdirSync('keys');
}
fs.writeFileSync('keys/id_rsa_priv.pem', privateKey);
fs.writeFileSync('keys/id_rsa_pub.pem', publicKey);
console.log('BERHASIL: Folder "keys" dengan file "id_rsa_priv.pem" dan "id_rsa_pub.pem" telah dibuat.');