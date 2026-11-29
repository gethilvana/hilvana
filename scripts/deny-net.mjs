// Preloaded with `node --import ./scripts/deny-net.mjs`: every attempt to reach the network throws.
// Used by the no-network test (decision D32), so "nothing leaves your machine" is checked, not promised.
// Worker threads inherit --import, so code running in workers is covered too. Local child processes
// (the optional LibreOffice engine) are not network and stay allowed.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const attempts = [];
const deny = (what) => () => {
  attempts.push(what);
  const err = new Error(`Network access denied in no-network test: ${what}`);
  err.code = 'HILVANA_NETWORK_DENIED';
  throw err;
};

net.Socket.prototype.connect = deny('net.Socket.connect');
net.connect = net.createConnection = deny('net.connect');
tls.connect = deny('tls.connect');
http.request = http.get = deny('http.request');
https.request = https.get = deny('https.request');
for (const k of ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveTxt', 'resolveSrv', 'resolveMx', 'reverse']) {
  if (typeof dns[k] === 'function') dns[k] = deny(`dns.${k}`);
  if (dns.promises && typeof dns.promises[k] === 'function') dns.promises[k] = deny(`dns.promises.${k}`);
}
globalThis.fetch = deny('fetch');
if (globalThis.WebSocket) globalThis.WebSocket = deny('WebSocket');
globalThis.__hilvanaNetworkAttempts = attempts;
