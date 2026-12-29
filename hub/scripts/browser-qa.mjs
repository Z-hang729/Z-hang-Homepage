import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const origin = process.env.QA_URL || "http://127.0.0.1:4322";
const base = (process.env.SITE_BASE_PATH || "/").replace(/\/$/, "");
const root = path.resolve(".local/qa");
mkdirSync(root, { recursive: true });
const browser =
  process.env.BROWSER_PATH ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find(existsSync);
if (!browser)
  throw Error("Set BROWSER_PATH to a Chrome or Chromium executable.");
const child = spawn(
  browser,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=9236",
    `--user-data-dir=${path.join(root, "browser")}`,
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" },
);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
let adminRestore;
try {
  let targets;
  for (let i = 0; i < 60; i++) {
    try {
      targets = await (await fetch("http://127.0.0.1:9236/json/list")).json();
      if (targets.length) break;
    } catch {}
    await pause(200);
  }
  if (!targets?.length) throw Error("Browser debugging unavailable");
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let serial = 0;
  const pending = new Map(),
    errors = [],
    badResponses = [];
  socket.onmessage = (e) => {
    const value = JSON.parse(e.data);
    if (value.id) {
      const p = pending.get(value.id);
      if (!p) return;
      pending.delete(value.id);
      value.error
        ? p.reject(Error(value.error.message))
        : p.resolve(value.result);
    } else if (value.method === "Runtime.exceptionThrown")
      errors.push(value.params.exceptionDetails);
    else if (
      value.method === "Runtime.consoleAPICalled" &&
      value.params.type === "error"
    )
      errors.push(value.params.args.map((a) => a.value || a.description));
    else if (
      value.method === "Network.responseReceived" &&
      value.params.response.status >= 400
    )
      badResponses.push({
        url: value.params.response.url,
        status: value.params.response.status,
      });
  };
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return;
      await pause(100);
    }
    throw Error("Condition timed out: " + expression);
  };
  const go = async (route) => {
    const target = origin + base + route;
    await call("Page.navigate", { url: target });
    await until(
      `location.href === ${JSON.stringify(target)} && document.readyState === 'complete'`,
    );
    await pause(200);
    assert.equal(await evaluate("document.querySelectorAll('main, [role=main]').length"), 1, "Single main landmark at " + route);
  };
  const pressKey = async (key, windowsVirtualKeyCode) => {
    const keyEvent = {key, code: key, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode};
    await call("Input.dispatchKeyEvent", key === "Enter"
      ? {type: "keyDown", ...keyEvent, text: "\r", unmodifiedText: "\r"}
      : {type: "rawKeyDown", ...keyEvent});
    await call("Input.dispatchKeyEvent", {type: "keyUp", ...keyEvent});
  };
  // The dialog closes before its asynchronous close handler restores focus.
  const waitForSearchClose = () => until(`!document.querySelector('#search-dialog').open
    && document.activeElement === document.querySelector('[data-search-open]')
    && document.activeElement.getAttribute('aria-expanded') === 'false'`);
  const screenshot = async (name, full = true) => {
    const result = await call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: full,
    });
    writeFileSync(
      path.join(root, name + ".png"),
      Buffer.from(result.data, "base64"),
    );
  };
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Network.enable");
  await call("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await go("/");
  await evaluate(
    "localStorage.setItem('zh-theme','light');localStorage.setItem('zh-language','en');document.documentElement.dataset.theme='light'",
  );
  await screenshot("home-desktop");
  await screenshot("home-viewport", false);
  assert.equal(
    await evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
  );
  await evaluate("document.querySelector('.theme-toggle').click()");
  assert.equal(
    await evaluate("document.documentElement.dataset.theme"),
    "dark",
  );
  await screenshot("home-dark");
  await call("Page.reload");
  await until(
    "document.readyState==='complete' && document.documentElement.dataset.theme==='dark'",
  );
  await evaluate("document.querySelector('.theme-toggle').click()");
  await evaluate("document.querySelector('[data-search-open]').click()");
  await until("!!document.querySelector('.pagefind-ui__search-input')");
  await evaluate(
    "(()=>{const input=document.querySelector('.pagefind-ui__search-input');input.value='plasma';input.dispatchEvent(new Event('input',{bubbles:true}));})()",
  );
  await until("document.querySelectorAll('.pagefind-ui__result').length>0");
  await until(`[...document.querySelectorAll('.pagefind-ui__result')].some(result =>
    result.querySelector('.pagefind-ui__result-link')?.pathname === ${JSON.stringify(base + '/research/plasma-notebook/')}
    && result.querySelector('.global-search-meta')?.textContent.includes('Demo'))`);
  await screenshot("search");
  await evaluate("document.querySelector('[data-search-close]').click()");
  await waitForSearchClose();
  const courseURL = `${base}/notes/electrodynamics/`;
  for (const language of ["en", "zh-CN"]) {
    await evaluate(`localStorage.setItem('zh-language', ${JSON.stringify(language)})`);
    await go("/");
    await until(`document.documentElement.lang === ${JSON.stringify(language)}`);
    await evaluate("document.querySelector('[data-search-open]').click()");
    await until("document.activeElement?.matches('.pagefind-ui__search-input')");
    for (const term of ["电磁学", "Maxwell"]) {
      await evaluate(`(() => {
        const input = document.querySelector('.pagefind-ui__search-input');
        input.value = ${JSON.stringify(term)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await until(`(() => {
        const message = document.querySelector('.pagefind-ui__message')?.textContent || '';
        return /^(?:[0-9]+ results? for |找到 [0-9]+ 条)/i.test(message.trim())
          && message.includes(${JSON.stringify(term)})
          && [...document.querySelectorAll('.pagefind-ui__result-link')].some(
            (link) => new URL(link.href).pathname === ${JSON.stringify(courseURL)}
          );
      })()`);
      assert.ok(await evaluate(`[...document.querySelectorAll('.pagefind-ui__result')].some(result =>
        result.querySelector('.pagefind-ui__result-link')?.pathname === ${JSON.stringify(courseURL)}
        && !/Demo|示例/.test(result.querySelector('.global-search-meta')?.textContent))`));
    }
    await evaluate("document.querySelector('[data-search-close]').click()");
    await waitForSearchClose();
    await evaluate("document.querySelector('[data-search-open]').click()");
    assert.equal(await evaluate("document.activeElement?.matches('.pagefind-ui__search-input')"), true);
    await evaluate("document.querySelector('[data-search-close]').click()");
    await waitForSearchClose();
  }
  await evaluate("localStorage.setItem('zh-language','en')");
  const archiveCards = "Array.from(document.querySelectorAll('#archive-results > [data-card]'))";
  const cardSlugs = `${archiveCards}.map(card => card.dataset.ownerSlug)`;
  const local = "document.querySelector('[data-filter=title]')";
  const globalInput = "document.querySelector('.pagefind-ui__search-input')";
  const visible = `${archiveCards}.filter(card => !card.hidden).map(card => card.dataset.ownerSlug)`;
  const layout = "document.querySelector('[data-cards]').dataset.layout";
  const reset = "document.querySelector('[data-archive-reset]')";
  const params = "new URL(location.href).searchParams";
  const scope = `document.querySelector('[data-archive-mode] [aria-pressed=true]')?.dataset.entryScope`;
  const empty = "document.querySelector('[data-archive-empty]')";
  const enter = async selector => {
    await evaluate(`document.querySelector('${selector}').focus()`);
    await pressKey("Enter", 13);
  };
  const typeInto = async (input, text) => {
    await evaluate(`${input}.select()`);
    await call("Input.insertText", { text });
  };
  const reload = async () => {
    await evaluate("window.beforeReload = true");
    await call("Page.reload");
    await until("!window.beforeReload && document.readyState === 'complete'");
  };
  for (const kind of ["notes", "projects", "research"]) {
    await go(`/${kind}/`);
    const published = kind === "notes" ? ["electrodynamics"] : [];
    const examples = kind === "notes" ? 1 : 2;
    assert.equal(await evaluate(scope), "published", kind);
    assert.deepEqual(await evaluate(visible), published, kind);
    assert.deepEqual(await evaluate(`(() => {
      const summary = document.querySelector('[data-archive-summary]');
      return [Number(summary.dataset.publishedCount), Number(summary.dataset.exampleCount),
        summary.getClientRects().length > 0, document.querySelector('[data-result-count]').textContent.trim()];
    })()`), [published.length, examples, true, published.length ? "1 entry" : "0 entries"], kind);
    assert.equal(await evaluate(`${archiveCards}.length`), published.length + examples);
    assert.ok(await evaluate(`${archiveCards}.every(card =>
      card.dataset.archiveDemo === String(card.hidden) && card.hidden === !card.getClientRects().length
      && card.hidden === !!card.querySelector('.demo-tag'))`), "Cards and Demo labels agree with the default scope");
    assert.equal(await evaluate(`${empty}.hidden`), Boolean(published.length));
    if (!published.length) {
      assert.ok(await evaluate(`[...${empty}.querySelectorAll('a')].some(a =>
        a.getClientRects().length && a.pathname === ${JSON.stringify(courseURL)})`), `${kind} links to the public course`);
      if (kind === "research") await screenshot("research-empty");
    }
    await enter("[data-entry-scope=examples]");
    assert.equal(await evaluate(`${params}.get('catalog')`), "examples");
    assert.equal(await evaluate(scope), "examples");
    assert.equal(await evaluate(`${visible}.length`), examples);
    assert.ok(await evaluate(`${empty}.hidden && ${archiveCards}.filter(card => !card.hidden)
      .every(card => card.querySelector('.demo-tag')?.getClientRects().length)`), "Examples are visibly labelled");
  }
  await reload();
  assert.equal(await evaluate(scope), "examples");
  await evaluate("history.back()");
  await until(`${scope} === 'published' && !${empty}.hidden && !${params}.has('catalog')`);
  await evaluate("history.forward()");
  await until(`${scope} === 'examples' && ${visible}.length === 2`);
  const editorial = await evaluate(`${archiveCards}.map(card => ({
    slug: card.dataset.ownerSlug, start: card.dataset.researchStart, status: card.dataset.status
  }))`);
  assert.ok(editorial.every(card => /^\d{4}-\d{2}-\d{2}$/.test(card.start)), "Research cards expose their recorded start dates");
  const chronology = [...editorial].sort((a, b) => b.start.localeCompare(a.start));
  await evaluate("document.querySelector('[data-view=timeline]').focus()");
  await pressKey("Enter", 13);
  await until("document.querySelector('[data-cards]').dataset.layout === 'timeline'");
  assert.equal(await evaluate("document.activeElement?.getAttribute('aria-pressed')"), "true");
  assert.equal(await evaluate("document.querySelector('[data-research-timeline-order]').hidden"), false);
  assert.equal(await evaluate("new URL(location.href).searchParams.get('view')"), "timeline");
  assert.deepEqual(await evaluate(cardSlugs), chronology.map(card => card.slug), "Chronological order matches DOM reading order");
  if (chronology.length) {
    const status = chronology[0].status;
    await go(`/research/?catalog=examples&view=timeline&status=${encodeURIComponent(status)}&source=qa`);
    assert.deepEqual(
      await evaluate(`${archiveCards}.filter(card => !card.hidden).map(card => card.dataset.ownerSlug)`),
      chronology.filter(card => card.status === status).map(card => card.slug),
      "Shared timeline restores filters without changing chronological order",
    );
  }
  await evaluate("document.querySelector('[data-view=grid]').click()");
  assert.deepEqual(await evaluate(cardSlugs), editorial.map(card => card.slug), "Grid restores the exact original order");
  assert.equal(await evaluate("new URL(location.href).searchParams.get('view')"), null);
  if (chronology.length) {
    assert.equal(await evaluate("new URL(location.href).searchParams.get('status')"), chronology[0].status);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('source')"), "qa");
  }
  await evaluate(
    "(()=>{const f=document.querySelector('[data-filter=title]');f.value='nonexistent-xyz';f.dispatchEvent(new Event('input',{bubbles:true}));})()",
  );
  assert.equal(
    await evaluate("document.querySelector('[data-empty]').hidden"),
    false,
  );
  await enter("[data-archive-reset]");
  assert.equal(await evaluate(scope), "examples");
  assert.deepEqual(await evaluate(visible), editorial.map(card => card.slug));
  await typeInto(local, "fItS");
  assert.deepEqual(await evaluate(visible), ["tio-image-alignment"]);
  await typeInto(local, "IDL");
  assert.deepEqual(await evaluate(visible), ["tio-image-alignment"], "Tag beyond the first three");
  await typeInto(local, "electron-fluid");
  assert.deepEqual(await evaluate(visible), ["plasma-notebook"]);

  await go("/research/?q=FITS");
  assert.equal(await evaluate(scope), "all");
  assert.deepEqual(await evaluate(visible), ["tio-image-alignment"]);
  const included = "document.querySelector('[data-included-examples]')";
  assert.ok(await evaluate(`${included}.checkVisibility()`));
  assert.equal(await evaluate(`${included}.textContent.trim()`), "(including 1 example)");
  assert.ok(await evaluate("document.querySelector('[data-card]:not([hidden]) .demo-tag')?.getClientRects().length"));
  await enter("[data-entry-scope=published]");
  assert.equal(await evaluate(`${params}.get('catalog')`), "published");
  await reload();
  assert.ok(await evaluate(`${scope} === 'published' && ${local}.value === 'FITS' && !${empty}.hidden`));
  assert.deepEqual(await evaluate(visible), []);
  await enter("[data-archive-reset]");
  assert.equal(await evaluate(`${params}.get('catalog')`), "published");
  await typeInto(local, "FITS");
  assert.deepEqual(await evaluate(visible), [], "A pinned non-demo scope also limits new searches");
  await enter("[data-entry-scope=all]");
  assert.equal(await evaluate(`${params}.get('catalog')`), "all");
  assert.deepEqual(await evaluate(visible), ["tio-image-alignment"]);

  await go("/notes/?tags=Physics&keep=1&keep=2#archive-results");
  await evaluate("history.replaceState({ marker: 42 }, '', location.href)");
  await evaluate(`(() => {
    const subject = document.querySelector('[data-filter=category]');
    subject.value = 'Physics';
    subject.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  assert.equal(await evaluate(`${params}.get('category')`), "Physics");
  await typeInto(local, "电磁");
  await call("Input.insertText", { text: "学" });
  assert.deepEqual(await evaluate(visible), ["electrodynamics"]);
  await evaluate("history.back()");
  await until(`!${params}.has('q') && ${local}.value === ''`);
  await evaluate("history.forward()");
  await until(`${local}.value === '电磁学'`);
  await enter("[data-view=timeline]");
  await reload();
  await until(`${layout} === 'timeline' && ${local}.value === '电磁学'`);
  assert.equal(await evaluate("document.querySelector('[data-filter=category]').value"), "Physics");
  await evaluate("history.back()");
  await until(`${layout} === 'grid' && ${local}.value === '电磁学'`);
  await evaluate("history.forward()");
  await until(`${layout} === 'timeline'`);
  await enter("[data-language-toggle]");
  await until(`document.documentElement.lang === 'zh-CN' && ${reset}.textContent === '清除筛选'`);
  assert.ok(await evaluate(`${local}.getAttribute('aria-label').includes('学科')`));
  assert.ok(await evaluate(`document.querySelector('[data-entry-scope=examples]').textContent.includes('示例')
    && document.querySelector('[data-archive-summary]').textContent.includes('示例')`));
  await enter("[data-search-open]");
  await until(`document.activeElement === ${globalInput}`);
  assert.equal(await evaluate(`${globalInput}.value`), "", "Local q never seeds Pagefind");
  await typeInto(globalInput, "Maxwell");
  await until(`${params}.get('siteQ') === 'Maxwell' && !!document.querySelector('.pagefind-ui__result-link')`);
  await pressKey("Escape", 27);
  await waitForSearchClose();
  assert.deepEqual(await evaluate(visible), ["electrodynamics"]);
  assert.equal(await evaluate(`${params}.get('q')`), "电磁学");
  await typeInto(local, "空间物理");
  await until("document.querySelector('[data-result-count]').textContent === '0 条记录'");
  assert.equal(await evaluate("document.querySelector('[data-empty]').hidden"), false);
  await enter("[data-archive-reset]");
  assert.equal(await evaluate(`document.activeElement === ${local} && ${reset}.hidden`), true);
  assert.equal(await evaluate(scope), "published");
  assert.deepEqual(await evaluate(visible), ["electrodynamics"]);
  assert.deepEqual(await evaluate(`[...${params}]`), [["keep","1"], ["keep","2"], ["view","timeline"], ["siteQ","Maxwell"]]);
  assert.deepEqual(await evaluate("[history.state.marker, location.hash]"), [42, "#archive-results"]);
  await evaluate("history.back()");
  await until(`${local}.value === '空间物理' && !document.querySelector('[data-empty]').hidden`);
  await evaluate("history.forward()");
  await until(`${reset}.hidden && ${local}.value === ''`);
  await typeInto(local, "空间物理");
  assert.deepEqual(await evaluate(visible), ["space-plasma-physics"]);
  assert.equal(await evaluate(scope), "all");
  await until(`${included}.checkVisibility() && ${included}.textContent.includes('其中 1 条示例')`);
  assert.equal(await evaluate("document.querySelector('[data-card]:not([hidden]) .demo-tag').textContent.trim()"), "示例");
  await enter("[data-search-open]");
  await until(`${globalInput}.value === 'Maxwell'`);
  await enter(".pagefind-ui__search-clear");
  await until(`!${params}.has('siteQ') && ${params}.get('q') === '空间物理'`);
  await evaluate("history.back()");
  await until(`${globalInput}.value === 'Maxwell' && ${local}.value === ''`);
  await evaluate("history.forward()");
  await until(`${globalInput}.value === '' && ${local}.value === '空间物理'`);
  await enter("[data-search-close]");
  await waitForSearchClose();
  await enter("[data-language-toggle]");
  await until("document.documentElement.lang === 'en'");
  assert.deepEqual(await evaluate(visible), ["space-plasma-physics"]);
  await enter("[data-entry-scope=examples]");
  await enter("[data-entry-scope=all]");
  await enter("[data-archive-reset]");
  assert.equal(await evaluate(`${params}.get('catalog')`), "all");
  assert.equal(await evaluate(`${visible}.length === ${archiveCards}.length`), true);

  await call("Emulation.setDeviceMetricsOverride", {width: 320, height: 760, deviceScaleFactor: 1, mobile: true});
  await go("/projects/?q=provenance&siteQ=plasma&status=keep#archive-results");
  assert.deepEqual(await evaluate(visible), ["scientific-workflows"]);
  await enter("[data-search-open]");
  await until(`document.activeElement === ${globalInput} && ${globalInput}.value === 'plasma'`);
  await enter("[data-search-close]");
  await waitForSearchClose();
  await enter("[data-view=timeline]");
  await reload();
  await until(`${layout} === 'timeline' && ${local}.value === 'provenance'`);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), true);
  await enter("[data-archive-reset]");
  assert.equal(await evaluate(`${params}.get('status') + '/' + ${params}.get('siteQ')`), "keep/plasma");
  assert.ok(await evaluate(`${scope} === 'published' && !${empty}.hidden && !${visible}.length`));
  await enter("[data-view=grid]");
  await evaluate("history.back()");
  await until(`${layout} === 'timeline' && ${reset}.hidden`);
  await evaluate("history.forward()");
  await until(`${layout} === 'grid'`);
  await typeInto(local, "FITS");
  assert.deepEqual(await evaluate(visible), ["fits-inspector"]);
  assert.ok(await evaluate(`${scope} === 'all' && !${params}.has('catalog')`));
  await typeInto(local, "no-match-xyz");
  assert.ok(await evaluate(`!${empty}.hidden && !${visible}.length`));
  await enter("[data-browse-examples]");
  assert.ok(await evaluate(`${scope} === 'examples' && ${params}.get('catalog') === 'examples'
    && !${params}.has('q') && ${local}.value === '' && ${visible}.length === 2
    && ${params}.get('siteQ') === 'plasma' && location.hash === '#archive-results'`));
  assert.ok(await evaluate("document.activeElement === document.querySelector('[data-card]:not([hidden]) h3 a')"));
  assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
  await evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
  await screenshot("projects-examples-320");
  await go("/research/");
  await enter("[data-language-toggle]");
  await until(`document.documentElement.lang === 'zh-CN' && ${empty}.innerText.includes('暂无非示例研究记录')`);
  assert.ok(await evaluate(`${empty}.querySelector('[data-browse-examples]').innerText === '浏览全部示例'`));
  assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
  await screenshot("research-empty-zh-320");
  await enter("[data-language-toggle]");
  await until(`document.documentElement.lang === 'en' && ${empty}.innerText.includes('No non-demo research entries yet.')`);
  await call("Emulation.setDeviceMetricsOverride", {width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false});
  await go("/notes/space-plasma-physics/");
  assert.ok(await evaluate("document.querySelector('.demo-notice') && !!document.querySelector('.article-kicker .demo-label')"));
  await until("document.querySelector('.katex')");
  await until("document.querySelector('.mermaid svg .node') && document.querySelector('.mermaid svg').textContent.includes('Physical question')");
  await pause(250);
  await screenshot("note-desktop");
  await go("/admin/");
  assert.equal(
    await evaluate("document.querySelector('[data-admin-root]').dataset.local"),
    "false",
  );
  await call("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await go("/notes/");
  await enter("[data-entry-scope=all]");
  assert.equal(await evaluate(`${visible}.length`), 2);
  assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
  await screenshot("notes-all-390");
  await enter("[data-entry-scope=published]");
  await enter("[data-card]:not([hidden]) h3 a");
  await until(`location.pathname === ${JSON.stringify(courseURL)} && document.readyState === 'complete'`);
  assert.equal(await evaluate("document.querySelector('h1').textContent.trim()"), "Electromagnetism");
  assert.equal(await evaluate("document.querySelector('.course-progress progress').value"), 100);
  assert.equal(await evaluate("document.querySelectorAll('[data-file-card] a[download]').length"), 2);
  assert.equal(await evaluate("document.querySelectorAll('.demo-notice, .demo-label, .reading-neighbors a, .related-card').length"),
    0, "The sole public non-example has no example navigation or automatic recommendations");
  await go("/");
  await screenshot("home-mobile");
  await screenshot("home-mobile-viewport", false);
  assert.equal(
    await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"),
    true,
    "Homepage mobile overflow",
  );
  await evaluate("document.querySelector('.menu-toggle').click()");
  assert.equal(
    await evaluate(
      "document.querySelector('.menu-toggle').getAttribute('aria-expanded')",
    ),
    "true",
  );
  assert.equal(
    await evaluate(`(() => {
      const header = document.querySelector('.header-actions');
      const menu = document.querySelector('#main-nav');
      const links = [...menu.querySelectorAll('.mobile-contact')];
      const toolbarLinks = [...header.querySelectorAll('.desktop-contact')];
      return header.getBoundingClientRect().right <= document.documentElement.clientWidth
        && links.length === toolbarLinks.length
        && links.every((link, index) => link.href === toolbarLinks[index].href && link.getClientRects().length > 0)
        && !toolbarLinks.some(link => link.getClientRects().length > 0);
    })()`),
    true,
    "Phone header controls fit and contact links remain available in the expanded navigation",
  );
  await screenshot("mobile-menu");
  for (const route of [
    "/research/",
    "/notes/",
    "/projects/",
    "/about/",
    "/cv/",
    "/publications/",
    "/files/",
    "/notes/electrodynamics/",
    "/notes/space-plasma-physics/",
    "/research/tio-image-alignment/",
    "/research/tio-image-alignment/plan/",
    "/research/tio-image-alignment/workspace/",
    "/research/health/",
    "/experiments/",
    "/provenance/",
    "/admin/",
  ]) {
    await go(route);
    assert.equal(
      await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"),
      true,
      "Mobile overflow at " + route,
    );
  }
  await go("/notes/space-plasma-physics/");
  assert.equal(
    await evaluate("document.querySelector('[data-toc]').open"),
    false,
  );
  assert.equal(
    await evaluate(
      "getComputedStyle(document.querySelector('.pdf-preview')).display==='none'",
    ),
    true,
  );
  await screenshot("note-mobile");
  const pdf = await fetch(origin + base + "/documents/demo-handout.pdf");
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get("content-type") || "", /pdf/);
  const pdfBody = Buffer.from(await pdf.arrayBuffer());
  assert.equal(pdfBody.subarray(0, 5).toString(), "%PDF-");
  for (const width of [1440, 1280, 768, 320]) {
    await call('Emulation.setDeviceMetricsOverride', {width, height: 900, deviceScaleFactor: 1, mobile: width <= 768});
    for (const route of ['/', '/research/', '/notes/space-plasma-physics/', '/files/']) {
      await go(route);
      assert.equal(
        await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'),
        true,
        `${width}px overflow at ${route}`,
      );
    }
  }
  await go("/");
  await pressKey("Tab", 9);
  await until("document.activeElement?.matches('.skip-link') && document.activeElement.getBoundingClientRect().top >= 0");
  await pressKey("Enter", 13);
  await until("location.hash === '#main' && document.activeElement?.id === 'main'");
  if (process.env.QA_ADMIN_URL) {
    const adminOrigin = process.env.QA_ADMIN_URL;
    const request = async (route, body, token) => {
      const [endpoint,query]=route.split('?');
      const response = await fetch(adminOrigin + '/api/local-admin/' + endpoint + '/' + (query?'?'+query:''), {
        method: body ? 'POST' : 'GET',
        headers: body ? {'Origin':adminOrigin,'Content-Type':'application/json','X-Local-Admin-Token':token} : {},
        body:body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.ok,true,`Local admin ${route}: ${response.status}`);
      return response.json();
    };
    const {csrfToken}=await request('session');
    const original=await request('file?path=src%2Fdata%2Fprofile.yaml');
    adminRestore=async()=>{const latest=await request('file?path=src%2Fdata%2Fprofile.yaml');await request('save',{path:original.path,content:original.content,revision:latest.revision},csrfToken)};
    await call('Page.navigate',{url:adminOrigin+'/admin/'});
    await until("document.querySelectorAll('#admin-files button').length>0");
    await evaluate("document.querySelector('#admin-files button[data-path=\"src/data/profile.yaml\"]').click()");
    await until("document.querySelector('#admin-content').value.includes('displayName:')");
    await evaluate("(()=>{const el=document.querySelector('#admin-content');el.value=el.value.replace(/^tagline:.*$/m,'tagline: Browser verified profile update');document.querySelector('#admin-save').click()})()");
    for(let i=0;i<40;i++){if((await(await fetch(adminOrigin+'/')).text()).includes('Browser verified profile update'))break;await pause(200);if(i===39)throw Error('Saved profile was not reflected on the homepage')}
    await screenshot('admin-mobile');
    await adminRestore();adminRestore=undefined;
    await call('Page.navigate',{url:adminOrigin+'/admin/'});
    await until("document.querySelectorAll('#admin-files button').length>0");
  }
  assert.deepEqual(errors, [], "Browser console errors");
  assert.deepEqual(badResponses, [], "Failed browser requests");
  const summary = {
    passed: [
      "desktop and mobile pages",
      "theme and persistence",
      "Pagefind full-text search",
      "Chinese alias and English full-text search in both interface languages",
      "bilingual archive search, keyboard reset, Pagefind isolation, shared views and history at desktop and 320 px",
      "archive scopes, public counts, empty-state links, keyboard access to examples and legacy FITS queries",
      "390 px course navigation, retained progress and downloads, no example recommendations",
      "KaTeX",
      "Mermaid",
      "mobile menu and collapsed TOC",
      "PDF access",
      "public admin read-only",
      "single main landmark and keyboard skip link",
      "no console errors or failed requests",
    ],
    screenshots: root,
  };
  if(process.env.QA_ADMIN_URL) summary.passed.push('local profile save, homepage update, and original content restored');
  summary.passed.push('laptop, tablet, and 320 px narrow-mobile layouts');
  writeFileSync(
    path.join(root, "results.json"),
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary, null, 2));
} finally {
  if (adminRestore) await adminRestore();
  socket?.close();
  child.kill();
}
