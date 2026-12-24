import { authOptions } from '@/lib/auth';

it('asks GitHub for repositories and teams while the lab is on', () => {
  expect(authOptions.providers[0].options).toMatchObject({
    authorization: { params: { scope: 'read:user user:email repo read:org' } },
  });
});
