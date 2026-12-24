# The lab

Features that belong to one toolbox, not to the metrics site: chat, reflexion,
skills, design review, feature development, and the settings they need (API
keys, models, integrations). They are off unless `LAB=on`.

- **Turn it on:** set `LAB=on` in `.env`, then restart the app. On a hosting
  service, set it there and **redeploy**: sign-in and other static pages are
  built with the value they had at build time. Access never depends on the
  build, because the proxy reads `LAB` on every request.
- **Where things go:** code, tests and scripts in `src/lab/`; pages and route
  handlers in `src/app/(lab)/`. `(lab)` is not part of the URL.
- **A new page** needs its path in `src/lab-paths.ts`. **A new route handler**
  is also wrapped in `withLab()`.
- **Tests** that name a lab path go in one of the two lab folders. They run with
  `LAB=on` (`jest.lab-setup.ts`).
