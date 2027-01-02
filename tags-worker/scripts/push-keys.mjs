// Makes the two keys for push notifications. Run once: npm run push-keys
// Keep them: with new keys, every owner would have to turn phone notifications on again.
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const k = privateKey.export({ format: "jwk" });
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(k.x, "base64url"), Buffer.from(k.y, "base64url")]).toString("base64url");
console.log(`Save both in your password manager, then in Cloudflare:

VAPID_PUBLIC_KEY
${publicKey}

VAPID_PRIVATE_KEY (secret)
${k.d}

npx wrangler secret put VAPID_PUBLIC_KEY --env=""
npx wrangler secret put VAPID_PRIVATE_KEY --env=""`);
