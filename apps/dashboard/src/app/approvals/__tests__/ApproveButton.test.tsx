/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('@simplewebauthn/browser', () => ({ startAuthentication: jest.fn() }));
jest.mock('../actions', () => ({ startApproval: jest.fn(), finishApproval: jest.fn() }));

import { startAuthentication } from '@simplewebauthn/browser';
import { finishApproval, startApproval } from '../actions';
import ApproveButton from '../ApproveButton';

const SHA = 'd'.repeat(40);
const approve = () => fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));

describe('ApproveButton', () => {
  beforeEach(() => jest.clearAllMocks());

  it('approves after the passkey answers and says who approved', async () => {
    (startApproval as jest.Mock).mockResolvedValue({ options: { challenge: 'ch1' } });
    (startAuthentication as jest.Mock).mockResolvedValue({ id: 'cred1', type: 'public-key' });
    (finishApproval as jest.Mock).mockResolvedValue({ approvedBy: 'Ada', approvedAt: new Date('2026-12-19T10:00:00Z') });
    render(<ApproveButton project="Alpha" commit={SHA} />);

    approve();

    expect(await screen.findByRole('status')).toHaveTextContent('Approved by Ada at 2026-12-19T10:00:00.000Z');
    expect(startApproval).toHaveBeenCalledWith({ project: 'Alpha', commit: SHA });
    expect(finishApproval).toHaveBeenCalledWith({ project: 'Alpha', commit: SHA, response: { id: 'cred1', type: 'public-key' } });
  });

  it('shows the server’s reason, such as having no passkey yet', async () => {
    (startApproval as jest.Mock).mockResolvedValue({ error: 'Add a passkey under Settings → Passkeys first.' });
    render(<ApproveButton project="Alpha" commit={SHA} />);

    approve();

    expect(await screen.findByRole('alert')).toHaveTextContent('Settings → Passkeys');
    expect(startAuthentication).not.toHaveBeenCalled();
  });

  it('says nothing was approved when the person cancels on the device', async () => {
    (startApproval as jest.Mock).mockResolvedValue({ options: { challenge: 'ch1' } });
    (startAuthentication as jest.Mock).mockRejectedValue(new Error('NotAllowedError'));
    render(<ApproveButton project="Alpha" commit={SHA} />);

    approve();

    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was approved');
    expect(finishApproval).not.toHaveBeenCalled();
  });
});
