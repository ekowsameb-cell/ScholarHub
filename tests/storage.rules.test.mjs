// Storage rules tests (run with the Firestore tests: cd tests && npm test).
import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { ref, uploadString, getBytes } from 'firebase/storage';

let env;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-scholarhub',
    storage: { rules: readFileSync(new URL('../storage.rules', import.meta.url), 'utf8') },
  });
});
after(async () => env.cleanup());

test('users can upload only their own profile picture', async () => {
  const mine = env.authenticatedContext('u1').storage();
  await assertSucceeds(uploadString(ref(mine, 'avatars/u1.jpg'), png, 'data_url'));
  await assertFails(uploadString(ref(mine, 'avatars/u2.jpg'), png, 'data_url'));
  await assertFails(uploadString(ref(mine, 'avatars/u1.jpg'), 'hello', 'raw', { contentType: 'text/plain' }));
  await assertFails(uploadString(ref(mine, 'other/file.txt'), 'x', 'raw'));
});

test('signed-out visitors cannot read pictures', async () => {
  const anon = env.unauthenticatedContext().storage();
  await assertFails(getBytes(ref(anon, 'avatars/u1.jpg')));
});
