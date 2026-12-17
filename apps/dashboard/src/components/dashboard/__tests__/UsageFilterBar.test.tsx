/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { UsageFilterBar } from '../UsageFilterBar';

const push = jest.fn();
let currentParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/dashboard',
  useSearchParams: () => currentParams,
}));

const options = {
  actor: ['human', 'agent', 'unknown'],
  origin: ['web', 'mcp'],
  startedBy: ['user', 'agent', 'unverified'],
  domain: ['eng', 'hiring'],
};

describe('UsageFilterBar', () => {
  beforeEach(() => {
    push.mockClear();
    currentParams = new URLSearchParams('project=alpha');
  });

  it('labels every filter and shows the current values', () => {
    render(<UsageFilterBar options={options} values={{ origin: 'mcp' }} />);
    expect(screen.getByLabelText('Run by')).toHaveValue('');
    expect(screen.getByLabelText('Came from')).toHaveValue('mcp');
    expect(screen.getByLabelText('Started by')).toBeInTheDocument();
    expect(screen.getByLabelText('Domain')).toBeInTheDocument();
  });

  it('adds a choice to the URL and keeps the other parameters', () => {
    render(<UsageFilterBar options={options} values={{}} />);
    fireEvent.change(screen.getByLabelText('Started by'), { target: { value: 'unverified' } });
    expect(push).toHaveBeenCalledWith('/dashboard?project=alpha&startedBy=unverified');
  });

  it('removes the parameter when Any is picked', () => {
    currentParams = new URLSearchParams('project=alpha&domain=eng');
    render(<UsageFilterBar options={options} values={{ domain: 'eng' }} />);
    fireEvent.change(screen.getByLabelText('Domain'), { target: { value: '' } });
    expect(push).toHaveBeenCalledWith('/dashboard?project=alpha');
  });

  it('shows a skill drill-down as a chip that clears it', () => {
    currentParams = new URLSearchParams('skill=plan');
    render(<UsageFilterBar options={options} values={{ skill: 'plan' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear the skill filter: plan' }));
    expect(push).toHaveBeenCalledWith('/dashboard?');
  });
});
