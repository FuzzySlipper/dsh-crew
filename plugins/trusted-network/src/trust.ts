/** Which source addresses count as the trusted network. */
import { BlockList, isIP } from 'node:net'

/** Loopback, private LAN, link-local, and Tailscale (CGNAT and its IPv6 range). */
export const DEFAULT_NETWORKS: readonly string[] = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '100.64.0.0/10',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
]

/** A matcher for CIDR blocks; throws on a malformed entry so a bad config fails at load. */
export function trustedNetworks(cidrs: readonly string[]): (address: string) => boolean {
  const list = new BlockList()
  for (const cidr of cidrs) {
    const [address, bits] = cidr.split('/')
    const family = isIP(address ?? '')
    const prefix = Number(bits)
    if (family === 0 || !Number.isInteger(prefix) || prefix < 0 || prefix > (family === 4 ? 32 : 128)) {
      throw new Error(`dsh-crew-trusted-network: not a CIDR block: ${cidr}`)
    }
    list.addSubnet(address!, prefix, family === 4 ? 'ipv4' : 'ipv6')
  }
  return (raw) => {
    let address = raw.trim()
    if (address.startsWith('[') && address.includes(']')) address = address.slice(1, address.indexOf(']'))
    const zone = address.indexOf('%')
    if (zone >= 0) address = address.slice(0, zone)
    // An IPv4 address carried in IPv6 (::ffff:192.168.1.5) is checked as IPv4.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
    if (mapped) address = mapped[1]!
    const family = isIP(address)
    if (family === 0) return false
    return list.check(address, family === 4 ? 'ipv4' : 'ipv6')
  }
}

/**
 * Whether a request comes from the trusted network: its socket's address is
 * trusted and, when a proxy names earlier hops in X-Forwarded-For, every one of
 * them is too. A request whose source address cannot be seen is not trusted.
 */
export function fromTrustedNetwork(
  trusted: (address: string) => boolean,
  remoteAddress: string | undefined,
  forwardedFor: string | readonly string[] | null | undefined,
): boolean {
  if (!remoteAddress || !trusted(remoteAddress)) return false
  if (forwardedFor == null) return true
  const hops = (typeof forwardedFor === 'string' ? [forwardedFor] : forwardedFor)
    .flatMap(value => value.split(','))
    .map(hop => hop.trim())
  if (hops.some(hop => hop === '')) return false
  return hops.every(hop => trusted(stripPort(hop)))
}

/** X-Forwarded-For entries may carry a port: 1.2.3.4:5678 or [::1]:5678. */
function stripPort(hop: string): string {
  if (hop.startsWith('[')) return hop
  const parts = hop.split(':')
  return parts.length === 2 ? parts[0]! : hop
}
