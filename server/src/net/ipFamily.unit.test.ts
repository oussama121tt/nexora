// NET.1 — réglages d'ordre des familles d'adresses (IPv4 d'abord), activables par NET_IPV4_FIRST=0.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import dns from 'node:dns';
import net from 'node:net';
import { applyIpFamilyPolicy, ipv4FirstEnabled, IPV4_FIRST_ATTEMPT_TIMEOUT_MS } from './ipFamily.js';

const originalOrder = dns.getDefaultResultOrder();
const originalTimeout = net.getDefaultAutoSelectFamilyAttemptTimeout();

beforeEach(() => {
  dns.setDefaultResultOrder('verbatim');
  net.setDefaultAutoSelectFamilyAttemptTimeout(250);
});

afterEach(() => {
  dns.setDefaultResultOrder(originalOrder);
  net.setDefaultAutoSelectFamilyAttemptTimeout(originalTimeout);
});

describe('réglages de familles d\'adresses', () => {
  it('actif par défaut, désactivé seulement par NET_IPV4_FIRST=0', () => {
    expect(ipv4FirstEnabled({})).toBe(true);
    expect(ipv4FirstEnabled({ NET_IPV4_FIRST: '1' })).toBe(true);
    expect(ipv4FirstEnabled({ NET_IPV4_FIRST: '0' })).toBe(false);
  });

  it('par défaut : IPv4 d\'abord et délai de 2 s par tentative', () => {
    expect(applyIpFamilyPolicy({})).toBe(true);
    expect(dns.getDefaultResultOrder()).toBe('ipv4first');
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(IPV4_FIRST_ATTEMPT_TIMEOUT_MS);
    expect(IPV4_FIRST_ATTEMPT_TIMEOUT_MS).toBe(2000);
  });

  it('NET_IPV4_FIRST=0 : aucun réglage modifié', () => {
    expect(applyIpFamilyPolicy({ NET_IPV4_FIRST: '0' })).toBe(false);
    expect(dns.getDefaultResultOrder()).toBe('verbatim');
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(250);
  });
});
