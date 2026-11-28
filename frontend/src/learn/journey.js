// NetLearn: builds a step-by-step "packet journey" for one request, for teaching.
import * as N from '../engine/index.js';
import { esc } from '../lib/escape.js';

'use strict';

// Anycast DNS infrastructure: the same IP is announced from many cities;
// routing delivers you to the nearest copy.
const ROOT_SITES = [
  ['Ashburn', 39.0, -77.5], ['Los Angeles', 34.05, -118.2], ['Miami', 25.8, -80.2], ['São Paulo', -23.5, -46.6],
  ['London', 51.5, -0.1], ['Amsterdam', 52.4, 4.9], ['Frankfurt', 50.1, 8.7], ['Johannesburg', -26.2, 28.0],
  ['Dubai', 25.2, 55.3], ['Mumbai', 19.1, 72.9], ['Singapore', 1.35, 103.8], ['Tokyo', 35.7, 139.7], ['Sydney', -33.9, 151.2],
];
const TLD_SITES = [
  ['Ashburn', 39.0, -77.5], ['Los Angeles', 34.05, -118.2], ['London', 51.5, -0.1], ['Amsterdam', 52.4, 4.9],
  ['Singapore', 1.35, 103.8], ['Tokyo', 35.7, 139.7], ['São Paulo', -23.5, -46.6], ['Sydney', -33.9, 151.2], ['Johannesburg', -26.2, 28.0],
];
const AUTH_SITES = [
  ['Ashburn', 39.0, -77.5], ['Frankfurt', 50.1, 8.7], ['Singapore', 1.35, 103.8], ['São Paulo', -23.5, -46.6],
  ['Sydney', -33.9, 151.2], ['Mumbai', 19.1, 72.9], ['Tokyo', 35.7, 139.7],
];

// Default infrastructure when the player hasn't designed anything yet.
const PRESETS = {
  streamflix: { regions: ['iad', 'fra', 'bom', 'sin', 'gru'], edges: ['sfo', 'lhr', 'nrt', 'syd', 'jnb', 'dxb', 'qro'] },
  ridenow: { regions: ['iad', 'pdx', 'fra', 'bom', 'sin', 'gru', 'syd'], edges: [] },
  rendercloud: { regions: ['arn', 'yul', 'pdx', 'sin'], edges: [] },
};

const SERVICE = {
  streamflix: {
    host: 'play.streamflix.com', req: 'GET /title/8812/seg-001.m4s HTTP/2', respBytes: 600000, respDesc: 'first 600 KB video segment',
    work: 'Looks up the title in the catalogue cache (Redis, 0.5 ms), reads the segment from object storage, and streams it back.',
    kind: 'data',
  },
  ridenow: {
    host: 'ws.ridenow.app', req: 'WebSocket frame {"driver":91,"lat":…,"lng":…}', respBytes: 220, respDesc: '220-byte update with nearby drivers',
    work: 'Writes the driver’s new position into an in-memory geo index, finds riders within 2 km, and pushes them the update.',
    kind: 'realtime',
  },
  rendercloud: {
    host: 'api.rendercloud.ai', req: 'POST /v1/render {"prompt":"a lighthouse at dusk"}', respBytes: 350000, respDesc: '350 KB rendered PNG',
    work: 'Queues the job, a GPU runs the image model (most of the time is here), the result is written to storage and returned.',
    kind: 'compute',
  },
};

const MSS = 1460;      // bytes of payload per TCP segment (1500 MTU − 40 header bytes)
const INIT_CWND = 10;  // TCP initial congestion window, in segments

function genericService(sc) {
  const slug = (sc.brand || 'myservice').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'myservice';
  const k = sc.kindKey || 'web';
  const REQ = { web: 'GET /api/v1/feed HTTP/2', data: 'GET /media/clip-01/seg-001.m4s HTTP/2', compute: 'POST /v1/jobs {"input":…}', realtime: 'frame {"type":"update",…}' };
  const WORK = {
    web: 'Runs the API handler, reads a few rows from the database and a cached value from Redis, and renders JSON.',
    data: 'Finds the file in the cache or object storage and streams the bytes back.',
    compute: 'Queues the job and runs it on the accelerator; most of the time is spent computing.',
    realtime: 'Updates in-memory state and pushes the change to everyone subscribed.',
  };
  return {
    host: `api.${slug}.com`, req: REQ[k], respBytes: Math.max(200, Math.round(sc.respKB * 1000)),
    respDesc: `${sc.respKB >= 1 ? Math.round(sc.respKB) + ' KB' : Math.round(sc.respKB * 1000) + '-byte'} response`,
    work: WORK[k], kind: k === 'web' ? 'data' : k,
  };
}

function nearestOf(list, p) {
  let best = null;
  for (const [name, lat, lng] of list) {
    const d = N.distKm(p, { lat, lng });
    if (!best || d < best.d) best = { name, lat, lng, d };
  }
  return best;
}
function ipFrom(prefix, key) {
  let h = 7;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${prefix}.${(h % 240) + 10}`;
}
function slowStartRounds(bytes) {
  const segs = Math.ceil(bytes / MSS);
  let cwnd = INIT_CWND, sent = 0, rounds = 0;
  while (sent < segs) { sent += cwnd; cwnd *= 2; rounds++; }
  return { segs, rounds };
}
function rtt(a, b, lastMile) { return N.legInfo(a, b, lastMile).rtt; }

function build(opts) {
  const sc = opts.sc || N.SCENARIOS[opts.scId];
  const svc = SERVICE[sc.id] || genericService(sc);
  // Place names are plain text (rendered with textContent or esc()). Step text/titles are HTML,
  // so the user-typed brand goes in escaped, and DNS names use a safe [a-z0-9] slug.
  const brandHtml = esc(sc.brand);
  const slug = (sc.brand || 'myservice').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'myservice';
  const city = N.CITIES.find((c) => c.id === opts.cityId);
  const dns = opts.dns || N.DEFAULT_DNS;

  // ---- Infrastructure: player's design if it has regions, otherwise a preset ----
  let nodes = (opts.nodes || []).filter((n) => !n.down);
  let usingDesign = nodes.some((n) => n.type === 'region');
  if (!usingDesign) {
    const p = PRESETS[sc.id] || { regions: ['iad', 'fra', 'bom', 'sin', 'gru', 'syd'], edges: sc.edgesAllowed ? ['sfo', 'lhr', 'nrt', 'jnb', 'dxb'] : [] };
    nodes = p.regions.map((s) => ({ ...N.newRegion(s), count: 4, lb: true, algo: 'least', size: 'L' })).concat(p.edges.map(N.newEdge));
  }
  const regions = nodes.filter((n) => n.type === 'region');
  let region;
  if (dns.policy === 'simple' && usingDesign) region = regions[0];
  else {
    let allowed = regions;
    if (sc.residency && city.eu) { const eu = regions.filter((r) => N.siteById(r.site).eu); if (eu.length) allowed = eu; }
    region = allowed.slice().sort((a, b) => rtt(city, N.siteById(a.site), true) - rtt(city, N.siteById(b.site), true))[0];
  }
  const regionSite = N.siteById(region.site);
  let edge = null;
  if (sc.edgesAllowed) {
    const edges = nodes.filter((n) => n.type === 'edge');
    for (const e of edges) {
      const s = N.siteById(e.site);
      if (rtt(city, s, true) < rtt(city, regionSite, true) && (!edge || rtt(city, s, true) < rtt(city, N.siteById(edge.site), true))) edge = e;
    }
  }
  const edgeSite = edge ? N.siteById(edge.site) : null;
  const front = edgeSite || regionSite; // where the client's connection lands

  // ---- Places shown on the globe ----
  const off = (p, dl, dg) => ({ lat: p.lat + dl, lng: p.lng + dg });
  const rootSrv = nearestOf(ROOT_SITES, city);
  const tldSrv = nearestOf(TLD_SITES, city);
  const authSrv = nearestOf(AUTH_SITES, city);
  const places = {
    user: { ...city, name: `You (${city.name})`, kind: 'user', ip: '192.168.1.23 → 203.0.113.' + (40 + (city.id.length * 7) % 50) },
    resolver: { ...off(city, 0.9, 1.1), name: `ISP resolver (${city.name})`, kind: 'dns', ip: ipFrom('100.64.0', city.id) },
    root: { lat: rootSrv.lat, lng: rootSrv.lng, name: `Root server (${rootSrv.name})`, kind: 'dns', ip: '198.41.0.4 (anycast)' },
    tld: { lat: tldSrv.lat + 0.6, lng: tldSrv.lng - 0.8, name: `.com TLD server (${tldSrv.name})`, kind: 'dns', ip: '192.5.6.30 (anycast)' },
    auth: { lat: authSrv.lat - 0.7, lng: authSrv.lng + 0.9, name: `${sc.brand} DNS (${authSrv.name})`, kind: 'dns', ip: '205.251.192.1 (anycast)' },
    region: { lat: regionSite.lat, lng: regionSite.lng, name: `${sc.brand} region (${regionSite.name})`, kind: 'region', ip: ipFrom('192.0.2', region.site) },
  };
  if (edgeSite) places.edge = { lat: edgeSite.lat, lng: edgeSite.lng, name: `CDN edge (${edgeSite.name})`, kind: 'edge', ip: ipFrom('198.51.100', edge.site) };
  const frontKey = edgeSite ? 'edge' : 'region';
  const frontIp = places[frontKey].ip;
  const publicIp = places.user.ip.split(' → ')[1];

  // ---- Latencies ----
  const toResolver = 9;                                // last mile + ISP hop
  const rRoot = rtt(places.resolver, places.root, false);
  const rTld = rtt(places.resolver, places.tld, false);
  const rAuth = rtt(places.resolver, places.auth, false);
  const leg = N.legInfo(city, front, true);
  const R = leg.rtt;
  const back = edgeSite ? N.legInfo(edgeSite, regionSite, false) : null;
  const sizeKey = region.size || 'M';
  const procBase = sc.procMs * (sc.speedMatters ? N.SIZES[sizeKey].speed : 1);
  const dbMs = svc.kind === 'compute' ? 2 : 1.2;
  const cacheMiss = !!opts.cacheMiss;
  const viaOrigin = !edgeSite || cacheMiss;
  const ss = slowStartRounds(svc.respBytes);
  const algo = opts.algo || region.algo || 'least';
  const poolSize = Math.max(2, Math.min(6, region.lb ? region.count : 1));

  const steps = [];
  const S = (o) => steps.push(o);
  const pk = (l2, l3, l4, l7) => [
    { layer: '7 · Application', v: l7 },
    { layer: '4 · Transport', v: l4 },
    { layer: '3 · Network (IP)', v: l3 },
    { layer: '2 · Link (Ethernet/Wi-Fi)', v: l2 },
  ];

  S({
    key: 'start', title: `You open ${brandHtml}`, ms: 0, cat: null,
    text: `Your app needs to reach <b>${svc.host}</b>. Computers don’t route by names, only by numbers, so before anything else it needs the server’s <b>IP address</b>. Your phone has a <b>private</b> IP (192.168.1.23) that only means something inside your home network.`,
    concept: ['IP address', 'A number that identifies a device on a network, like a postal address. IPv4 looks like 203.0.113.57. Private ranges (192.168.x.x, 10.x.x.x) are reused in every home and office and never appear on the public internet.'],
    active: ['device'], arcs: [], focus: ['user'],
    packet: pk('—', 'src 192.168.1.23 (private)', '—', `"Where is ${svc.host}?"`),
  });

  S({
    key: 'nat', title: 'Your router translates your address (NAT)', ms: 1, cat: 'Local network',
    text: `Packets leave your phone over Wi-Fi to your home router. The router swaps your private source address for the household’s <b>public IP ${publicIp}</b>, remembering the mapping so replies find their way back to you. This is <b>NAT</b>. Every hop in your house uses <b>MAC addresses</b> (Layer 2) to move the frame to the next device.`,
    concept: ['NAT (Network Address Translation)', 'Lets many devices share one public IP. The router rewrites the source IP/port on the way out and reverses it on the way back. It exists largely because there aren’t enough IPv4 addresses for every device.'],
    active: ['device', 'router'], arcs: [], focus: ['user'],
    packet: pk('src a4:83:e7:… → dst router 3c:22:fb:…', `src 192.168.1.23 → rewritten to ${publicIp}`, 'UDP src 51034 → dst 53', `DNS query: A ${svc.host}?`),
  });

  if (opts.dnsCached) {
    S({
      key: 'dnscache', title: 'DNS answer already cached', ms: 0, cat: 'DNS',
      text: `You looked up ${svc.host} recently, so the answer (<b>${frontIp}</b>) is still in your device’s cache. It stays valid until its <b>TTL</b> (${dns.ttl}s) runs out. No DNS travel at all: 0 ms.`,
      concept: ['TTL (Time To Live)', 'How long a DNS answer may be cached. Long TTLs mean fewer lookups (faster, cheaper); short TTLs mean that when a server dies and DNS changes, users switch over sooner.'],
      active: ['device'], arcs: [], focus: ['user'],
      packet: pk('—', '—', '—', `cache: ${svc.host} → ${frontIp} (TTL left: ${Math.round(dns.ttl * 0.6)}s)`),
    });
  } else {
    S({
      key: 'resolver', title: 'Ask the DNS resolver', ms: toResolver, cat: 'DNS',
      text: `Your device asks your ISP’s <b>recursive resolver</b> (${places.resolver.ip}), a server in ${city.name} whose job is to chase down answers. DNS uses <b>UDP port 53</b>: one small packet each way, no handshake. The resolver doesn’t have it cached, so it starts at the top of the DNS tree.`,
      concept: ['DNS (Domain Name System)', 'The internet’s phone book: turns names into IP addresses. It is a tree: root → top-level domain (.com) → the domain’s own authoritative servers.'],
      active: ['device', 'router', 'isp', 'resolver'], arcs: [['user', 'resolver']], focus: ['user', 'resolver'],
      packet: pk(`→ ISP gateway`, `src ${publicIp} → dst ${places.resolver.ip}`, 'UDP 51034 → 53', `QUERY A ${svc.host}`),
    });
    S({
      key: 'root', title: `Root server in ${rootSrv.name}`, ms: rRoot, cat: 'DNS',
      text: `The resolver asks a <b>root server</b>: “who handles .com?” The root doesn’t know ${svc.host}, but refers it onward. There are only 13 root addresses, yet hundreds of physical copies: the same IP is announced from many cities (<b>anycast</b>), so routing delivers you to the nearest one, here ${rootSrv.name} (${Math.round(rRoot)} ms round trip).`,
      concept: ['Anycast', 'One IP address announced from many locations at once. Internet routing (BGP) sends each packet to the “closest” copy. It’s how DNS roots and CDNs stay fast and survive outages.'],
      active: ['resolver', 'internet', 'root'], arcs: [['resolver', 'root']], focus: ['resolver', 'root'],
      packet: pk('…', `src ${places.resolver.ip} → dst 198.41.0.4`, 'UDP → 53', `QUERY A ${svc.host} → REFERRAL: .com is at a.gtld-servers.net`),
    });
    S({
      key: 'tld', title: `.com TLD server in ${tldSrv.name}`, ms: rTld, cat: 'DNS',
      text: `Next: the <b>.com top-level-domain server</b>. It still doesn’t know the final IP, but knows which servers are <b>authoritative</b> for ${slug}.${svc.host.split('.').pop()}, and refers the resolver there.`,
      concept: ['Top-level domain (TLD)', 'The last part of a name: .com, .org, .ai, .uk… Each TLD has its own registry servers that point to every domain’s name servers.'],
      active: ['resolver', 'internet', 'tld'], arcs: [['resolver', 'tld']], focus: ['resolver', 'tld'],
      packet: pk('…', `src ${places.resolver.ip} → dst 192.5.6.30`, 'UDP → 53', `REFERRAL: ask ns1.${slug}-dns.net`),
    });
    const geo = dns.policy === 'geo' || !usingDesign;
    S({
      key: 'auth', title: geo ? 'Authoritative DNS picks the nearest server (GeoDNS)' : 'Authoritative DNS answers',
      ms: rAuth, cat: 'DNS',
      text: geo
        ? `${brandHtml}’s own DNS is <b>authoritative</b>: it has the real answer. It uses <b>GeoDNS</b>: seeing the query came from a resolver in ${city.name}, it returns the IP of the closest healthy ${edgeSite ? 'CDN edge' : 'region'}: <b>${frontIp}</b> (${places[frontKey].name.replace(/^.*\(/, '').replace(')', '')}). TTL ${dns.ttl}s. The resolver caches this and passes it back to you.`
        : `${brandHtml}’s DNS uses a <b>simple</b> record: everyone in the world gets the same IP, <b>${frontIp}</b> in ${regionSite.name}, no matter where they are. Easy to run, but distant users pay for it on every round trip.`,
      concept: geo
        ? ['GeoDNS / latency-based routing', 'The DNS server answers differently depending on where the question comes from, steering each user to a nearby, healthy server. If a region fails its health checks, DNS stops handing out its IP.']
        : ['A record', 'The basic DNS record: name → IPv4 address. One A record with one IP sends all users to one place.'],
      active: ['resolver', 'internet', 'auth'], arcs: [['resolver', 'auth'], ['resolver', 'user']], focus: ['resolver', 'auth'],
      packet: pk('…', `src 205.251.192.1 → dst ${places.resolver.ip}`, 'UDP 53 → …', `ANSWER ${svc.host} A ${frontIp} TTL ${dns.ttl}`),
    });
  }

  // Traceroute-style hops to the front server
  const hopList = [];
  const hopNames = ['home router', `${city.name} ISP gateway`, 'ISP core router', 'internet exchange (IXP)', 'transit backbone', 'backbone', 'subsea / long-haul link', 'backbone', `${(edgeSite || regionSite).name} border router`, `${brandHtml} edge router`];
  const nh = leg.hops;
  for (let i = 0; i < nh; i++) {
    const frac = (i + 1) / nh;
    const nm = i === 0 ? hopNames[0] : i === nh - 1 ? hopNames[9] : i === nh - 2 ? hopNames[8] : hopNames[Math.min(7, 1 + Math.floor(((i - 1) / Math.max(1, nh - 3)) * 7))];
    hopList.push({ n: i + 1, name: nm, ip: i === 0 ? '192.168.1.1' : ipFrom(i < 3 ? '100.64.1' : i > nh - 3 ? '192.0.2' : '203.0.113', city.id + i), ms: (i === 0 ? 1.2 : N.LAST_MILE_RTT + frac * leg.propOneWay * 2 + (i + 1) * 2 * N.HOP_MS).toFixed(1) });
  }

  {
    S({
      key: 'route', title: 'How packets travel: routing hop by hop', ms: 0, cat: null,
      text: `Now the app knows ${frontIp}. Packets don’t fly straight there: each <b>router</b> looks at the destination IP, picks the next hop from its routing table, and decrements the packet’s <b>TTL</b> by one (so lost packets can’t loop forever). This path has <b>${nh} hops</b> over about <b>${Math.round(leg.routeKm).toLocaleString()} km</b> of fiber, because cables detour around coasts and oceans. Light in glass covers ~200 km per ms, so one round trip is <b>${R.toFixed(1)} ms</b>. Every step that needs a reply pays this again.`,
      concept: ['Router & RTT', 'A router forwards packets between networks using the destination IP. Round-trip time (RTT) is how long a packet takes to go there and back: distance plus per-hop processing. It’s the unit of network cost.'],
      active: ['router', 'isp', 'internet'], arcs: [['user', frontKey]], focus: ['user', frontKey],
      hops: hopList,
      packet: pk('rewritten at every hop', `src ${publicIp} → dst ${frontIp} · TTL 64 → ${64 - nh}`, '—', '—'),
    });
  }

  if (!opts.reuse) {
    S({
      key: 'tcp', title: 'TCP handshake: SYN, SYN-ACK, ACK', ms: R, cat: 'Connect',
      text: `Before sending data, TCP sets up a reliable connection to <b>${frontIp}:443</b>: your device sends <b>SYN</b>, the server answers <b>SYN-ACK</b>, you reply <b>ACK</b> (and can send data right after). That costs <b>one full round trip (${R.toFixed(1)} ms)</b>. TCP numbers every byte so lost packets get resent and data arrives in order.`,
      concept: ['TCP vs UDP', 'TCP (Layer 4) is reliable and ordered: handshake, acknowledgements, retransmits. UDP is fire-and-forget: faster, used by DNS, games and video calls. Ports (443, 53…) say which program a packet is for.'],
      active: ['device', 'internet', frontKey === 'edge' ? 'edge' : 'lb'], arcs: [['user', frontKey]], focus: ['user', frontKey],
      packet: pk('…', `src ${publicIp} → dst ${frontIp}`, 'TCP 51040 → 443 [SYN] seq=0 · [SYN,ACK] seq=0 ack=1 · [ACK]', '—'),
    });
    S({
      key: 'tls', title: 'TLS handshake: encryption and identity', ms: R, cat: 'Connect',
      text: `HTTPS adds <b>TLS 1.3</b> on top of TCP. Your device sends <b>ClientHello</b> (supported ciphers + a key share); the server replies with <b>ServerHello</b>, its key share, and a <b>certificate</b> for *.${svc.host.split('.').slice(1).join('.')} signed by a trusted authority. Both sides derive the same secret key. Another <b>round trip: ${R.toFixed(1)} ms</b>. Now nobody on those ${nh} hops can read or tamper with the data.`,
      concept: ['TLS / HTTPS', 'Encrypts traffic and proves the server is who it claims to be (via its certificate). TLS 1.3 needs 1 round trip; older TLS 1.2 needed 2. Resumed sessions can skip it.'],
      active: ['device', 'internet', frontKey === 'edge' ? 'edge' : 'lb'], arcs: [['user', frontKey]], focus: ['user', frontKey],
      packet: pk('…', `src ${publicIp} → dst ${frontIp}`, 'TCP 51040 → 443', 'TLS 1.3 ClientHello → ServerHello + Certificate + Finished'),
    });
  } else {
    S({
      key: 'reuse', title: 'Connection already open', ms: 0, cat: 'Connect',
      text: `${svc.kind === 'realtime' ? 'The WebSocket' : 'An HTTP/2 connection'} to ${frontIp} is already open from earlier (<b>keep-alive</b>), so the TCP and TLS handshakes are skipped. This is why apps keep connections open: it saves ${(2 * R).toFixed(0)} ms per request here.`,
      concept: ['Keep-alive / connection reuse', 'Reusing one TCP+TLS connection for many requests avoids paying handshake round trips again. HTTP/2 and WebSockets lean on this heavily.'],
      active: ['device', 'internet', frontKey === 'edge' ? 'edge' : 'lb'], arcs: [['user', frontKey]], focus: ['user', frontKey],
      packet: pk('…', `src ${publicIp} → dst ${frontIp}`, 'TCP 51040 → 443 (established)', '—'),
    });
  }

  const reqText = `The encrypted request travels the same path: <b>${svc.req}</b>.`;
  if (edgeSite) {
    S({
      key: 'edge', title: cacheMiss ? 'CDN edge: cache MISS' : 'CDN edge: cache HIT', ms: cacheMiss ? R + back.rtt : R + sc.edgeProcMs, cat: 'Request',
      text: `${reqText} It lands at the <b>CDN edge in ${edgeSite.name}</b>, a small cache server near you. ` + (cacheMiss
        ? `This segment isn’t cached yet (a <b>miss</b>), so the edge fetches it from the origin region in ${regionSite.name}: an extra <b>${back.rtt.toFixed(1)} ms</b> round trip over ${Math.round(back.km).toLocaleString()} km, then it keeps a copy for the next viewer.`
        : `It already has this popular segment (a <b>hit</b>, ~${Math.round(sc.cacheHit * 100)}% of requests), so it answers directly in ${sc.edgeProcMs} ms. The origin region in ${regionSite.name} isn’t involved at all.`),
      concept: ['CDN (Content Delivery Network)', 'Cache servers spread around the world that keep copies of popular files close to users. Great for data-intensive services: most bytes never cross an ocean.'],
      active: cacheMiss ? ['internet', 'edge', 'lb'] : ['internet', 'edge'], arcs: cacheMiss ? [['user', 'edge'], ['edge', 'region']] : [['user', 'edge']], focus: cacheMiss ? ['user', 'edge', 'region'] : ['user', 'edge'],
      packet: pk('…', `src ${publicIp} → dst ${frontIp}${cacheMiss ? ` · then ${frontIp} → ${places.region.ip}` : ''}`, 'TCP → 443', `${svc.req} · X-Cache: ${cacheMiss ? 'MISS' : 'HIT'}`),
    });
  } else {
    S({
      key: 'req', title: 'The request crosses the internet', ms: R, cat: 'Request',
      text: `${reqText} It goes out and the first byte of the answer comes back: one more round trip, <b>${R.toFixed(1)} ms</b>, plus whatever the server spends working (next steps).`,
      concept: ['Encapsulation', 'Each layer wraps the one above: your HTTP request sits inside TLS, inside a TCP segment, inside an IP packet, inside an Ethernet/Wi-Fi frame. Routers only look at the IP layer; only the destination opens the rest.'],
      active: ['device', 'internet', 'lb'], arcs: [['user', 'region']], focus: ['user', 'region'],
      packet: pk('…', `src ${publicIp} → dst ${frontIp}`, 'TCP 51040 → 443 [PSH, ACK]', svc.req),
    });
  }

  if (viaOrigin) {
    const pool = [];
    for (let i = 0; i < poolSize; i++) pool.push({ ip: `10.0.${1 + (i % 3)}.${11 + i}`, conns: [42, 37, 51, 29, 44, 33][i], healthy: !(poolSize >= 3 && i === 1) });
    let pick;
    const healthy = pool.filter((p) => p.healthy);
    if (algo === 'least') pick = healthy.slice().sort((a, b) => a.conns - b.conns)[0];
    else pick = healthy[2 % healthy.length];
    const lbOn = region.lb || !usingDesign;
    S({
      key: 'lb', title: lbOn ? 'Load balancer picks a server' : 'No load balancer: straight to one server', ms: lbOn ? N.LB_MS : 0, cat: 'Server',
      text: lbOn
        ? `Inside the ${regionSite.name} data center, the public IP ${places.region.ip} belongs to a <b>load balancer</b>, not a server. It spreads requests across a pool of ${poolSize} servers on <b>private IPs</b> (10.0.x.x). It runs <b>health checks</b> every few seconds: ${poolSize >= 3 ? `<b>10.0.2.12 is failing</b>, so it gets no traffic.` : 'all servers are healthy.'} Using <b>${algo === 'least' ? 'least connections' : 'round robin'}</b>, it sends this request to <b>${pick.ip}</b>${algo === 'least' ? ` (only ${pick.conns} open connections)` : ' (next in turn)'}.`
        : `This region runs a single server with no load balancer, so DNS points straight at it. Simple and cheap, but if this one machine crashes, the region is down, and there’s nowhere to add capacity except a bigger machine.`,
      concept: ['Load balancer (L4 / L7)', 'Spreads traffic across many servers so you can scale horizontally and survive a server dying. L4 balancers route by IP/port; L7 balancers read HTTP (paths, cookies) and can do smarter routing. Algorithms: round robin, least connections, hashing…'],
      active: ['lb', 'servers'], arcs: [], focus: ['region'], pool: lbOn ? pool : null, pick: pick ? pick.ip : null, algo,
      packet: pk('data-center network', `src ${publicIp} → dst ${places.region.ip} → forwarded to ${pick ? pick.ip : '10.0.1.11'}`, 'TCP → 8080 (internal)', svc.req),
    });
    const util = opts.util || 0.55;
    let factor = util < 0.7 ? 1 : 1 + 3 * Math.pow((Math.min(util, 1) - 0.7) / 0.3, 2);
    const queue = procBase * (factor - 1);
    S({
      key: 'server', title: svc.kind === 'compute' ? 'Server: GPU does the heavy lifting' : 'Server: application does the work', ms: procBase + queue + dbMs, cat: 'Server',
      text: `On <b>${pick ? pick.ip : '10.0.1.11'}</b> (${N.SIZES[sizeKey].label}: ${sc.sizeSpec[sizeKey]}): ${svc.work} It also reads from the database or cache on the private network (${dbMs} ms; inside one data center, round trips are sub-millisecond). ` +
        (svc.kind === 'compute' ? `This is <b>compute-intensive</b>: ${Math.round(procBase)} ms of GPU time dwarfs the network. A bigger machine (<b>scaling up</b>) makes each job faster; more machines (<b>scaling out</b>) lets you run more jobs at once.` :
          svc.kind === 'data' ? `This is <b>data-intensive</b>: the work is light (${Math.round(procBase)} ms), but the response is big, so bandwidth and caching matter more than CPU.` :
            `This is <b>real-time</b>: the work is tiny (${Math.round(procBase)} ms), so almost all the delay is network distance. Only being close helps.`) +
        (queue > 1 ? ` The region is ${Math.round(util * 100)}% busy, so the request waited <b>${Math.round(queue)} ms in a queue</b>.` : ''),
      concept: svc.kind === 'compute'
        ? ['Vertical vs horizontal scaling', 'Vertical (scale up): a bigger machine. Simple, makes each job faster, but has a ceiling and is still one point of failure. Horizontal (scale out): more machines behind a load balancer. No ceiling, survives failures, but needs the app to be stateless or share state.']
        : ['Stateless servers', 'If servers keep no user data in memory (it lives in a shared database/cache), any server can handle any request. That’s what makes horizontal scaling and load balancing work.'],
      active: ['servers', 'db'], arcs: [], focus: ['region'],
      packet: pk('data-center network', `${pick ? pick.ip : '10.0.1.11'} → 10.0.9.5 (database)`, 'TCP → 5432 / 6379', svc.kind === 'compute' ? 'GPU job: 1 image · 30 steps' : 'SELECT … / GET title:8812'),
    });
  }

  const extraRounds = Math.max(0, ss.rounds - 1);
  S({
    key: 'resp', title: 'The response comes back', ms: extraRounds * R, cat: 'Response',
    text: `The ${svc.respDesc} is split into <b>${ss.segs.toLocaleString()} packets</b> (max ~1,460 bytes of data each, the Ethernet <b>MTU</b> is 1,500 bytes). TCP doesn’t blast them all at once: <b>slow start</b> sends 10 packets, waits for ACKs, then 20, 40, 80… So this response needs <b>${ss.rounds} round trip${ss.rounds > 1 ? 's' : ''}</b>${extraRounds ? `, ${extraRounds} more than the first byte: <b>+${(extraRounds * R).toFixed(0)} ms</b>. Being close to the server pays off again here` : ', so nothing extra'}. Your router reverses the NAT mapping and hands the data to your phone.`,
    concept: ['MTU, packets & congestion control', 'Data is chopped into packets that fit the link’s MTU (usually 1,500 bytes). TCP’s congestion control (slow start) ramps up the sending rate to avoid overloading the network, which is why big downloads take several round trips and why distance hurts throughput, not just latency.'],
    active: ['internet', 'router', 'device'], arcs: [[frontKey, 'user']], focus: ['user', frontKey],
    packet: pk('router → a4:83:e7:… (your phone)', `src ${frontIp} → dst ${publicIp} → NAT → 192.168.1.23`, `TCP 443 → 51040 · ${ss.segs} segments`, `HTTP 200 · ${(svc.respBytes / 1000).toLocaleString()} KB`),
  });

  // ---- Totals ----
  const cats = ['Local network', 'DNS', 'Connect', 'Request', 'Server', 'Response'];
  const colors = { 'Local network': '#8b9bb8', DNS: '#a77bff', Connect: '#7a5cff', Request: '#4da3ff', Server: '#ffb020', Response: '#2ee6d6' };
  const waterfall = cats.map((c) => ({ cat: c, color: colors[c], ms: steps.filter((s) => s.cat === c).reduce((a, s) => a + s.ms, 0) })).filter((w) => w.ms > 0.05);
  const total = waterfall.reduce((a, w) => a + w.ms, 0);
  S({
    key: 'summary', title: 'The whole journey', ms: 0, cat: null,
    text: `Total: <b>${Math.round(total)} ms</b> from tap to data, over ${Math.round(leg.routeKm).toLocaleString()} km to ${(edgeSite || regionSite).name}. Try changing your city, turning on <b>DNS cached</b> or <b>Connection reused</b>, or forcing a cache miss, and see which bars shrink. Then go to <b>Design</b> mode and change where the servers are.`,
    concept: ['Where the time goes', 'Round trips (DNS, TCP, TLS, request, slow start) multiply distance. Caching (DNS, CDN), connection reuse and servers near users all attack the same enemy: the round trip.'],
    active: [], arcs: [['user', frontKey]].concat(viaOrigin && edgeSite ? [['edge', 'region']] : []), focus: Object.keys(places),
    waterfall, total,
  });

  return { steps, places, waterfall, total, usingDesign, region, edge, R, color: colors, sc, svc };
}

export { build, SERVICE, PRESETS };
