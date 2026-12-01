import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_NETWORKS, fromTrustedNetwork, trustedNetworks } from '../src/trust.ts'

const trusted = trustedNetworks(DEFAULT_NETWORKS)

test('loopback, LAN and Tailscale sockets are trusted', () => {
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '192.168.1.6', '10.2.3.4', '172.20.0.1', '100.101.102.103', 'fd7a:115c:a1e0::1', 'fe80::1%eth0']) {
    assert.equal(fromTrustedNetwork(trusted, address, undefined), true, address)
  }
})

test('public sockets and unknown sources are not', () => {
  for (const address of ['8.8.8.8', '::ffff:8.8.8.8', '2606:4700::1111', '100.128.0.1', '172.32.0.1', '', 'not-an-ip']) {
    assert.equal(fromTrustedNetwork(trusted, address, undefined), false, address)
  }
  assert.equal(fromTrustedNetwork(trusted, undefined, undefined), false)
})

test('every forwarded hop must be trusted too', () => {
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', '192.168.1.50'), true)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', '100.70.1.2, 192.168.1.6'), true)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', '203.0.113.9'), false)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', '192.168.1.50, 203.0.113.9'), false)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', ['192.168.1.50', '203.0.113.9']), false)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', '192.168.1.50:51234'), true)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', ''), false)
  assert.equal(fromTrustedNetwork(trusted, '127.0.0.1', 'unknown'), false)
})

test('a malformed network fails at load', () => {
  assert.throws(() => trustedNetworks(['192.168.1.0/33']))
  assert.throws(() => trustedNetworks(['lan']))
})
