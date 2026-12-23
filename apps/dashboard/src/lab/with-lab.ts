import { labEnabled } from '@/lab-flag';

/**
 * Wraps a lab route handler so it answers 404 while the lab is off. Layouts do
 * not run for route handlers, so each one needs this.
 */
export const withLab =
  <Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) =>
  async (...args: Args): Promise<Response> =>
    labEnabled()
      ? handler(...args)
      : Response.json({ message: 'Not found' }, { status: 404 });
