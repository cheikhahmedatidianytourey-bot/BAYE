import crypto from 'node:crypto';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
  if (Buffer.byteLength(input, 'utf8') > 1024) {
    process.stderr.write('Phrase trop longue (maximum 1024 octets).\\n');
    process.exit(1);
  }
});
process.stdin.on('end', () => {
  const phrase = Buffer.from(input, 'utf8');
  if (phrase.length < 32 || phrase.length > 1024) {
    process.stderr.write('La phrase secrète doit contenir entre 32 et 1024 octets.\\n');
    process.exitCode = 1;
    return;
  }
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(phrase, salt, 64, {
    N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024,
  });
  process.stdout.write(
    `scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}\\n`,
  );
  phrase.fill(0);
});
