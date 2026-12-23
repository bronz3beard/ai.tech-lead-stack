import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';
import LabLayout, { dynamic } from '../layout';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

describe('lab layout', () => {
  afterEach(() => {
    process.env.LAB = 'on';
  });

  it('shows the page when the lab is on', () => {
    render(<LabLayout>lab page</LabLayout>);
    expect(screen.getByText('lab page')).toBeInTheDocument();
    expect(notFound).not.toHaveBeenCalled();
  });

  it('calls notFound when the lab is off', () => {
    process.env.LAB = 'off';
    expect(() => render(<LabLayout>lab page</LabLayout>)).toThrow(
      'NEXT_NOT_FOUND'
    );
  });

  it('is decided per request, not at build time', () => {
    expect(dynamic).toBe('force-dynamic');
  });
});
