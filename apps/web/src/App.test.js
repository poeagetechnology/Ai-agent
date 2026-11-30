import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

const originalFetch = global.fetch;

beforeEach(() => {
  global.fetch = jest.fn((url) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(url === '/api/setup-status'
      ? {
        adminConfigured: true,
        aiConfigured: true,
        databaseConfigured: true,
        exotelConfigured: true,
        streamAuthConfigured: true,
        outboundCallsEnabled: false,
      }
      : { leads: [] }),
  }));
});

afterEach(() => {
  if (originalFetch) global.fetch = originalFetch;
  else delete global.fetch;
});

test('requires a token before connecting to the private lead workspace', async () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /lead conversations/i })).toBeInTheDocument();
  await screen.findByText(/outbound calling disabled/i);
  expect(screen.getByRole('button', { name: /connect/i })).toBeDisabled();
  expect(screen.getByRole('button', { name: /save opted-in lead/i })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/admin token/i), { target: { value: 'local-admin-token' } });
  expect(screen.getByRole('button', { name: /connect/i })).toBeEnabled();
});
