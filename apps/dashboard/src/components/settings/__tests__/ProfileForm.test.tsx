/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProfileForm from '../ProfileForm';

const fetchMock = jest.fn();

describe('ProfileForm', () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({
        email: 'user@example.com',
        firstName: 'Jane',
        lastName: 'Doe',
        name: 'Jane Doe',
        image: null,
      }),
    });
    global.fetch = fetchMock;
  });

  it('has no model fields and never asks which keys are saved', async () => {
    render(<ProfileForm />);
    await screen.findByText('Personal Information');

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('Orchestrator Defaults')).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/settings/profile',
    ]);
  });

  it('saves only the names', async () => {
    render(<ProfileForm />);
    fireEvent.change(await screen.findByLabelText('First Name'), {
      target: { value: 'Janet' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1];
    expect([url, init.method]).toEqual(['/api/settings/profile', 'PATCH']);
    expect(JSON.parse(init.body)).toEqual({
      firstName: 'Janet',
      lastName: 'Doe',
    });
  });
});
