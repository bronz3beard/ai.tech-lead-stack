/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('@simplewebauthn/browser', () => ({ startRegistration: jest.fn() }));
jest.mock('@/app/settings/passkey-actions', () => ({
  startPasskeyRegistration: jest.fn(),
  finishPasskeyRegistration: jest.fn(),
  removePasskey: jest.fn(),
}));

import { startRegistration } from '@simplewebauthn/browser';
import {
  finishPasskeyRegistration,
  removePasskey,
  startPasskeyRegistration,
  type PasskeyListItem,
} from '@/app/settings/passkey-actions';
import PasskeysPanel from '../PasskeysPanel';

const passkey: PasskeyListItem = {
  id: 'cred1',
  name: 'Work laptop',
  deviceType: 'multiDevice',
  backedUp: true,
  createdAt: new Date('2026-12-18T00:00:00Z'),
  lastUsedAt: null,
};

function addNamed(name: string) {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
}

describe('PasskeysPanel', () => {
  beforeEach(() => jest.clearAllMocks());

  it('adds a passkey after the device answers', async () => {
    (startPasskeyRegistration as jest.Mock).mockResolvedValue({ options: { challenge: 'c1' } });
    (startRegistration as jest.Mock).mockResolvedValue({ id: 'cred1', type: 'public-key' });
    (finishPasskeyRegistration as jest.Mock).mockResolvedValue({ item: passkey });
    render(<PasskeysPanel initialPasskeys={[]} />);

    addNamed('Work laptop');

    expect(await screen.findByRole('button', { name: /Remove Work laptop/ })).toBeInTheDocument();
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: 'c1' } });
    expect(finishPasskeyRegistration).toHaveBeenCalledWith({ name: 'Work laptop', response: { id: 'cred1', type: 'public-key' } });
  });

  it('shows the server’s reason, such as needing a fresh sign-in', async () => {
    (startPasskeyRegistration as jest.Mock).mockResolvedValue({ error: 'Sign in again.' });
    render(<PasskeysPanel initialPasskeys={[]} />);

    addNamed('Phone');

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again.');
    expect(startRegistration).not.toHaveBeenCalled();
  });

  it('says nothing was added when the person cancels on the device', async () => {
    (startPasskeyRegistration as jest.Mock).mockResolvedValue({ options: { challenge: 'c1' } });
    (startRegistration as jest.Mock).mockRejectedValue(new Error('NotAllowedError'));
    render(<PasskeysPanel initialPasskeys={[]} />);

    addNamed('Phone');

    expect(await screen.findByRole('alert')).toHaveTextContent('No passkey was added');
    expect(finishPasskeyRegistration).not.toHaveBeenCalled();
  });

  it('removes a passkey after confirming', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    (removePasskey as jest.Mock).mockResolvedValue({ ok: true });
    render(<PasskeysPanel initialPasskeys={[passkey]} />);

    fireEvent.click(screen.getByRole('button', { name: /Remove Work laptop/ }));

    expect(await screen.findByText('You have no passkeys.')).toBeInTheDocument();
    expect(removePasskey).toHaveBeenCalledWith('cred1');
  });
});
