/** @jest-environment node */
import * as eventsRoute from '@/app/api/events/route';
import HomeRoute from '@/app/page';
import * as legacyEvents from '../events-route';
import HomePage from '../home-page';

jest.mock('../home-page', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../events-route', () => ({
  __esModule: true,
  GET: jest.fn(),
  POST: jest.fn(),
}));

// The other tests here import the legacy files directly, so they would pass
// even if a route file stopped serving them.
describe('the route files that serve the legacy code', () => {
  it('/ renders the public dashboard', () => {
    expect(HomeRoute).toBe(HomePage);
  });

  it('/api/events answers GET and POST', () => {
    expect(eventsRoute.GET).toBe(legacyEvents.GET);
    expect(eventsRoute.POST).toBe(legacyEvents.POST);
  });
});
