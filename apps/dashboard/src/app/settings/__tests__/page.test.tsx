/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('../actions', () => ({ getSettingsProjects: async () => [] }));
jest.mock('../api-token-actions', () => ({ listApiTokens: async () => [] }));

import { getServerSession } from 'next-auth';
import SettingsPage from '../page';

const open = async (role: string) => {
  (getServerSession as jest.Mock).mockResolvedValue({
    user: { id: 'u1', role },
  });
  render(await SettingsPage());
  await screen.findByText('Personal Information');
};

describe('the settings page', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ email: 'user@example.com' }),
    })) as jest.Mock;
  });
  afterEach(() => {
    delete process.env.LAB;
  });

  it.each(['DEVELOPER', 'ADMIN', 'PM'])(
    'shows a %s only Profile, Projects and Agent Tokens while the lab is off',
    async (role) => {
      await open(role);
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
        'Profile',
        'Projects',
        'Agent Tokens',
      ]);
      expect(screen.queryByRole('link', { name: /lab settings/i })).toBeNull();
    }
  );

  it('links to the lab settings while the lab is on', async () => {
    process.env.LAB = 'on';
    await open('DEVELOPER');
    expect(screen.getByRole('link', { name: /lab settings/i })).toHaveAttribute(
      'href',
      '/lab/settings'
    );
  });
});
