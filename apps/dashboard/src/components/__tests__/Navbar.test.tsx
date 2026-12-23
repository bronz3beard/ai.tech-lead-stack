import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { Navbar } from '../Navbar';

jest.mock('next-auth/react', () => ({
  signOut: jest.fn(),
  useSession: jest.fn(),
}));
jest.mock('next/navigation', () => ({ usePathname: () => '/me' }));

const signedOut = () =>
  (useSession as jest.Mock).mockReturnValue({
    data: null,
    status: 'unauthenticated',
  });
const signedIn = () =>
  (useSession as jest.Mock).mockReturnValue({
    data: { user: { name: 'Sam', email: 'sam@example.com' } },
    status: 'authenticated',
  });

const pageLinks = () =>
  within(screen.getByRole('list', { name: 'Pages' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

describe('Navbar', () => {
  it('shows a signed-out visitor the public pages and sign in', () => {
    signedOut();
    render(<Navbar labEnabled={false} />);

    expect(pageLinks()).toEqual([
      ['Global', '/'],
      ['How it Works', '/onboarding'],
    ]);
    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/signin'
    );
  });

  it('adds Mine and Settings once signed in', () => {
    signedIn();
    render(<Navbar labEnabled={false} />);

    expect(pageLinks()).toEqual([
      ['Global', '/'],
      ['Mine', '/me'],
      ['How it Works', '/onboarding'],
      ['Settings', '/settings'],
    ]);
    expect(screen.queryByRole('link', { name: 'Sign In' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Mine' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it.each([
    ['signed out', signedOut],
    ['signed in', signedIn],
  ])('has no menu groups when %s', (_state, setSession) => {
    setSession();
    render(<Navbar labEnabled={false} />);

    for (const group of ['Platform', 'Workspace', 'Development', 'Skills']) {
      expect(screen.queryByText(group)).toBeNull();
    }
  });

  it('lists the same pages in the phone menu', () => {
    signedIn();
    render(<Navbar labEnabled={false} />);
    const button = screen.getByRole('button', { name: 'Open main menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['Global', 'Mine', 'How it Works', 'Settings']) {
      expect(screen.getAllByRole('link', { name })).toHaveLength(2);
    }
  });
});
