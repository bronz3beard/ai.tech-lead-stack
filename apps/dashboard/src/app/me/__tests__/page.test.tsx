import DashboardPage from '@/legacy/dashboard-page';
import MePage from '../page';

jest.mock('@/legacy/dashboard-page', () => ({
  __esModule: true,
  default: jest.fn(),
}));

describe('/me', () => {
  it('renders today’s dashboard view', () => {
    expect(MePage).toBe(DashboardPage);
  });
});
