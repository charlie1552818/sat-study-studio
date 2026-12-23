import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = Buffer.from('RSE1', 'ascii');
const ITERATIONS = 210000;
const KEY_LEN = 32;
const SALT_LEN = 16;
const IV_LEN = 12;

const rootDir = process.cwd();
const outRoot = path.join(rootDir, 'public', 'docs-enc');
const vaultMetaPath = path.join(outRoot, 'vault.json');
const authCheckPath = path.join(outRoot, 'auth-check.enc');
const srcJsonPath = path.join(rootDir, 'docs-source', 'code-bundle.json');
const outEncPath = path.join(outRoot, 'code-bundle.json.enc');

const password = process.env.RESEARCH_STUDIO_PASS || '';
if (!password) {
  console.error('Missing RESEARCH_STUDIO_PASS environment variable.');
  process.exit(1);
}

if (!fs.existsSync(vaultMetaPath) || !fs.existsSync(authCheckPath) || !fs.existsSync(srcJsonPath)) {
  console.error('Missing vault metadata, auth sentinel, or docs-source/code-bundle.json.');
  process.exit(1);
}

const existingVault = JSON.parse(fs.readFileSync(vaultMetaPath, 'utf8'));
const salt = Buffer.from(existingVault.saltHex, 'hex');
const derivedKey = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, ITERATIONS, KEY_LEN, 'sha256');

const authBytes = fs.readFileSync(authCheckPath);
const authIv = authBytes.subarray(8 + SALT_LEN, 8 + SALT_LEN + IV_LEN);
const authCt = authBytes.subarray(8 + SALT_LEN + IV_LEN, authBytes.length - 16);
const authTag = authBytes.subarray(authBytes.length - 16);
const dec = crypto.createDecipheriv('aes-256-gcm', derivedKey, authIv);
dec.setAuthTag(authTag);
const checkJson = JSON.parse(Buffer.concat([dec.update(authCt), dec.final()]).toString('utf8'));
if (!checkJson.ok) {
  console.error('Auth sentinel check failed.');
  process.exit(1);
}

const plain = fs.readFileSync(srcJsonPath);
const iv = crypto.randomBytes(IV_LEN);
const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
const tag = cipher.getAuthTag();
const header = Buffer.alloc(4 + 4 + SALT_LEN + IV_LEN);
MAGIC.copy(header, 0);
header.writeUInt32BE(ITERATIONS, 4);
salt.copy(header, 8);
iv.copy(header, 8 + SALT_LEN);
const outBuf = Buffer.concat([header, encrypted, tag]);
fs.writeFileSync(outEncPath, outBuf);

console.log(`Encrypted code-bundle.json (${(plain.length / 1024).toFixed(1)} KB -> ${(outBuf.length / 1024).toFixed(1)} KB).`);
