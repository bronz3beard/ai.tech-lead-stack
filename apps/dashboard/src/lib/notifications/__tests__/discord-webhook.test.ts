import { isDiscordWebhookUrl } from '../discord-webhook';

describe('isDiscordWebhookUrl', () => {
  it.each([
    'https://discord.com/api/webhooks/123/token',
    'https://discordapp.com/api/webhooks/123/token',
    'https://canary.discord.com/api/webhooks/123/token',
  ])('accepts %s', (url) => {
    expect(isDiscordWebhookUrl(url)).toBe(true);
  });

  it.each([
    ['plain http', 'http://discord.com/api/webhooks/123/token'],
    ['an internal address', 'https://169.254.169.254/api/webhooks/1/x'],
    ['a look-alike host', 'https://discord.com.evil.example/api/webhooks/1/x'],
    ['another Discord path', 'https://discord.com/api/users/@me'],
    ['an explicit port', 'https://discord.com:8443/api/webhooks/1/x'],
    ['not a URL', 'discord'],
  ])('refuses %s', (_label, url) => {
    expect(isDiscordWebhookUrl(url)).toBe(false);
  });
});
