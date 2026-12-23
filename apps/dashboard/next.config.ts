import type { NextConfig } from 'next';

import fs from 'fs';
import path from 'path';

// Local setups keep one .env at the repo root; Next.js only reads this app's
// folder. Hosted deploys set variables in the platform and have no file here.
// Variables that are already set always win.
const rootEnv = path.resolve(__dirname, '../../.env');
if (fs.existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  transpilePackages: ['@zenithfoundry/tech-lead-stack'],
  /**
   * Required for Vercel to correctly trace files (like Prisma engines) outside this app folder.
   */
  outputFileTracingRoot: path.resolve(__dirname, '../../'),
  /**
   * Skills are read at request time from a computed path, which the tracer
   * cannot follow (fs-service.ts marks it turbopackIgnore), so these routes'
   * deploys would otherwise ship without the skill files they need.
   */
  outputFileTracingIncludes: {
    '/api/skills/aristotle/chat': [
      '../../.ai/skills/aristotle-maieutic-engine.md',
    ],
    // list_skills, get_skill (with policies) and slash-command workflows.
    '/api/chat': [
      '../../.ai/{skills,pm-skills,hr-skills,policies}/*.md',
      '../../.agents/{workflows,pm-workflows,hr-workflows}/*.md',
    ],
  },
  /**
   * Pins Turbopack's workspace root to the monorepo root.
   */
  turbopack: {
    root: path.resolve(__dirname, '../../'),
  },
  serverExternalPackages: [
    '@prisma/client',
    '@prisma/adapter-pg',
    'pg',
    'bcryptjs',
  ],
  experimental: {
    // The proxy runs on almost every request, and Next buffers the body of each
    // one up to this size. It is Next's default, written out so it is visible.
    proxyClientMaxBodySize: '10mb',
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'avatars.githubusercontent.com',
      },
    ],
  },
  /**
   * NOTE: The previous `headers()` block set
   *   Cross-Origin-Embedder-Policy: require-corp
   *   Cross-Origin-Opener-Policy: same-origin
   * on every route. `require-corp` makes the page cross-origin isolated, which
   * blocks ANY cross-origin resource that doesn't send a matching CORP header —
   * including the Vercel Live feedback script AND, critically, the E2B sandbox
   * preview <iframe> (served from *.e2b.app). That prevents the preview from
   * ever rendering. Nothing in this app needs cross-origin isolation
   * (no SharedArrayBuffer / crossOriginIsolated usage), so the headers are
   * removed. If you later need COOP/COEP for a specific feature, scope it to
   * the routes that need it — never to the page that embeds the sandbox iframe.
   */
};

export default nextConfig;
