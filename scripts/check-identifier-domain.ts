// CI guard (D-01, SYSTEM_ARCHITECTURE §10): the synthetic login identifier domain must be identical in the
// frontend build and the Edge Functions, and must never change after launch (every login depends on it).
const front = process.env.VITE_AUTH_IDENTIFIER_DOMAIN?.trim();
const edge = process.env.AUTH_IDENTIFIER_DOMAIN?.trim();
const locked = process.env.LOCKED_AUTH_IDENTIFIER_DOMAIN?.trim();   // set once in CI variables after launch

if (!front || !edge) {
  console.error('VITE_AUTH_IDENTIFIER_DOMAIN and AUTH_IDENTIFIER_DOMAIN must both be set');
  process.exit(1);
}
if (front !== edge) {
  console.error(`Identifier domain mismatch: frontend "${front}" vs Edge "${edge}"`);
  process.exit(1);
}
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(front) && !front.endsWith('.local')) {
  console.error(`"${front}" does not look like a domain`);
  process.exit(1);
}
if (locked && locked !== front) {
  console.error(`Identifier domain changed after launch ("${locked}" → "${front}"). This would break every login.`);
  process.exit(1);
}
console.log(`identifier domain OK: ${front}`);
