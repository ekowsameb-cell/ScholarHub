import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { escapeHtml, sanitizeLessonHtml } from '../utils/sanitizeHtml';

interface LessonPlanParams {
  topic: string;
  strand: string;
  indicators: string;
  classId: string;
  subjectName: string;
}

/**
 * Generates a lesson plan.
 *
 * The AI call runs in the `generateLessonPlan` Cloud Function so the Gemini API key never ships
 * in the browser bundle (anything in a VITE_* variable is public). The function only answers
 * signed-in staff with a role claim; if it is not deployed, not configured, or the user is not
 * signed in, we fall back to the local NaCCA template below.
 */
export const generateLessonPlan = async (params: LessonPlanParams): Promise<{ content: string; source: 'ai' | 'template' }> => {
  try {
    const callable = httpsCallable<LessonPlanParams, { content: string }>(functions, 'generateLessonPlan');
    const result = await callable(params);
    if (result.data?.content) {
      return { content: sanitizeLessonHtml(result.data.content), source: 'ai' };
    }
  } catch (e) {
    console.info('AI lesson plan unavailable; using the local NaCCA template.', e);
  }

  const topic = escapeHtml(params.topic);
  const strand = escapeHtml(params.strand);
  const indicators = escapeHtml(params.indicators);
  const content = `
    <h4>Starter Activity</h4>
    <p>Introduce the lesson topic "<strong>${topic}</strong>" by engaging the class in a localized mental workout.
    Ask students like Kojo and Ama to simulate a market bargaining scenario at Kejetia or Makola Market, relating it directly to ${strand}.</p>

    <h4>Main Content</h4>
    <p>Examine the indicator <strong>${indicators}</strong>. Write core notes on the board and guide the pupils through step-by-step interactive exercises.
    Break the class into small study circles of 5 to solve local word problem challenges mapped to the GES syllabus.</p>

    <h4>Plenary</h4>
    <p>Wrap up the session with an exit ticket. Ask pupils to write down one real-world application of ${topic} they observe in their local neighborhood on a slip of paper before going home.</p>
  `;
  return { content, source: 'template' };
};
