#!/usr/bin/env node
/**
 * One-time setup for a new school: creates the school record and its first Owner account.
 *
 * Run from the functions/ folder with credentials for the Firebase project, e.g. after
 *   gcloud auth application-default login
 * then:
 *   node scripts/bootstrap-owner.js --project scholar-hub-198c5 --school <school-id> \
 *        --name "<School name>" --email <owner email> --owner "<Owner full name>"
 *
 * The Owner then opens the app, enters that email and presses "Set or reset password".
 * Every other account is created from inside the app (Admin registers staff, Owner approves).
 */
const admin = require('firebase-admin');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, cur, i, all) => {
    if (cur.startsWith('--')) pairs.push([cur.slice(2), all[i + 1]]);
    return pairs;
  }, [])
);

const required = ['project', 'school', 'name', 'email', 'owner'];
const missing = required.filter(k => !args[k]);
if (missing.length) {
  console.error(`Missing: ${missing.map(m => `--${m}`).join(' ')}`);
  process.exit(1);
}
if (!/^[a-z0-9-]{3,40}$/.test(args.school)) {
  console.error('--school must be 3-40 lowercase letters, digits or dashes, e.g. "accra-academy".');
  process.exit(1);
}

admin.initializeApp({ projectId: args.project });

(async () => {
  const db = admin.firestore();
  const auth = admin.auth();

  await db.doc(`schools/${args.school}`).set(
    { schoolId: args.school, name: args.name, createdAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  let user;
  try {
    user = await auth.getUserByEmail(args.email);
  } catch (err) {
    if (err.code !== 'auth/user-not-found') throw err;
    user = await auth.createUser({ email: args.email, displayName: args.owner });
  }
  const current = user.customClaims?.schoolId;
  if (current && current !== args.school) {
    throw new Error(`${args.email} already belongs to school "${current}".`);
  }

  await auth.setCustomUserClaims(user.uid, { role: 'Owner', schoolId: args.school });
  await db.doc(`users/${user.uid}`).set(
    { uid: user.uid, fullName: args.owner, email: args.email, phone: '', role: 'Owner', isActive: true, schoolId: args.school },
    { merge: true }
  );

  console.log(`School "${args.name}" (${args.school}) is ready. Owner: ${args.email}`);
  console.log('Next: open ScholarHub, enter that email and press "Set or reset password".');
  process.exit(0);
})().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
