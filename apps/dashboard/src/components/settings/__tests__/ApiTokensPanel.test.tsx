/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

jest.mock('@/app/settings/api-token-actions', () => ({ createApiToken: jest.fn(), revokeApiToken: jest.fn() }));

import { createApiToken, revokeApiToken, type ApiTokenListItem } from '@/app/settings/api-token-actions';
import ApiTokensPanel from '../ApiTokensPanel';
import NewApiTokenNotice, { COPY_FEEDBACK_MS } from '../NewApiTokenNotice';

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

describe('a token with "Send usage events" covers every project', () => {
  it('says under Project that the token is limited to it, except usage events and approvals', () => {
    render(<ApiTokensPanel projects={projects} initialTokens={[]} />);

    expect(screen.getByLabelText('Project')).toHaveAccessibleDescription(
      /Send usage events and Check review approvals are the exceptions: they cover every project you can access/
    );
  });

  it('shows a note as soon as the scope is ticked, and hides it when unticked', () => {
    render(<ApiTokensPanel projects={projects} initialTokens={[]} />);
    const scope = screen.getByLabelText(/Send usage events/);

    fireEvent.click(scope);
    expect(screen.getByRole('note')).toHaveTextContent('not only the project picked above');

    fireEvent.click(scope);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it.each([['EVENTS_WRITE'], ['APPROVALS_READ']] as const)('says so in the token list too (%s)', (scope) => {
    render(<ApiTokensPanel projects={projects} initialTokens={[{ ...token, scopes: [scope] }]} />);

    expect(screen.getByText('Usage events and approvals: every project you can access')).toBeInTheDocument();
  });

  it('shows the note for Check review approvals too', () => {
    render(<ApiTokensPanel projects={projects} initialTokens={[]} />);

    fireEvent.click(screen.getByLabelText(/Check review approvals/));
    expect(screen.getByRole('note')).toHaveTextContent('not only the project picked above');
  });
});

describe('NewApiTokenNotice copy button', () => {
  const writeText = jest.fn();
  beforeAll(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true }));
  beforeEach(() => {
    jest.useFakeTimers();
    writeText.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('says the token was copied, then goes back to Copy', async () => {
    writeText.mockResolvedValue(undefined);
    render(<NewApiTokenNotice token="tls_secret-value" />);

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy' })));

    expect(writeText).toHaveBeenCalledWith('tls_secret-value');
    expect(screen.getByRole('button', { name: 'Copied ✓' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Token copied to the clipboard.');

    act(() => jest.advanceTimersByTime(COPY_FEEDBACK_MS));
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('says how to copy by hand when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<NewApiTokenNotice token="tls_secret-value" />);

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy' })));

    expect(screen.getByRole('status')).toHaveTextContent('Could not copy');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });
});
