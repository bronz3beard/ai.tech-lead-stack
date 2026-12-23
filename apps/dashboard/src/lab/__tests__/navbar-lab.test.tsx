import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { Navbar } from '@/components/Navbar';

jest.mock('next-auth/react', () => ({
  signOut: jest.fn(),
  useSession: jest.fn(),
}));
jest.mock('next/navigation', () => ({ usePathname: () => '/' }));

const session = (status: string) =>
  (useSession as jest.Mock).mockReturnValue({ data: null, status });

describe('the Lab item in the nav', () => {
  it('is there for a signed-in user when the lab is on', () => {
    session('authenticated');
    render(<Navbar labEnabled />);
    expect(screen.getByRole('link', { name: 'Lab' })).toHaveAttribute(
      'href',
      '/lab'
    );
  });

  // /lab asks for sign-in, like the other items a signed-out visitor never sees.
  it.each([
    ['the visitor is signed out', 'unauthenticated', true],
    ['the lab is off', 'authenticated', false],
  ])('is hidden when %s', (_reason, status, labEnabled) => {
    session(status);
    render(<Navbar labEnabled={labEnabled} />);
    expect(screen.queryByRole('link', { name: 'Lab' })).toBeNull();
  });
});
