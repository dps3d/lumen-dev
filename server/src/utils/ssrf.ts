import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal']);

const isPrivateIPv4Parts = (parts: number[]): boolean => {
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 0 && (c === 0 || c === 2)) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 198 && b === 51 && c === 100) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  if (a >= 224) {
    return true;
  }

  return false;
};

const isPrivateIPv4 = (ip: string): boolean => isPrivateIPv4Parts(ip.split('.').map(Number));

const parseIPv6Groups = (ip: string): number[] | null => {
  // Strip optional zone ID (e.g. fe80::1%eth0)
  const clean = ip.toLowerCase().split('%')[0];
  let work = clean;

  // Convert embedded dotted-quad IPv4 suffix (e.g. ::ffff:127.0.0.1) to two 16-bit hex groups
  const lastColon = work.lastIndexOf(':');
  if (lastColon !== -1 && work.slice(lastColon + 1).includes('.')) {
    const ipv4Parts = work.slice(lastColon + 1).split('.').map(Number);
    if (ipv4Parts.length !== 4 || ipv4Parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return null;
    }
    const high = ((ipv4Parts[0] << 8) | ipv4Parts[1]).toString(16);
    const low = ((ipv4Parts[2] << 8) | ipv4Parts[3]).toString(16);
    work = `${work.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = work.split('::');
  if (halves.length > 2) {
    return null;
  }

  const parseSide = (side: string): number[] | null => {
    if (!side) {
      return [];
    }
    const parts = side.split(':');
    const result: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) {
        return null;
      }
      result.push(Number.parseInt(part, 16));
    }
    return result;
  };

  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!left || !right) {
    return null;
  }

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }

  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
};

const isPrivateIPv6 = (ip: string): boolean => {
  const groups = parseIPv6Groups(ip);
  if (!groups) {
    return true;
  }

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  // Unspecified (::) and Loopback (::1)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
    return true;
  }

  // IPv4-mapped (::ffff:0:0/96) — covers both ::ffff:127.0.0.1 and Node's normalized ::ffff:7f00:1
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateIPv4Parts([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]);
  }

  // IPv4-translated (::ffff:0:0:0/96) and IPv4-compatible deprecated (::/96)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && ((g4 === 0xffff && g5 === 0) || (g4 === 0 && g5 === 0))) {
    return isPrivateIPv4Parts([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]);
  }

  // NAT64 well-known prefix (64:ff9b::/96) and local-use (64:ff9b:1::/48)
  if (g0 === 0x0064 && g1 === 0xff9b && ((g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) || g2 === 1)) {
    return true;
  }

  // Discard-only (100::/64)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }

  // Teredo (2001::/32), Benchmarking (2001:2::/48), Documentation (2001:db8::/32)
  if (g0 === 0x2001 && (g1 === 0 || (g1 === 2 && g2 === 0) || g1 === 0x0db8)) {
    return true;
  }

  // 6to4 (2002::/16) — can embed private IPv4 in g1:g2
  if (g0 === 0x2002) {
    return isPrivateIPv4Parts([g1 >> 8, g1 & 0xff, g2 >> 8, g2 & 0xff]);
  }

  // Unique Local Address (fc00::/7)
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local unicast (fe80::/10) and deprecated site-local (fec0::/10)
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) {
    return true;
  }

  // Multicast (ff00::/8)
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  return false;
};

export const isPrivateIp = (address: string): boolean => {
  const version = isIP(address);
  if (version === 4) {
    return isPrivateIPv4(address);
  }
  if (version === 6) {
    return isPrivateIPv6(address);
  }
  return true;
};

export const assertSafeExternalUrl = async (rawUrl: string): Promise<URL> => {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS protocols are allowed');
  }

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Requests to local or internal hostnames are not allowed');
  }

  const ipVersion = isIP(hostname);
  if (ipVersion !== 0) {
    if (isPrivateIp(hostname)) {
      throw new Error('Requests to private or loopback IP addresses are not allowed');
    }
    return parsed;
  }

  if (!hostname.includes('.')) {
    throw new Error('Requests to single-label internal hostnames are not allowed');
  }

  const addresses = await lookup(hostname, { all: true });
  if (addresses.length === 0) {
    throw new Error('Unable to resolve hostname');
  }

  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      throw new Error('Resolved IP address is private or loopback');
    }
  }

  return parsed;
};
