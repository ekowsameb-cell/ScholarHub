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
