/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { OutsideProjectsPanel } from '../OutsideProjectsPanel';

let currentParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => currentParams,
}));

const groups = [
  { claimedProjectName: 'not-mine', origin: 'mcp', domain: 'eng', events: 9, costUsd: 0 },
  { claimedProjectName: null, origin: 'web', domain: null, events: 2, costUsd: 0.5 },
];

describe('OutsideProjectsPanel', () => {
  beforeEach(() => {
    currentParams = new URLSearchParams('project=alpha&origin=mcp');
  });

  it('says how many events and how much cost the project views leave out, with a link to them', () => {
    render(<OutsideProjectsPanel groups={groups} outside={false} />);
    expect(screen.getByText(/11 events with no project \(\$0\.5000 LLM cost\) are not counted above/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show events outside your projects' })).toHaveAttribute(
      'href',
      '/dashboard?origin=mcp&outside=1'
    );
  });

  it('shows nothing in the project views when every event has a project', () => {
    const { container } = render(<OutsideProjectsPanel groups={[]} outside={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the groups in the outside view, naming what is missing, with a way back', () => {
    currentParams = new URLSearchParams('outside=1&origin=mcp');
    render(<OutsideProjectsPanel groups={groups} outside />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(rows[1]).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'not-mine', 'An editor (MCP)', 'eng', '9', '$0.0000',
    ]);
    expect(within(rows[2]).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'None given', 'This dashboard', 'Not a skill', '2', '$0.5000',
    ]);
    expect(screen.getByRole('link', { name: 'Back to your projects' })).toHaveAttribute('href', '/dashboard?origin=mcp');
  });
});
