/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

import { getServerSession } from 'next-auth';
import LabSettingsPage from '../page';

const ANSWERS: Record<string, unknown> = {
  '/api/settings/api-keys': { hasClaudeKey: true, preferredModel: 'gemini' },
  '/api/settings/model-routing': {
    modelRouting: { planner: 'gemini-3.8-flash' },
  },
  '/api/settings/keys-status': { gemini: false },
  '/api/projects': { projects: [] },
};
const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => ({
  ok: true,
  json: async () => ANSWERS[url],
}));
const saved = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => ({ url, body: JSON.parse(String(init?.body)) }));

const open = async (role: string) => {
  (getServerSession as jest.Mock).mockResolvedValue({
    user: { id: 'u1', role },
  });
  render(await LabSettingsPage());
  await screen.findByRole('button', { name: 'Set as Default' });
};
const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent);

describe('the lab settings page', () => {
  beforeEach(() => {
    fetchMock.mockClear();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('shows a developer every lab section', async () => {
    await open('DEVELOPER');
    expect(tabs()).toEqual([
      'API Keys',
      'Orchestrator Defaults',
      'Project Models',
      'Integrations',
      'Setup Guide',
    ]);
  });

  it('hides the project sections from other roles', async () => {
    await open('PM');
    expect(tabs()).toEqual([
      'API Keys',
      'Orchestrator Defaults',
      'Setup Guide',
    ]);
  });

  it('saves the default provider through the lab route', async () => {
    await open('PM');
    fireEvent.click(screen.getByRole('button', { name: 'Set as Default' }));
    await waitFor(() =>
      expect(saved()).toEqual([
        {
          url: '/api/settings/model-routing',
          body: { preferredModel: 'claude' },
        },
      ])
    );
  });

  it('loads and saves the model of each role, and names a missing key', async () => {
    await open('PM');
    fireEvent.click(screen.getByRole('tab', { name: 'Orchestrator Defaults' }));

    const planner = await screen.findByLabelText('Planner Agent Model');
    expect(planner).toHaveValue('gemini-3.8-flash');
    expect(screen.getByText(/No Gemini key/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() =>
      expect(saved()).toEqual([
        {
          url: '/api/settings/model-routing',
          body: {
            modelRouting: {
              planner: 'gemini-3.8-flash',
              implementer: '',
              auditor: '',
              adjudicator: '',
            },
          },
        },
      ])
    );
  });
});
