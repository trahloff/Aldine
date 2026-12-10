/**
 * The address policy shared by the client-metadata fetch and git hosts:
 * loopback, private, link-local, metadata and reserved ranges are refused in
 * every spelling, IPv6 forms that carry an IPv4 address inside included
 * (mapped, compatible, 6to4, Teredo, NAT64), and public addresses pass.
 */
import { check } from './assert.mjs';

delete process.env.ALDINE_TEST_ALLOW_LOOPBACK_CIMD;
const { addressBlocked, isBlockedAddress } = await import('../src/oauth/cimd.ts');

for (const ip of [
  '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '192.88.99.1', '224.0.0.1',
  '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::7f00:1', '::127.0.0.1', '::a9fe:a9fe', '::8.8.8.8',
  '2002:7f00:1::', '2002:808:808::1', '2001:0:4136:e378:8000:63bf:80ff:fffe', '2001::1',
  '64:ff9b::7f00:1', '64:ff9b:1::a00:1', 'fec0::1', 'fc00::1', 'fd12::1', 'fe80::1', 'fe80::1%en0', 'ff02::1', '2001:db8::1',
  'not-an-ip', '',
]) check(addressBlocked(ip), `${ip} is refused`);

for (const ip of ['8.8.8.8', '140.82.112.3', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8', '2001:4860::8888']) {
  check(!addressBlocked(ip), `${ip} is public`);
}

process.env.ALDINE_TEST_ALLOW_LOOPBACK_CIMD = '1';
check(!isBlockedAddress('127.0.0.1') && addressBlocked('127.0.0.1'), 'the CIMD test switch opens only isBlockedAddress');
delete process.env.ALDINE_TEST_ALLOW_LOOPBACK_CIMD;

console.log('address policy: ALL PASSED');
