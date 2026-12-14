const functions = require('firebase-functions/v1');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const admin = require('firebase-admin');
admin.initializeApp();

// Set with:  firebase functions:secrets:set GEMINI_API_KEY
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
// Optional override:  GEMINI_MODEL in functions/.env  (default below)
const GEMINI_MODEL = defineString('GEMINI_MODEL', { default: 'gemini-2.5-flash' });

const STAFF_ROLES = ['Owner', 'Admin', 'Headmaster', 'HOD', 'Teacher'];

exports.sendSystemNotification = functions.firestore
  .document('lessonPlans/{planId}')
  .onUpdate(async (change) => {
    const before = change.before.data();
    const after = change.after.data();

    // Trigger when lesson plan status changes to Approved
    if (before.status !== 'Approved' && after.status === 'Approved') {
      const message = {
        senderId: 'system',
        receiverId: after.teacherId || 'unknown',
        schoolId: after.schoolId || null,
        content: `System Notification: Your lesson plan "${after.title || after.topic || 'Unnamed'}" has been officially approved.`,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        type: 'notification'
      };

      await admin.firestore().collection('messages').add(message);
    }
  });

/**
 * AI lesson-plan generator. Runs server-side so the Gemini key never reaches the browser.
 * Only signed-in staff whose token carries a staff role claim may call it.
 */
exports.generateLessonPlan = onCall(
  { secrets: [GEMINI_API_KEY], region: 'us-central1', maxInstances: 5 },
  async (request) => {
    const role = request.auth?.token?.role;
    if (!request.auth || !STAFF_ROLES.includes(role)) {
      throw new HttpsError('permission-denied', 'Only signed-in teaching staff can generate lesson plans.');
    }

    const clip = (v, n) => String(v ?? '').slice(0, n);
    const p = request.data || {};
    const topic = clip(p.topic, 200);
    if (!topic) throw new HttpsError('invalid-argument', 'A topic is required.');

    const prompt = `Act as a GES (Ghana Education Service) and NaCCA compliant teacher.
Generate a structured lesson plan in HTML format (using ONLY <h4>, <p>, <ul>, <li> and <strong> elements) based on the following:
Subject: ${clip(p.subjectName, 100)}
Class: ${clip(p.classId, 50)}
Topic: ${topic}
Strand: ${clip(p.strand, 200)}
Indicators: ${clip(p.indicators, 500)}

The lesson plan MUST include:
1. A 'Starter Activity' that engages students using a localized Ghanaian school context.
2. 'Main Content' describing a step-by-step teaching methodology with interactive classroom exercises.
3. A 'Plenary' serving as a quick summary check or exit ticket.`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL.value())}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY.value() },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7 },
      }),
    });

    if (!res.ok) {
      console.error('Gemini error', res.status, await res.text());
      throw new HttpsError('unavailable', 'The AI service is not available right now.');
    }

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    // The client sanitizes again before rendering.
    return { content: text.replace(/```html|```/gi, '').trim() };
  }
);

const ALL_ROLES = ['Owner', 'Admin', 'Headmaster', 'HOD', 'Teacher', 'Cashier', 'Parent'];

/**
 * Keeps Firebase Auth in step with the school's `users/{uid}` profiles.
 *
 * Who may write a profile is enforced by firestore.rules (Owner/Admin of the same school; only an
 * Owner may make another Owner). When a profile is active and has an email, this creates or updates
 * the sign-in account with the same uid and sets the `role` + `schoolId` claims the rules and the
 * app rely on. Deactivating or deleting a profile switches the account off. New staff then use
 * "Set or reset password" on the sign-in screen to choose a password.
 */
exports.syncUserAccount = functions.firestore
  .document('users/{uid}')
  .onWrite(async (change, context) => {
    const uid = context.params.uid;
    const after = change.after.exists ? change.after.data() : null;
    const authApi = admin.auth();

    let existing = null;
    try {
      existing = await authApi.getUser(uid);
    } catch (err) {
      if (err.code !== 'auth/user-not-found') throw err;
    }

    if (!after) {
      if (existing) await authApi.updateUser(uid, { disabled: true });
      return;
    }

    const { email, role, schoolId, isActive, fullName } = after;
    if (!schoolId || !ALL_ROLES.includes(role)) {
      console.warn(`users/${uid}: missing schoolId or unknown role; no account change.`);
      return;
    }
    // Never move an existing account to another school from a profile write.
    const currentSchool = existing?.customClaims?.schoolId;
    if (currentSchool && currentSchool !== schoolId) {
      console.error(`users/${uid}: schoolId ${schoolId} does not match the account's ${currentSchool}; refused.`);
      return;
    }

    if (!existing) {
      if (!isActive || !email) return; // pending approval, or nothing to sign in with yet
      await authApi.createUser({ uid, email, displayName: fullName || undefined, disabled: false });
    } else {
      const update = { disabled: !isActive };
      if (email && email !== existing.email) update.email = email;
      if (fullName && fullName !== existing.displayName) update.displayName = fullName;
      await authApi.updateUser(uid, update);
    }

    const claims = existing?.customClaims || {};
    if (claims.role !== role || claims.schoolId !== schoolId) {
      await authApi.setCustomUserClaims(uid, { ...claims, role, schoolId });
      // Make open sessions pick up the new role on their next token refresh.
      await authApi.revokeRefreshTokens(uid);
    }
  });
