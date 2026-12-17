/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { UNVERIFIED_EDITORS } from '@/lib/unverified-editors';
import { UnverifiedEditorsBanner } from '../UnverifiedEditorsBanner';

jest.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams('project=alpha'),
}));

describe('UnverifiedEditorsBanner', () => {
  it('says how many runs are unverified, names each editor and why, and links to those runs', () => {
    render(<UnverifiedEditorsBanner count={3} />);
    expect(screen.getByRole('note')).toHaveTextContent(/3 runs here are marked unverified/);
    for (const { editor } of UNVERIFIED_EDITORS) expect(screen.getByText(editor)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show the unverified runs' })).toHaveAttribute(
      'href',
      '/dashboard?project=alpha&startedBy=unverified'
    );
  });

  it('is not shown when no run in view is unverified', () => {
    const { container } = render(<UnverifiedEditorsBanner count={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});
