export interface DiscordWebhookPayload {
  content?: string;
  embeds?: Array<{
    title?: string;
    description?: string;
    url?: string;
    color?: number;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    image?: { url: string };
    thumbnail?: { url: string };
    footer?: { text: string };
    timestamp?: string;
  }>;
}

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);

/**
 * True only for an https Discord webhook URL. A project owner types the webhook
 * URL into settings and the server POSTs to it, so any other URL would let the
 * owner aim the server at internal services (SSRF).
 */
export function isDiscordWebhookUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.port === '' &&
      DISCORD_HOSTS.has(url.hostname) &&
      url.pathname.startsWith('/api/webhooks/')
    );
  } catch {
    return false;
  }
}

/**
 * Posts to `customUrl` (a project's webhook, which must be a Discord webhook URL)
 * or else to the operator's DISCORD_WEBHOOK_URL. False when nothing was delivered.
 */
export async function sendDiscordNotification(
  payload: DiscordWebhookPayload,
  customUrl?: string
): Promise<boolean> {
  if (customUrl && !isDiscordWebhookUrl(customUrl)) {
    console.warn('Project webhook URL is not a Discord webhook URL. Skipping notification.');
    return false;
  }
  const webhookUrl = customUrl || process.env.DISCORD_WEBHOOK_URL;

  if (!webhookUrl) {
    console.warn(
      'DISCORD_WEBHOOK_URL is not configured. Skipping notification.'
    );
    return false;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      // Never follow a redirect: it could lead the server off Discord to an internal address.
      redirect: 'manual',
    });

    if (!response.ok) {
      console.error(
        'Failed to send Discord notification:',
        await response.text()
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error sending Discord notification:', error);
    return false;
  }
}
