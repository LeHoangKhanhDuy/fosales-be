import { envSchema } from './env.schema';

const env = {
  DATABASE_URL: 'postgresql://localhost/fosales_test',
  JWT_SECRET: 'x'.repeat(32),
  CORS_ORIGINS: 'https://app.example.com',
  ACCESS_TTL: '15m',
  REFRESH_TTL_REMEMBER: '30d',
  REFRESH_TTL_SESSION: '12h',
};

describe.each(['development', 'production'])('COOKIE_DOMAIN in %s', (mode) => {
  const base = { ...env, NODE_ENV: mode };

  it('defaults to host-only cookies when omitted', () => {
    expect(envSchema.parse(base).COOKIE_DOMAIN).toBeUndefined();
  });

  it.each(['', '   '])('treats %j as omitted', (value) => {
    expect(envSchema.parse({ ...base, COOKIE_DOMAIN: value }).COOKIE_DOMAIN).toBeUndefined();
  });

  it('preserves a configured domain', () => {
    const parsed = envSchema.parse({ ...base, COOKIE_DOMAIN: ' api.example.com ' });
    expect(parsed.COOKIE_DOMAIN).toBe('api.example.com');
  });
});
