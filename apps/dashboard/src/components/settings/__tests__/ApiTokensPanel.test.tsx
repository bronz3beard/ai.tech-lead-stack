/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('@/app/settings/api-token-actions', () => ({ createApiToken: jest.fn(), revokeApiToken: jest.fn() }));

import { createApiToken, revokeApiToken, type ApiTokenListItem } from '@/app/settings/api-token-actions';
import ApiTokensPanel from '../ApiTokensPanel';

const projects = [{ id: 'p1', name: 'demo-app' }];
const token: ApiTokenListItem = {
  id: 't1',
  name: 'ui-spec agent',
  prefix: 'tls_abcdefgh',
  scopes: ['NOTIFY_DEVS'],
  createdAt: new Date('2026-12-16T00:00:00Z'),
  lastUsedAt: null,
  expiresAt: new Date('2099-01-01T00:00:00Z'),
  project: { id: 'p1', name: 'demo-app' },
};

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'ui-spec agent' } });
  fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'p1' } });
  fireEvent.click(screen.getByLabelText('Notify developers on Discord'));
  fireEvent.click(screen.getByRole('button', { name: 'Create token' }));
}

describe('ApiTokensPanel', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the new token once and adds it to the list', async () => {
    (createApiToken as jest.Mock).mockResolvedValue({ token: 'tls_secret-value', item: token });
    render(<ApiTokensPanel projects={projects} initialTokens={[]} />);

    fillAndSubmit();

    expect(await screen.findByLabelText('New agent token')).toHaveValue('tls_secret-value');
    expect(screen.getByRole('button', { name: /Revoke ui-spec agent/ })).toBeInTheDocument();
  });

  it('shows an inline error when creating fails on the server', async () => {
    (createApiToken as jest.Mock).mockRejectedValue(new Error('database down'));
    render(<ApiTokensPanel projects={projects} initialTokens={[]} />);

    fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be created');
    expect(screen.queryByLabelText('New agent token')).not.toBeInTheDocument();
  });

  it('keeps the token listed and shows an inline error when revoking fails', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    (revokeApiToken as jest.Mock).mockRejectedValue(new Error('network'));
    render(<ApiTokensPanel projects={projects} initialTokens={[token]} />);

    fireEvent.click(screen.getByRole('button', { name: /Revoke ui-spec agent/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be revoked');
    expect(screen.getByRole('button', { name: /Revoke ui-spec agent/ })).toBeInTheDocument();
  });
});
