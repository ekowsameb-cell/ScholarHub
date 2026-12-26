import { vi } from 'vitest';
// Unit tests never talk to Firebase.
vi.mock('../firebase', () => ({ db: {}, auth: {}, storage: {}, functions: {}, default: {} }));
