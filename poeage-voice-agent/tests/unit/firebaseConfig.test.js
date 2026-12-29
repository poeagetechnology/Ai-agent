import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const load = () => import('../../src/config/firebase.js');
const KEYS = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID', 'MEASUREMENT_ID'];

describe('firebase config', () => {
  beforeEach(() => {
    vi.resetModules();
    KEYS.forEach((key) => vi.stubEnv(`VITE_FIREBASE_${key}`, ''));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('uses the Poeage project when no environment values are set', async () => {
    const { firebaseConfig, isConfigured } = await load();
    expect(isConfigured).toBe(true);
    expect(firebaseConfig.projectId).toBe('poeage-ai-agent');
  });

  it('never mixes environment values with the default project', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'another-project');
    const { firebaseConfig, missingConfig } = await load();
    expect(firebaseConfig.projectId).toBe('another-project');
    expect(missingConfig).toContain('apiKey');
    expect(firebaseConfig.measurementId).toBeFalsy();
  });

  it('does not start analytics outside production builds', async () => {
    const { startAnalytics } = await load();
    expect(await startAnalytics()).toBeNull();
  });
});
