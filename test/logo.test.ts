import { beforeEach, describe, expect, it } from 'vitest';
import { brandKey, brands, brandSite } from '../app/src/core/brands';
import { logoDomain, logoImg, setLogoSite } from '../app/src/core/logo';

beforeEach(() => localStorage.clear());

describe('logoDomain', () => {
  it('knows well-known shops, however a card statement writes them', () => {
    expect(logoDomain('Walmart')).toBe('walmart.com');
    expect(logoDomain('WALMART #1234')).toBe('walmart.com');
    expect(logoDomain('WAL-MART #1234')).toBe('walmart.com');
    expect(logoDomain('Netflix.com')).toBe('netflix.com');
    expect(logoDomain('PAYPAL *SPOTIFY')).toBe('spotify.com');
    expect(logoDomain('McDonald’s')).toBe('mcdonalds.com');
    expect(logoDomain('The Home Depot')).toBe('homedepot.com');
    expect(logoDomain('AT&T')).toBe('att.com');
    expect(logoDomain('El Corte Inglés')).toBe('elcorteingles.es');
  });
  it('knows banks and brands whose website differs from the name', () => {
    expect(logoDomain('Chase Freedom Unlimited')).toBe('chase.com');
    expect(logoDomain('Bank of America Checking')).toBe('bankofamerica.com');
    expect(logoDomain('AMZN Mktp US*2K4')).toBe('amazon.com');
    expect(logoDomain('Whole Foods Market')).toBe('wholefoodsmarket.com');
    expect(logoDomain('Uber Eats')).toBe('ubereats.com'); expect(logoDomain('Uber Trip')).toBe('uber.com');
  });
  it('never turns any other payee’s name into a website to look up', () => {
    for (const name of ['SQ *BEAN THERE COFFEE', 'Big Box Store', 'Corner Market', 'cornermarket.com', 'Jane Example', 'Dr. Example Dental', 'Transfer to savings for the trip in May', '12345', '']) {
      expect(logoDomain(name)).toBe(''); expect(logoImg(name)).toBe('');
    }
  });
  it('doesn’t give a person or an everyday word a brand’s logo', () => {
    expect(logoDomain('Ross')).toBe('rossstores.com'); expect(logoDomain('ROSS #0123')).toBe('rossstores.com'); expect(logoDomain('Ross Stores')).toBe('rossstores.com');
    expect(logoDomain('Ross Example')).toBe(''); expect(logoDomain('Apple Hill Farm')).toBe(''); expect(logoDomain('APPLE.COM/BILL')).toBe('apple.com');
  });
  it('uses a website set by hand, including none', () => {
    setLogoSite('Corner Market', 'cornermarket.example.org');
    expect(logoDomain('corner market')).toBe('cornermarket.example.org');
    setLogoSite('Walmart', ''); expect(logoDomain('Walmart')).toBe(''); expect(logoImg('Walmart')).toBe('');
    setLogoSite('Walmart', 'walmart.com');      // the one Money knows needs no saving
    setLogoSite('Corner Shop', 'cornermarket.com', 'Corner Market');
    expect(logoDomain('Corner Market')).toBe(''); expect(logoDomain('Corner Shop')).toBe('cornermarket.com');
    expect(JSON.parse(localStorage.getItem('money.logoSites')!)).toEqual({ 'corner shop': 'cornermarket.com' });
  });
  it('can be turned off', () => {
    expect(String(logoImg('Walmart'))).toContain('src="api/logo/walmart.com"');
    localStorage.setItem('money.logos', 'false');
    expect(logoImg('Walmart')).toBe('');
  });
});

describe('the list of brands', () => {
  it('writes every name the way a payee’s is compared, once, with a website the server accepts', () => {
    expect(brands().size).toBeGreaterThan(700);
    for (const [name, site] of brands()) {
      expect(brandKey(name.replace('!', ''))).toBe(name.replace('!', ''));
      expect(site, name).toMatch(/^[a-z0-9][a-z0-9.-]{0,62}\.[a-z]{2,12}$/);      // (gateway/relay.ts)
      expect(brandSite(name)).toBe(site);
    }
  });
});
