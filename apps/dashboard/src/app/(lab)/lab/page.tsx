import Link from 'next/link';

const PAGES = [
  { href: '/chat', name: 'Agent chat' },
  { href: '/feature-development/discovery', name: 'Feature discovery' },
  { href: '/feature-development/in-progress', name: 'In-progress features' },
  { href: '/reflexion', name: 'Reflexion loop' },
  { href: '/design-review', name: 'Design review' },
  { href: '/skills/roles', name: 'Skills by role' },
  { href: '/skills/new', name: 'New skill' },
  { href: '/skills/solutioning', name: 'Solutioning' },
  { href: '/skills/aristotle', name: 'Aristotle' },
  { href: '/lab/settings', name: 'Lab settings' },
];

export default function LabPage() {
  return (
    <div className="max-w-2xl mx-auto px-6 py-12 space-y-6">
      <h1 className="text-3xl font-bold text-foreground">Lab</h1>
      <p className="text-muted-foreground">
        Features that are off on the public site.
      </p>
      <ul className="space-y-2">
        {PAGES.map(({ href, name }) => (
          <li key={href}>
            <Link href={href} className="text-blue-500 hover:underline">
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
