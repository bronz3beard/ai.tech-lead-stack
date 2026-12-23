import { render } from '@testing-library/react';
import { LAB_PATHS } from '@/lab-paths';
import OnboardingPage from '../page';

it('links to no page that is hidden while the lab is off', () => {
  const { container } = render(<OnboardingPage />);
  const hidden = [...container.querySelectorAll('a')]
    .map((link) => link.getAttribute('href') ?? '')
    .filter((href) => LAB_PATHS.some((pattern) => pattern.test(href)));
  expect(hidden).toEqual([]);
});
