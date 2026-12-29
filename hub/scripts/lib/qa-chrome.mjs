/** A fresh, loopback-only Chrome profile for public build checks. No browser user state. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export async function withChrome(run, address = process.env.QA_URL || 'http://127.0.0.1:4322') {
  const origin = new URL(address);
  assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname), 'Run against a loopback preview');
  const base = (process.env.SITE_BASE_PATH || '/').replace(/\/$/, '');
  const url = route => new URL(base + route, origin).href;
  const chrome = process.env.BROWSER_PATH || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find(existsSync);
  assert.ok(chrome, 'Set BROWSER_PATH to Chrome');
  const directory = resolve('.local/observatory-qa');
  mkdirSync(directory, { recursive: true });
  const profile = mkdtempSync(join(directory, 'chrome-'));
  const child = spawn(chrome, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  const done = new Promise(resolve => child.on('close', resolve));
  const portFile = join(profile, 'DevToolsActivePort');
  let socket, testError;
  try {
    for (let i = 0; !existsSync(portFile) && i < 150; i++) await wait(100);
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(targets.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const pending = new Map(), events = new Map(), errors = [], requests = [];
    const on = (key, handler) => events.set(key, handler);
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const p = pending.get(message.id);
        if (!p) return;
        pending.delete(message.id);
        if (message.error) p.reject(new Error(message.error.message));
        else p.resolve(message.result);
      } else {
        const { method, params } = message;
        if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
        if (method === 'Network.requestWillBeSent') requests.push(params.request.url);
        events.get(method)?.(params);
      }
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    async function until(expression, ms = 12000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        try { if (await evaluate(expression)) return; }
        catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
        await wait(60);
      }
      throw Error('Timed out at ' + await evaluate('location.href') + ' waiting for ' + expression + '\n' + errors.join('\n'));
    }
    async function go(route) {
      const target = url(route);
      const response = await call('Page.navigate', { url: target });
      assert.ok(!response.errorText, response.errorText);
      await until('location.href === ' + JSON.stringify(target) + ' && document.readyState === "complete"');
    }
    const viewport = (width, height = width < 700 ? 844 : 900) =>
      call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 800 });
    const key = async (key, code, modifiers = 0) => {
      const event = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, windowsVirtualKeyCode: code, modifiers };
      await call('Input.dispatchKeyEvent', key === 'Enter' ? { ...event, type: 'keyDown', text: '\r' } : { ...event, type: 'rawKeyDown' });
      await call('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
    };
    for (const name of ['Page', 'Runtime', 'Network']) await call(name + '.enable');
    return await run({ call, evaluate, viewport, key, go, until, url, errors, requests, on, directory, base });
  } catch (error) {
    testError = error;
    throw error;
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ method: 'Browser.close', id: 0 }));
    socket?.close();
    const timer = setTimeout(() => child.kill(), 12000);
    await done;
    clearTimeout(timer);
    // Chrome may keep a cache handle briefly after the process exits on Windows.
    // Never let cleanup mask a failed assertion or remove a redirected profile.
    try {
      const target = realpathSync(profile);
      assert.equal(dirname(target), realpathSync(directory));
      assert.equal(target, resolve(profile));
      await rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    } catch (error) {
      if (testError) throw new AggregateError([testError, error], 'Browser check and profile cleanup both failed');
      throw error;
    }
  }
}
