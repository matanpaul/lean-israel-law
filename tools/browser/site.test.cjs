const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");

const site = path.resolve(__dirname, "../../docs");
const base = "http://preview.test/lean-israel-law/";
const read = name => fs.readFileSync(path.join(site, name), "utf8");
const results = JSON.parse(read("data/results.json"));
const checked = new Set(read("data/CalculatorChecks.lean").trim().split("\n").slice(2));
const money = amount => "₪" + amount.toLocaleString("en-US");
let browser;

before(async () => {
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => browser?.close());

async function open(t, language, pageName, corrupt = false) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  // Use the real published assets under the Pages subdirectory, with no web server.
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) return route.abort();
    const file = url.pathname.slice(new URL(base).pathname.length) || "index.html";
    if (corrupt && file === "rules.html") {
      const body = read(file).replace("[611,724]", "[612,724]");
      return route.fulfill({ contentType: "text/html", body });
    }
    return route.fulfill({ path: path.join(site, file) });
  });
  await page.goto(base + pageName);
  if (language === "en") await page.click("#lang");
  assert.equal(await page.getAttribute("html", "dir"), language === "en" ? "ltr" : "rtl");
  return page;
}

test("Pages legal bookmarks open only the dedicated workspace with public selections", async t => {
  const project = "https://matanpaul.github.io/lean-israel-law/";
  const api = "https://volunteer-production-9d45eae4.up.railway.app";
  const page = await browser.newPage();
  t.after(() => page.close());
  const requests = [];
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.href.startsWith(project)) {
      const file = url.pathname.slice(new URL(project).pathname.length);
      return route.fulfill({path:path.join(site, file.endsWith("/") ? file+"index.html" : file)});
    }
    requests.push([req.method(), req.resourceType(), url.href, req.headers().referer]);
    return route.fulfill({contentType:"text/html",body:"<main>Workspace</main>"});
  });
  for (const [bookmark, destination] of [
    ["?lang=he&section=R2974734L50&track=opinion&token=private#ignored",
     "/legal?lang=he&section=R2974734L50&track=opinion"],
    ["overlay.html?case=3180%2F05&lang=en&next=https://example.org",
     "/legal/overlay?lang=en&case=3180%2F05"],
    ["index.html?section=invalid&track=private&lang=other", "/legal"]
  ]) {
    await page.goto(project+"legal/"+bookmark);
    await page.waitForURL(api+destination,{timeout:6000});
    assert.deepEqual(requests.splice(0), [["GET","document",api+destination,undefined]]);
  }
  assert.deepEqual(fs.readdirSync(path.join(site,"legal")).sort(), ["index.html","open.js","overlay.html"]);
  for (const file of ["index.html","review.html"]) {
    assert.ok(read(file).includes('data-legal rel="noreferrer" href="'+api+'/legal"'));
  }
});

async function verify(page, expected, expressions) {
  const state = await page.evaluate(() => {
    const text = id => document.getElementById(id).textContent;
    return {
      amount: text("amount"), proof: text("proof"), steps: text("steps"),
      statements: text("statement").split("\n"),
      visible: ["match", "verification"].every(id => !document.getElementById(id).hidden)
    };
  });
  assert.ok(state.visible);
  assert.equal(state.amount, expected);
  assert.ok(state.proof.includes(expected), state.proof);
  assert.ok(state.steps.includes(expected), state.steps);
  const lines = expressions.map(expr => "example : " + expr + " := by decide +kernel");
  assert.deepEqual(state.statements, lines);
  for (const line of lines) assert.ok(checked.has(line), line);
}

async function rejects(page) {
  await page.waitForSelector("#error");
  assert.equal(await page.textContent("#amount"), "—");
  for (const id of ["#match", "#verification"]) assert.ok(await page.isHidden(id));
  for (const id of ["#steps", "#proof", "#statement"]) assert.equal(await page.textContent(id), "");
}

async function checkLawPanel(page) {
  await page.evaluate(() => document.fonts.ready);
  for (const width of [821, 1170, 1440]) {
    await page.setViewportSize({width, height:850});
    const positions = await page.evaluate(() => {
      const panel = document.querySelector(".law-panel");
      // Measure the visible text. The topic label also contains a taller select.
      const textCenter = node => {
        const range = document.createRange();
        const first = node.firstChild;
        range.selectNodeContents(first.nodeType === Node.TEXT_NODE ? first : first.firstChild);
        const {top, height} = range.getClientRects()[0];
        return top + height / 2;
      };
      return [0,1].map(index => [...panel.children].map(col => textCenter(col.children[index])));
    });
    for (const row of positions) {
      assert.equal(row.length, 3);
      assert.ok(Math.max(...row)-Math.min(...row) <= 1, "Misaligned panel at "+width+"px: "+row);
    }
  }
}

async function checkLayout(page) {
  await page.evaluate(() => document.fonts.ready);
  const art = page.locator(".page-heading .page-art");
  const illustrated = await page.locator(".page-heading").count();
  if (illustrated) {
    await art.evaluate(img => img.decode());
    assert.equal(await art.getAttribute("alt"), "");
  }
  for (const width of [320, 390, 670, 671, 855, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Horizontal overflow at " + width);
    if (illustrated) {
      const box = await art.boundingBox();
      assert.ok(box && box.width > width / 2 && box.height >= 90, "Missing header artwork at " + width);
      const copy = await page.locator(".page-heading p").boundingBox();
      if (width <= 670) assert.ok(copy.y + copy.height <= box.y, "Header overlaps the artwork");
    }
  }
  if (!await page.evaluate(() => !!window.axe)) {
    await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  }
  const violations = await page.evaluate(async () => {
    const report = await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } });
    return report.violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]);
  });
  assert.deepEqual(violations, []);
}

for (const language of ["he", "en"]) {
  test(language + " copy a volunteer task with a manual clipboard fallback", async t => {
    const page = await open(t, language, "");
    const button = page.locator("[data-copy-task]");
    const group = page.getByRole("group", { name: language === "he" ? "מספר סעיפים" : "Number of sections" });
    const option = size => group.getByRole("radio", { name: String(size), exact: true });
    const feedback = page.locator("#contribute .task-feedback");
    const field = feedback.locator("textarea");
    const tasks = new Map();
    const workspace = page.locator("#contribute [data-workspace]");
    async function checkLink(lang, size) {
      assert.ok(await workspace.isVisible());
      const url = new URL(await workspace.getAttribute("href"));
      assert.equal(url.origin, "https://volunteer-production-9d45eae4.up.railway.app");
      assert.equal(url.pathname, "/");
      assert.deepEqual([...url.searchParams], [["lang", lang], ["size", String(size)]]);
    }
    assert.ok(await option(5).isChecked());
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { writeText: async value => { window.copiedTask = value; } }
    }));
    for (const size of [1, 5, 10]) {
      await option(size).check();
      await checkLink(language, size);
      assert.equal(await feedback.textContent(), "");
      await button.click();
      await feedback.getByText(/Copied|הועתקה/).waitFor();
      const task = await page.evaluate(() => window.copiedTask);
      tasks.set(size, task);
      assert.ok(task.includes("https://github.com/matanpaul/lean-israel-law"));
      assert.ok(task.includes("AGENTS.md"));
      assert.match(task, language === "he" ? /בקשו אישור/ : /Ask before posting/);
      if (size === 1) {
        assert.match(task, language === "he" ? /סעיף אחד/ : /one section/);
        assert.match(task, /start --size 1\b/);
      } else {
        assert.ok(task.includes("python3 tools/contribute.py start --size " + size));
        assert.ok(task.includes(language === "he" ? size + " סעיפים קשורים מאותו חוק"
          : size + " related sections from the same law"));
        assert.match(task, language === "he" ? /בקשת משיכה אחת/ : /single pull request/);
      }
    }
    await checkLayout(page);
    await page.goto(base+"review.html#contribute");
    assert.equal(await page.getAttribute("[data-history]","href"),
      "https://volunteer-production-9d45eae4.up.railway.app/?lang="+language+"#history");
    assert.ok(await option(5).isChecked());
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => { throw Error("denied"); } }
    }));
    await page.setViewportSize({width:320, height:850});
    for (const [size, task] of tasks) {
      await option(size).check();
      await checkLink(language, size);
      assert.equal(await field.count(), 0);
      await button.click();
      assert.equal(await field.inputValue(), task);
      assert.equal(await field.evaluate(el => el.selectionEnd - el.selectionStart), task.length);
    }
    await checkLayout(page);
    await page.click("#lang");
    assert.equal(await field.count(), 0);
    assert.ok(await page.getByRole("radio", { name: "10" }).isChecked());
    await checkLink(language === "he" ? "en" : "he", 10);
    await button.click();
    const switched = await field.inputValue();
    assert.match(switched, language === "he" ? /10 related sections/ : /10 סעיפים קשורים/);
    assert.match(switched, /--size 10/);
  });

  test(language + " community review keeps answers separate and asks for credit consent", async t => {
    const page = await open(t, language, "");
    await page.click('.invite-links a[href="review.html#help"]');
    await page.click('a[href="review.html?mode=ai#children"]');
    await page.waitForSelector("#prompt");
    assert.equal(await page.locator("#queue a").count(), 4);
    assert.equal(await page.locator("#question option").count(), 6);
    assert.equal(await page.getAttribute("html","lang"), language);
    assert.ok(!(await page.inputValue("#prompt")).includes("724"));
    assert.ok((await page.inputValue("#prompt")).includes("btl.gov.il"));
    await page.click("#compare summary");
    assert.match(await page.innerText("#model"), /724/);
    await checkLayout(page);
    await page.fill("#reason", "Independent example");
    await page.click('#queue a[href="#pension"]');
    await page.waitForSelector("#question");
    assert.equal(await page.inputValue("#reason"), "");
    await page.selectOption("#question", "wage");
    await page.waitForFunction(() => document.querySelector("#prompt").value.includes("2246035"));
    await page.click('#queue a[href="#children"]');
    await page.waitForFunction(() => document.querySelector("#reason").value === "Independent example");
    await page.selectOption("#verdict", "change");
    await page.fill("#bot", "Test assistant");
    await page.fill("#evidence", "Test source, section 68, 2026");
    await page.evaluate(() => { window.open = url => { window.draft = url; }; });
    await page.click("#report button[type=submit]");
    assert.equal(await page.evaluate(() => window.draft), undefined);
    await page.check("#confirmed");
    await page.check("#optin");
    await page.fill("#by", "Test Reviewer");
    const draft = async () => {
      await page.click("#report button[type=submit]");
      const url = new URL(await page.evaluate(() => window.draft));
      assert.equal(url.pathname, "/matanpaul/lean-israel-law/issues/new");
      return url.searchParams.get("body");
    };
    assert.match(await draft(), /Test Reviewer/);
    await page.uncheck("#optin");
    assert.doesNotMatch(await draft(), /Test Reviewer/);
    await page.check('[value="solo"]');
    await page.check("#confirmed");
    assert.doesNotMatch(await draft(), /Test assistant/);
    await page.click("#lang");
    assert.equal(await page.inputValue("#reason"), "Independent example");
    assert.equal(await page.getAttribute("html","lang"), language === "he" ? "en" : "he");
  });

  test(language + " published AI evidence stays separate from human decisions", async t => {
    const page = await open(t, language, "review.html");
    const ledger = JSON.parse(read("review.html").match(/id="review-data">(.*?)<\/script>/)[1]);
    const aiLabel = language === "en" ? "AI-only check" : "בדיקת AI בלבד";
    for (const record of ledger.accepted.filter(c => c.automated && c.name && c.block !== "findings")) {
      const credit = page.locator("#credit-" + record.issue);
      assert.ok((await credit.innerText()).includes(aiLabel));
      assert.ok((await credit.innerText()).includes(record.name));
      await credit.locator("a").first().click();
      await page.waitForFunction(id => location.hash === "#" + id, record.task);
      await page.waitForFunction(n => document.querySelector("#by-task a[href='#credit-" + n + "']"), record.issue);
      if (!ledger.accepted.some(c => c.task === record.task && c.version === ledger.version && c.resolved)) {
        assert.match(await page.innerText("#status"), /Awaiting human review|ממתין לבדיקה אנושית/);
      }
      if (record.task === "pension") {
        assert.match(await page.textContent("#model"), /3,681/);
        assert.match(await page.textContent("#model"), /4,143/);
      }
      await page.goto(base + "rules.html#" + record.block);
      assert.ok((await page.innerText("#rule-credits")).includes(aiLabel));
      await page.click("#review-rule");
      await page.waitForSelector("#queue a");
    }
  });

  test(language + " calculators agree with the replayed Lean statements", async t => {
    const page = await open(t, language, "rules.html");
    const select = async name => {
      await page.click('[data-rule="' + name + '"]');
      await page.waitForSelector("#input-" + name);
      await checkLayout(page);
    };
    await select("children");
    for (const extra of [true, false]) {
      await page.setChecked("#extra", extra);
      for (let n = 0; n <= 30; n++) {
        let sum = 0;
        for (let i = 1; i <= n; i++) {
          sum += (i === 1 || i > 4 ? 173 : 219) + (extra && [3, 4].includes(i) ? 113 : 0);
        }
        await page.fill("#count", String(n));
        await verify(page, money(sum), ["childAllowance " + n + " " + extra + " = " + sum]);
      }
    }
    for (const bad of ["", "-1", "31", "1.5"]) {
      await page.fill("#count", bad);
      await rejects(page);
    }
    await page.click("#reset");
    await verify(page, "₪611", ["childAllowance 3 false = 611"]);
    await page.click("#match");
    await page.waitForSelector("#breakdown:focus");
    await page.click(".proof-summary summary");
    assert.ok(await page.isVisible("#statement"));

    await select("pension");
    for (const years of [...Array(27).keys(), 54, 100]) {
      await page.fill("#years", String(years));
      const capped = Math.min(years, 25);
      await verify(page, capped * 2 + "%", ["seniorityPct " + capped + " = " + capped * 2]);
    }
    await page.fill("#years", "-1");
    await rejects(page);

    await select("support");
    for (const a of [0, 1]) for (const b of [0, 1]) for (const n of [0, 1, 2]) {
      for (const [name, value] of Object.entries({ first: a, second: b, dependents: n })) {
        await page.click('input[name="' + name + '"][value="' + value + '"] + span');
      }
      const amount = (a || b ? [3893, 4516, 5139] : [2855, 3115, 3478])[n];
      await verify(page, money(amount), ["coupleSupport " + !!a + " " + !!b + " " + n + " = " + amount]);
    }

    await select("tax");
    for (const extra of [true, false]) {
      await page.setChecked("#woman", extra);
      const amount = extra ? 7986 : 6534;
      await verify(page, money(amount), [
        "residentQuarters " + extra + " = " + (extra ? 11 : 9),
        "annualCredit " + extra + " = " + amount
      ]);
    }
  });

  test(language + " search and finding tables load from the snapshot", async t => {
    const page = await open(t, language, "");
    await page.click('.invite-links a[href="review.html#help"]');
    await page.waitForSelector("#help");
    assert.equal(await page.locator(".help-grid a").count(), 8);
    const external = page.locator('.help-grid a[href="findings.html?type=external"]');
    assert.ok((await external.innerText()).includes(results.external.total.toLocaleString("en-US")));
    assert.ok((await external.innerText()).includes(results.counts.kernel_proved.external_faults.toLocaleString("en-US")));
    await page.goto(base);
    await page.fill("#home-q", "חוק יסוד הכנסת");
    await page.press("#home-q", "Enter");
    await page.waitForSelector("tbody tr");
    assert.match(await page.textContent("tbody"), /הכנסת/);
    await checkLayout(page);
    for (const [type, report] of Object.entries(results)) {
      if (!report.head) continue;
      await page.goto(base + "findings.html?type=" + type);
      await page.waitForSelector(".result-line");
      assert.equal(await page.inputValue("#type"), type);
      const labels = await page.evaluate(key => window.FINDING_CATEGORIES[key], type);
      const i = language === "he" ? 0 : 1;
      assert.equal(await page.textContent("#heading"), labels.label[i]);
      assert.equal(await page.textContent("#about"), labels.reason[i]);
      assert.ok((await page.textContent("#kind")).startsWith(labels.method[i]));
      assert.equal(await page.locator("#kind.proved").count(),
        Number(["internal","external"].includes(type) && results.verified));
      assert.ok((await page.textContent(".result-line")).includes(labels.unit[i]));
      assert.ok(await page.isVisible("#raw-report"));
      assert.equal(await page.getAttribute("#raw-report", "href"),
        "https://github.com/matanpaul/lean-israel-law/blob/main/results/" + labels.csv);
      assert.ok(fs.existsSync(path.join(site, "../results", labels.csv)));
      assert.equal(await page.locator("tbody tr").count(), Math.min(25, report.total));
      if (report.total) {
        assert.ok(await page.locator(".evidence-link").first().isVisible());
        assert.equal(await page.locator('a[href*="/issues/new"]').count(),0);
        assert.ok(await page.isVisible("#report-history"));
        const guide = await page.innerText(".report-guide");
        assert.match(guide, language === "he" ? /בלי חשבון GitHub/ : /without a GitHub account/);
        assert.match(guide, language === "he" ? /פתיחת טופס דיווח/ : /Open report form/);
        assert.match(guide, language === "he" ? /באותו דפדפן/ : /same browser/);
        assert.match(await page.innerText("#raw-report"), /GitHub/);
        const history = new URL(await page.getAttribute("#report-history","href"));
        assert.equal(history.href, "https://volunteer-production-9d45eae4.up.railway.app/?lang="+language+"#history");
      }
      if (type === "internal") {
        assert.match(await page.getAttribute("#scope a", "href"), /internal-unchecked[.]csv$/);
      }
      if (type === "coverage") {
        assert.equal(await page.textContent("#heading"), language === "en"
          ? "Active law without a matching registry ID in this collection"
          : "חוק בתוקף ללא התאמה לפי מזהה הכנסת");
        await checkLayout(page);
      }
      if (type === "notinforce") {
        const e = results.counts.executable;
        const scope = await page.textContent("#scope");
        for (const n of [e.refs_to_laws_not_in_force, ...Object.values(e.refs_to_laws_not_in_force_by_source)])
          assert.ok(scope.includes(n.toLocaleString("en-US")));
      }
      if (type === "ambiguous") {
        await checkLayout(page);
        assert.ok((await page.textContent("#scope")).includes(
          results.counts.reference_classes.ambiguous.toLocaleString("en-US")));
        const target = await page.locator("td.cited_section small").first().textContent();
        assert.equal(target, language === "en" ? "Body or this schedule" : "גוף החוק או התוספת");
        assert.ok((await page.locator("td.site").first().textContent()).includes(
          report.rows[0][report.head.indexOf("site_heading")]));
      }
      if (process.env.FINDING_PREVIEWS && ["ambiguous", "coverage"].includes(type)) {
        for (const width of [390,1360]) {
          await page.setViewportSize({width, height:width === 390 ? 1180 : 960});
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({path:path.join(process.env.FINDING_PREVIEWS, language+"-"+type+"-"+width+".png")});
        }
      }
    }
    await page.goto(base + "findings.html?type=external&page=2");
    await page.waitForSelector("tbody tr");
    assert.ok((await page.textContent(".result-line")).includes("26–50"));
    assert.ok((await page.textContent("#scope")).includes(results.counts.kernel_proved.external_faults.toLocaleString("en-US")));
    await page.focus("#raw-report");
    await page.keyboard.press("Tab");
    assert.ok(await page.locator(".help-instructions summary").evaluate(node => node === document.activeElement));
    await page.keyboard.press("Enter");
    assert.ok(await page.locator(".help-instructions").evaluate(node => node.open));
    assert.match(await page.innerText(".help-instructions"), language === "he" ?
      /בפומבי ב־GitHub.*אישור הצוות/ : /publicly on GitHub.*team’s approval/);
  });
}

for (const language of ["he", "en"]) {
  test(language + " submit the exact finding without a GitHub login or an implicit write", async t => {
    const page = await open(t, language, "findings.html?type=external");
    const workspace = "https://volunteer-production-9d45eae4.up.railway.app/";
    const visits = [];
    await page.route(workspace+"**", route => {
      visits.push(route.request().method());
      return route.fulfill({contentType:"text/html",body:"<main>Review form</main>"});
    });
    await page.locator(".evidence-link").first().click();
    const items = JSON.parse(read("data/evidence/external-0.json")).groups[0];
    await page.locator(".evidence-pager button").last().click();
    assert.deepEqual(visits,[]);
    const openForm = language === "he" ? "פתיחת טופס דיווח" : "Open report form";
    assert.equal(await page.innerText(".evidence-draft"),openForm);
    assert.match(await page.innerText(".evidence-review p"),language === "he" ? /ההגשות שלי/ : /My submissions/);
    await page.click(".evidence-draft");
    await page.waitForURL(workspace+"?lang="+language+"&finding="+items[1].id);
    const duplicates = JSON.parse(read("data/evidence/duplicates-0.json"));
    await page.goto(base+"findings.html?type=duplicates");
    assert.equal(await page.locator(".evidence-link").nth(1).innerText(),openForm);
    await page.locator(".evidence-link").nth(1).click();
    await page.waitForURL(workspace+"?lang="+language+"&finding="+duplicates.groups[1][0].id);
    await page.goto(base+"findings.html?lang="+language);
    await page.click("#report-history");
    await page.waitForURL(workspace+"?lang="+language+"#history");
    assert.deepEqual(visits,["GET","GET","GET"]);
  });

  test(language + " inspect a pinned finding without losing the filter or posting a review", async t => {
    const page = await open(t, language, "findings.html?type=external");
    const dialog = page.locator("#evidence");
    const trigger = page.locator(".view-evidence").first();
    const draft = async () => new URL(await dialog.locator(".evidence-draft").getAttribute("href"));
    const verifyItem = async (meta, item) => {
      await dialog.locator(".finding-id").waitFor();
      assert.equal(await dialog.locator(".finding-id").textContent(), item.id);
      const url = await draft();
      assert.equal(url.origin + url.pathname, "https://volunteer-production-9d45eae4.up.railway.app/");
      assert.deepEqual([...url.searchParams], [["lang",language],["finding",item.id]]);
      assert.equal(url.hash, "");
      assert.equal(await dialog.locator('a[href*="/issues/new"]').count(),0);
      const csv = await dialog.locator(".evidence-csv").getAttribute("href");
      assert.ok(csv.includes("/blob/" + (meta.csv_commit || "main") + "/results/"));
      assert.ok(csv.endsWith("#L" + item.line));
      if (item.revision) {
        const source = "https://he.wikisource.org/w/index.php?oldid=" + item.revision;
        assert.equal(await dialog.locator(".pinned-source").getAttribute("href"), source);
      } else {
        assert.equal(await dialog.locator(".pinned-source").count(), 0);
      }
      for (const name of item.candidates) {
        assert.ok((await dialog.locator(".evidence-candidates").textContent()).includes(name));
      }
    };
    const preview = async type => {
      for (const width of [390,1360]) {
        await page.setViewportSize({width, height:width === 390 ? 1210 : 1060});
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth));
        if (process.env.FINDING_PREVIEWS) await page.screenshot({
          path:path.join(process.env.FINDING_PREVIEWS, language+"-evidence-"+type+"-"+width+".png")});
      }
    };
    await trigger.waitFor();
    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(entry => entry.name.includes("/data/evidence/")).length), 0);
    await trigger.focus();
    await page.keyboard.press("Enter");
    const external = JSON.parse(read("data/evidence/external-0.json"));
    const items = external.groups[0];
    assert.equal(items.length, results.external.rows[0][2]);
    await verifyItem(external, items[0]);
    assert.ok(await dialog.locator(".evidence-head button").evaluate(node => node === document.activeElement));
    if (results.verified) assert.ok((await dialog.innerText()).includes(external.proof_digest.slice(0,12)));
    await preview("external");
    assert.equal(await dialog.locator("input[type=checkbox]").count(),0);
    await dialog.locator(".evidence-pager button").last().click();
    await verifyItem(external, items[1]);
    assert.ok(!(await draft()).href.includes(items[0].id));
    await dialog.locator("select").selectOption(String(items.length - 1));
    await verifyItem(external, items.at(-1));
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.ok(await trigger.evaluate(node => node === document.activeElement));

    // The 231 citations in the first title group fill the first payload.
    // The second visible row must request the next page of evidence.
    if (items.length + results.external.rows[1][2] > 250) {
      await page.locator(".view-evidence").nth(1).click();
      const next = JSON.parse(read("data/evidence/external-1.json"));
      await verifyItem(next, next.groups[0][0]);
      assert.equal(next.groups[0][0].citation, results.external.rows[1][0]);
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
    }

    // The first filtered row comes from a later evidence page, not group zero.
    const index = results.internal.rows.length - 1;
    const row = results.internal.rows[index];
    await page.goto(base + "findings.html?type=internal&q=" + encodeURIComponent(row[0]));
    await page.locator(".view-evidence").last().click();
    const meta = JSON.parse(read("data/evidence/internal-" + Math.floor(index / 25) + ".json"));
    await verifyItem(meta, meta.groups[index % 25][0]);
    await dialog.locator(".evidence-head button").click();
    assert.equal(await page.inputValue("#q"), row[0]);

    for (const type of ["ambiguous","coverage"]) {
      await page.goto(base + "findings.html?type=" + type);
      await trigger.click();
      const evidence = JSON.parse(read("data/evidence/" + type + "-0.json"));
      const item = evidence.groups[0][0];
      await verifyItem(evidence, item);
      if (type === "ambiguous") {
        assert.ok(item.candidates.includes("body"));
        assert.ok(item.candidates.some(name => /^sch/.test(name)));
      } else {
        assert.ok((await dialog.innerText()).includes(results.coverage.rows[0][0]));
        assert.equal(item.revision, null);
      }
      await preview(type);
      await page.keyboard.press("Escape");
    }

    for (const stale of [false, true]) {
      await page.route("**/data/evidence/**", route => stale ?
        route.fulfill({json:{...external,snapshot:"another-edition"}}) : route.abort());
      await page.goto(base + "findings.html?type=external");
      await trigger.click();
      await dialog.locator("[role=status] a").waitFor();
      assert.equal(await dialog.locator("[role=status] a").getAttribute("href"),
        await page.getAttribute("#raw-report","href"));
      assert.equal(await dialog.locator(".evidence-draft").count(), 0);
      await page.keyboard.press("Escape");
      assert.ok(await page.locator(".evidence-link").first().isVisible());
    }
  });
}

test("workspace language reaches findings and follows a later language switch", async t => {
  const page = await open(t,"he","findings.html");
  await page.goto(base+"findings.html?lang=en&type=duplicates");
  await page.waitForSelector(".evidence-link");
  assert.equal(await page.getAttribute("html","lang"),"en");
  assert.match(await page.getAttribute("#report-history","href"),/lang=en#history$/);
  await page.click("#lang");
  await page.reload();
  await page.waitForSelector(".evidence-link");
  assert.equal(await page.getAttribute("html","lang"),"he");
  assert.match(await page.getAttribute("#report-history","href"),/lang=he#history$/);
});

test("Hebrew law aliases resolve to parent laws and preserve ambiguous names", async t => {
  const page = await open(t, "he", "laws.html?q=" + encodeURIComponent("חוק הלאום"));
  await page.waitForSelector("tbody tr");
  const titles = page.locator("td.instrument");
  assert.equal(await titles.count(), 1);
  assert.match(await titles.first().textContent(), /מדינת הלאום/);
  for (const [query, expected] of [
    ["חוק טל", "דחיית שירות"], ["חוק טיבי", "שירותי תעופה"],
    ["חוק הטכנאים", "הגנת הצרכן"], ["חוק הגיוס", "שירות בטחון"],
    ["חוק הנבצרות", "הממשלה"], ["חוק השב״כ", "שירות הביטחון הכללי"],
    ["הלאום חוק", "מדינת הלאום"], ["חוק הַספאם", "התקשורת"],
    ["חוק קמיניץ", "התכנון והבניה"]
  ]) {
    await page.fill("#q", query);
    assert.ok((await titles.first().textContent()).includes(expected), query);
  }
  assert.equal(await titles.count(), 1); // Skip the draft subpage with the same ID.
  assert.equal(await titles.locator("small").first().textContent(), "נמצא לפי חוק קמיניץ");
  await page.fill("#q", "חוק החמץ");
  assert.equal(await titles.count(), 2);
  const both = (await titles.allTextContents()).join(" ");
  assert.match(both, /חג המצות/);
  assert.match(both, /זכויות החולה/);
  await page.fill("#q", "הטכנאים פופקורן");
  assert.equal(await titles.count(), 0);
  await page.fill("#q", "");
  assert.equal(await titles.count(), 25);
});

test("Hebrew spelling variants preserve the law, source and results across filters", async t => {
  const page = await open(t, "he", "laws.html?q=" + encodeURIComponent("פקודת המיסים"));
  const title = "פקודת המסים (גביה)";
  const first = page.locator("td.instrument").first();
  const titleText = () => first.evaluate(cell => cell.querySelector("bdi").firstChild.textContent);
  const source = first.locator("a.law-title");
  const status = page.locator(".result-line [role=status]");
  const settled = () => page.waitForFunction(() =>
    !document.querySelector(".result-line [role=status]")?.textContent.includes("מחפשים") &&
    document.querySelector("tbody tr .body-match"));
  await settled();
  assert.equal(await titleText(), title);
  const total = await status.textContent();
  const url = await source.getAttribute("href");
  assert.equal(decodeURIComponent(url).split("/").pop(), "פקודת_המסים_(גביה)");
  await page.fill("#q", "פקודת המסים");
  await settled();
  assert.equal(await status.textContent(), total);
  assert.equal(await titleText(), title);
  for (const q of [title, "פקודת המיסים (גביה)", "פקודת המסים (גבייה)", "פקודת המיסים (גבייה)"]) {
    await page.fill("#q", q);
    assert.equal(await page.locator("tbody tr").count(), 1);
    assert.equal(await titleText(), title);
    assert.equal(await source.getAttribute("href"), url);
    assert.equal(new URL(page.url()).searchParams.get("q"), q);
  }
  await page.fill("#q", "חוק קיזוז מיסים");
  assert.equal(await titleText(), "חוק קיזוז מסים, תש״ם–1980");
  await page.fill("#q", "פקודת המיסים (גבייה).*");
  assert.equal(await page.locator("tbody tr").count(), 0);
  await page.goto(base + "findings.html?type=external&q=" + encodeURIComponent("המיסים"));
  await page.waitForSelector("td.cited_name");
  const names = page.locator("td.cited_name");
  const rows = await names.allTextContents();
  assert.ok(rows.some(name => name.includes("חוק המסים")));
  await page.fill("#q", "המסים");
  assert.deepEqual(await names.allTextContents(), rows);
});

test("spelling variants retain exact title precedence and distinct Hebrew words", async t => {
  const page = await open(t, "en", "laws.html");
  await page.route("**/data/laws.json*", route => route.fulfill({json: [
    ["חוק המסים", "חוק המסים", 0, 1, 10, 0, 0],
    ["חוק המיסים", "חוק המיסים", 0, 1, 1, 0, 0],
    ["חוק צוואה", "חוק צוואה", 0, 1, 1, 0, 0],
    ["חוק צואה", "חוק צואה", 0, 1, 1, 0, 0],
    ["ייכנס לתוקף", "ייכנס לתוקף", 0, 1, 1, 0, 0],
    ["יכנס את הדירקטוריון", "יכנס את הדירקטוריון", 0, 1, 1, 0, 0]
  ]}));
  await page.reload();
  await page.waitForSelector("td.instrument");
  const titles = () => page.locator("td.instrument > bdi").evaluateAll(
    cells => cells.map(cell => cell.firstChild.textContent));
  await page.fill("#q", "חוק המיסים");
  assert.deepEqual(await titles(), ["חוק המיסים", "חוק המסים"]);
  await page.fill("#q", "חוק המסים");
  assert.deepEqual(await titles(), ["חוק המסים", "חוק המיסים"]);
  await page.fill("#q", "חוק צוואה");
  assert.deepEqual(await titles(), ["חוק צוואה"]);
  await page.fill("#q", "חוק צואה");
  assert.deepEqual(await titles(), ["חוק צואה"]);
  await page.fill("#q", "ייכנס");
  assert.deepEqual(await titles(), ["ייכנס לתוקף"]);
});

for (const language of ["he", "en"]) {
  test(language + " learned spellings, unseen queries and exact-only mode", async t => {
    const page = await open(t, language, "laws.html");
    const titles = page.locator("td.instrument > bdi");
    await page.waitForSelector("td.instrument");
    for (const [query, expected] of [
      ["חוק פקוח על בתי ספר", "חוק פיקוח על בתי ספר"],
      ["חוק שרות התעסוקה", "חוק שירות התעסוקה"],
      ["חוק חנוך ממלכתי", "חוק חינוך ממלכתי"],
      ["חוק מסוי מיקרקעין", "חוק מיסוי מקרקעין"]
    ]) {
      await page.fill("#q", query);
      assert.ok((await titles.first().textContent()).includes(expected), query);
      assert.ok(await page.isVisible(".spelling-options"));
    }
    const toggle = page.locator(".spelling-options button");
    await page.fill("#q", "פקודת המיסים (גבייה)");
    await checkLayout(page);
    assert.match(await page.innerText(".spelling-options"), /המסים/);
    await toggle.click();
    assert.equal(await titles.count(), 0);
    assert.equal(new URL(page.url()).searchParams.get("exact"), "1");
    await page.reload();
    await page.waitForSelector(".message");
    assert.equal(await titles.count(), 0);
    await toggle.click();
    assert.equal(await titles.count(), 1);
    assert.match(await titles.first().innerText(), /פקודת המסים/);
    assert.equal(new URL(page.url()).searchParams.has("exact"), false);

    // The generated vocabulary contains both forms, with no evidence for a merge.
    for (const word of ["צואה", "פטורים", "הפרטה", "הפרתה", "חומרה", "טובין", "תפקידו", "תפקידיו", "שעורה", "שכר", "שכיר", "שוכר", "קלות", "קולות"]) {
      await page.fill("#q", word);
      assert.ok(await page.isHidden(".spelling-options"), word);
    }
    // Grammatical endings, and an unseen ending with a single real reading.
    for (const [word, forms] of [["פיטורים", ["פיטורין"]], ["נזיקין", ["נזיקים"]],
      ["מיסי", ["מסי"]], ["נסיונם", ["ניסיונם"]], ["צבורית", ["ציבורית"]],
      ["חנוכי", ["חינוכי"]], ["תפישה", ["תפיסה"]], ["מסויים", ["מסוים"]], ["משכנטה", ["משכנתה", "משכנתא"]],
      ["אוניברסיתה", ["אוניברסיטה"]]]) {
      await page.fill("#q", word);
      assert.deepEqual((await page.locator(".spelling-options bdi").textContent()).split(", ").sort(),
        [...forms].sort(), word);
    }
    await page.goto(base + "findings.html?type=external&q=" + encodeURIComponent("המיסים"));
    await page.waitForSelector("td.cited_name");
    await toggle.click();
    assert.equal(await page.locator("td.cited_name").count(), 0);
    await toggle.click();
    assert.match(await page.locator("td.cited_name").first().textContent(), /חוק המסים/);
  });
}

test("spelling search separates convening, entering, dismissal and exemption", async t => {
  const page = await open(t, "he", "laws.html");
  await page.waitForSelector("td.instrument");
  const search = async word => {
    await page.fill("#q", word);
    await page.waitForSelector(".body-match");
    return page.textContent(".result-line [role=status]");
  };
  // פקודת השותפויות §65ד contains יכנס את הדירקטוריון (convene the board).
  // The query for entering must not pick up that occurrence.
  await search("ייכנס");
  assert.ok(await page.isHidden(".spelling-options"));
  const dismissed = await search("פיטורים");
  assert.equal(await search("פיטורין"), dismissed);
  assert.equal(await page.textContent(".spelling-options bdi"), "פיטורים");
  for (const word of ["פטורין", "לפטורין", "שייכנסו", "יכנס"]) {
    await page.fill("#q", word);
    assert.ok(await page.isHidden(".spelling-options"), word);
  }
  await page.fill("#q", "לפיטורין");
  assert.equal(await page.textContent(".spelling-options bdi"), "לפיטורים");
});

test("missing reviewed families leave learned spelling and exact mode working", async t => {
  const page = await open(t, "he", "index.html");
  await page.route("**/data/search/families.json*", route => route.fulfill({status: 404}));
  await page.goto(base + "laws.html?q=" + encodeURIComponent("פקודת המיסים"));
  await page.waitForSelector(".body-match");
  assert.match(await page.textContent(".spelling-options"), /המסים/);
  const total = () => page.textContent(".result-line [role=status]");
  const learned = await total();
  await page.locator(".spelling-options button").click();
  await page.waitForSelector(".body-match");
  assert.notEqual(await total(), learned);
  await page.locator(".spelling-options button").click();
  await page.waitForSelector(".body-match");
  assert.equal(await total(), learned);
});

test("an unavailable spelling index leaves the literal catalog usable", async t => {
  const page = await open(t, "he", "laws.html");
  await page.route("**/data/search/spelling.json*", route => route.abort());
  await page.goto(base + "laws.html?q=" + encodeURIComponent("פקודת המסים (גביה)"));
  await page.waitForSelector("td.instrument");
  assert.match(await page.innerText("td.instrument"), /פקודת המסים/);
  await page.fill("#q", "חוק הלאום");
  assert.match(await page.innerText("td.instrument"), /מדינת הלאום/);
});

test("a corrupted answer clears verification and recovers after a valid choice", async t => {
  const page = await open(t, "en", "rules.html", true);
  await rejects(page);
  await page.check("#extra");
  await verify(page, "₪724", ["childAllowance 3 true = 724"]);
  await page.uncheck("#extra");
  await rejects(page);
});

test("a consented review appears on its calculator and review page only", async t => {
  const page = await open(t, "he", "rules.html");
  await page.route("**/*.html", route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    const body = read(name).replace(/(<script type="application\/json" id="review-data">).*?(<\/script>)/,
      (_, start, end) => start + JSON.stringify({version:"test", accepted:[
        {issue:1, block:"children", task:"children", name:"Test Credit", version:"test", date:"2026-12-12", ai:true, resolved:true},
        {issue:2, block:"children", task:"children", name:null, version:"test", date:"2026-12-12", ai:false, resolved:false}
      ]}) + end);
    return route.fulfill({contentType:"text/html; charset=utf-8", body});
  });
  await page.reload();
  assert.match(await page.innerText("#rule-credits"), /Test Credit/);
  await page.click('[data-rule="tax"]');
  await page.waitForFunction(() => document.querySelector("#review-rule").hash === "#tax");
  assert.equal(await page.innerText("#rule-credits"), "");
  await page.goto(base+"review.html");
  assert.equal(await page.locator("#roll p").count(),1);
  assert.match(await page.innerText("#roll"), /Test Credit/);
  await page.click("#lang");
  assert.match(await page.innerText("#status"), /Reviewed for this version/);
});

for (const language of ["he", "en"]) {
  test(language + " start a law review and Lean draft outside the calculation queue", async t => {
    const page = await open(t, language, "review.html");
    await page.setViewportSize({width:390,height:844});
    await page.fill("#new-law input[name=q]","חוק הלאום");
    await page.click("#pick-law");
    const status = page.locator(".law-status").first();
    assert.match(await status.innerText(), /Human approval|אישור אנושי/);
    assert.match(await status.innerText(), /11\/11/);
    await page.locator(".start-law").first().click();
    await page.waitForSelector("#law-issue");
    assert.match(await page.inputValue("#law-title"), /מדינת הלאום/);
    const draft = async () => new URL(await page.getAttribute("#law-issue","href")).searchParams;
    assert.ok((await draft()).get("title").includes(language === "he" ? "החוק כולו" : "Whole law"));
    assert.match((await draft()).get("body"),/Lean/);
    assert.equal(await page.locator("#law-links a").count(),3);
    assert.equal(await page.locator(".section-row").count(),11);
    assert.equal(await page.locator(".law-metrics progress").count(),3);
    const stats = JSON.parse(await page.textContent("#validation"))["2073986"];
    assert.deepEqual(await page.locator(".law-metrics progress").evaluateAll(nodes => nodes.map(n => n.value)),
      [stats.sections.filter(s => s.accepted.length).length, 11, 11]);
    await page.locator(".section-row button").nth(3).click();
    assert.match((await draft()).get("body"), /20_lsr_504220/);
    assert.match((await draft()).get("body"), /[a-f0-9]{64}/);
    assert.match((await draft()).get("title"),/§ 4/);
    const prompt = decodeURIComponent(await page.getAttribute("#law-guide","href"));
    assert.match(prompt,/§ 4/);
    const pin = read("../lean-toolchain").trim().split(":v")[1];
    assert.ok(prompt.includes(`Lean ${pin} · lake env lean -DwarningAsError=true IlLaw/NationState.lean`));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.fill("#law-title","חוק לדוגמה");
    assert.equal(await page.locator("#law-links a").count(),2);
    await page.fill("#law-title","");
    assert.ok(await page.isHidden("#law-issue"));
    await page.goto(base+"laws.html?q="+encodeURIComponent("חוק הביטוח הלאומי"));
    await page.waitForSelector(".law-toggle");
    assert.equal(await page.locator(".primary-tool").count(),0);
    await page.locator(".law-toggle").first().click();
    await page.selectOption(".law-tools select","children");
    await page.waitForSelector('.law-tools a[href="rules.html#children"]');
    assert.match(await page.innerText(".law-status"), /Partial Lean model|מידול חלקי/);
  });
}

for (const language of ["he","en"]) {
  test(language + " search from the homepage by a word in the law's text", async t => {
    const page = await open(t, language, "");
    await page.fill("#home-q", "צוואה");
    await page.press("#home-q", "Enter");
    await page.waitForSelector(".body-match");
    const first = page.locator("td.instrument").first();
    assert.match(await first.innerText(), /חוק הירושה/);
    assert.match(await first.locator(".body-match").innerText(), /צווא/);
    assert.match(await first.locator(".body-match a").getAttribute("href"),
      /^https:\/\/he\.wikisource\.org\/w\/index\.php\?oldid=\d+#:~:text=/);
    assert.ok(await page.locator(".body-match").count() > 1);
    for (const term of ["צוואות", "הצוואה","צַוָּאָה"]) {
      await page.fill("#q", term);
      await page.waitForSelector(".body-match");
      assert.match(await first.innerText(), /חוק הירושה/);
    }
    await page.fill("#q", "דיני ירושה");
    assert.match(await first.innerText(), /חוק הירושה/);
    await page.fill("#q", "התפטרות");
    await page.waitForSelector(".body-match");
    assert.match(await page.locator(".body-match").first().innerText(), /התפטרות/);
    await page.fill("#q","חוק הלאום");
    assert.match(await first.innerText(), /מדינת הלאום/);
    assert.equal(await page.locator(".body-match").count(),0);
  });
}

test("missing text shards leave title and alias search available", async t => {
  const page = await open(t,"en","laws.html");
  await page.waitForSelector("tbody tr");
  await page.route("**/data/search/**", route => route.abort());
  await page.fill("#q","צוואה");
  await page.getByText(/Text search is unavailable/).waitFor();
  await page.fill("#q","חוק הלאום");
  assert.match(await page.innerText("td.instrument"),/מדינת הלאום/);
});

for (const lang of ["he","en"]) {
  test(lang + " pension simulator is reachable from the homepage and calculator tabs", async t => {
    const page = await open(t,lang,"");
    const card = page.locator('.shortcuts a[href="impact.html"]');
    await checkLayout(page);
    for (const width of [390,1360]) {
      await page.setViewportSize({width,height:844});
      const preview = async name => {
        if (process.env.PENSION_PREVIEWS) await page.screenshot({
          path: path.join(process.env.PENSION_PREVIEWS, lang+"-"+name+"-"+width+".png")});
      };
      await preview("home");
      await card.click();
      await page.waitForSelector(".amount-row");
      assert.deepEqual(await page.locator(".amount-row a").evaluateAll(nodes =>
        nodes.map(a=>a.textContent.match(/\d+/)[0])),["380","381","743"]);
      assert.equal(page.url(),base+"impact.html");
      assert.equal(await page.getAttribute("html","lang"),lang);
      await page.click('a[href="rules.html#pension"]');
      await page.waitForSelector('#choices [data-rule="pension"][aria-current]');
      const tabs = page.locator("#choices a");
      assert.equal(await tabs.count(),5);
      const simulator = tabs.last();
      await page.evaluate(() => document.fonts.ready);
      const box = await simulator.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
      assert.ok(box.y + box.height <= (await page.locator(".result").boundingBox()).y);
      assert.equal(await simulator.getAttribute("href"),"impact.html");
      assert.equal(await simulator.innerText(),lang === "he" ? "סימולטור קצבאות" : "Pension simulator");
      await preview("calculators");
      await simulator.click();
      await page.waitForSelector(".amount-row");
      assert.equal(page.url(),base+"impact.html");
      assert.equal(await page.getAttribute("html","lang"),lang);
      await page.goto(base);
    }
  });

  test(lang + " search ranks modeled topics on the parent law and keeps other matches", async t => {
    const p = await open(t,lang,"");
    await p.fill("#home-q",lang==="he"?"קצבת זקנה":"pension");
    await p.press("#home-q","Enter");
    const first=p.locator("td.instrument").first();
    const pension=first.locator('[data-model="pension"]');
    await pension.waitFor();
    assert.match(await first.innerText(),/חוק הביטוח הלאומי/);
    assert.equal(await first.locator("a.primary-tool").count(),1);
    assert.equal(await p.locator(".law-detail").count(),0);
    await checkLayout(p);
    const toggle=p.locator(".law-toggle").first();
    await toggle.press("Enter");
    await p.waitForSelector(".law-detail");
    assert.equal(await toggle.getAttribute("aria-expanded"),"true");
    assert.equal(await p.inputValue(".law-tools select"),"pension");
    await checkLawPanel(p);
    await p.selectOption(".law-tools select","children");
    await p.waitForSelector('.law-detail [data-model="children"]');
    await checkLayout(p);
    await p.click("#lang");
    assert.equal(await p.inputValue(".law-tools select"),"children");
    assert.equal(new URL(p.url()).searchParams.has(""),false);
    await p.click("#lang");
    await p.locator(".law-tools a").first().press("Escape");
    assert.equal(await toggle.getAttribute("aria-expanded"),"false");
    assert.ok(await toggle.evaluate(el=>document.activeElement===el));
    for(const query of ["קצבת אזרח ותיק","קצבת זיקנה","סעיף 244","סעיף 248 לחוק הביטוח הלאומי","Bill 381","פ/380/26","2246035","פנסיה"]){
      await p.fill("#q",query);
      await pension.waitFor();
      assert.equal(await p.locator('[data-model="pension"]').count(),1);
    }
    await p.waitForSelector(".body-match");
    for(const [query,key] of [["קצבת ילדים","children"],["income support","support"],["נקודות זיכוי","tax"]]){
      await p.fill("#q",query);
      await first.locator('a[data-model="'+key+'"][href="rules.html#'+key+'"]').waitFor();
    }
    await p.fill("#q","פ/381/25");
    assert.equal(await p.locator(".primary-tool").count(),0);
    await p.fill("#q","סעיף 244 לפקודת מס הכנסה");
    assert.equal(await p.locator(".primary-tool").count(),0);
    await p.fill("#q","pension");
    await p.selectOption("#filter","clear");
    assert.equal(await p.locator(".primary-tool").count(),0);
    await p.selectOption("#filter","");
    await toggle.click();
    await p.locator('.law-detail a[href="impact.html"]').click();
    await p.waitForSelector(".amount-row");
  });

  test(lang + " pension comparisons, sandbox and share round trip", async t => {
    const p = await open(t,lang,"rules.html");
    await p.click('#choices a[href="impact.html"]');
    await p.waitForSelector(".amount-row");
    const capture = async name => {
      await p.evaluate(() => document.fonts.ready);
      assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      if (process.env.PENSION_PREVIEWS) await p.screenshot({
        path: process.env.PENSION_PREVIEWS + "/" + lang + "-" + name + ".png", fullPage:true});
    };
    await p.setViewportSize({width:1360,height:920});
    await capture("bills");
    assert.equal(await p.inputValue("[name=wage]"),"13769");
    assert.match(await p.innerText("#readings"),lang==="he" ? /אינו מזכיר/ : /does not explicitly name/);
    assert.match(await p.innerText("#age-note"),/18[.]7%/);
    const totals = () => p.locator(".amount-row .line:first-child bdi").allTextContents();
    assert.deepEqual(await totals(), [3924,6209,8536,6059].map(money));
    await p.setViewportSize({width:390,height:844});
    await capture("mobile");
    await p.click("#edit");
    await p.waitForSelector("#facts");
    await p.click("#done");
    assert.equal(await p.isVisible("#facts"),false);
    await p.setViewportSize({width:1360,height:920});
    await p.click('[data-mode="today"]');
    await capture("today");
    assert.deepEqual(await totals(), [money(3924)]);
    await p.click('[data-mode="sandbox"]');
    await p.fill('[name=own]',"16");
    await p.fill('[name=child]',"8");
    await capture("sandbox");
    assert.match(await p.innerText("#loss-count"),/^[1-9]/);
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{
      value:{writeText:url=>{window.shared=url;}}}));
    await p.click("#share");
    const link = await p.evaluate(()=>window.shared);
    assert.match(link, /#mode=sandbox/);
    const amounts=await totals();
    // Exercise fragment-only navigation as well as a fresh page load.
    await p.goto(base+"impact.html#mode=today&years=25&kids=0");
    await p.waitForSelector(".alternative");
    assert.deepEqual(await totals(),[money(4143)]);
    assert.equal(await p.innerText(".alternative bdi"),money(3681));
    await capture("spouse");
    await p.goto(base+"impact.html#mode=today&years=25&partner=0&kids=1");
    await p.waitForFunction(()=>document.querySelector("[name=kids]").value==="1");
    assert.deepEqual(await totals(),[money(3629)]);
    assert.equal(await p.innerText(".alternative bdi"),money(3338));
    await p.goto(base+"impact.html#mode=bills&older=1&partner=0&kids=0");
    await p.waitForSelector("#age-note");
    assert.deepEqual(await totals(),[1941,3442,3442,2754].map(money));
    await capture("age80");
    assert.deepEqual(await p.locator(".alternative bdi").allTextContents(),[3546,3546,2858].map(money));
    await p.check("[name=keep]");
    assert.deepEqual(await totals(),[1941,3546,3546,2858].map(money));
    await p.goto(base+"impact.html#mode=bills&wage=9999");
    await p.waitForSelector("#share:disabled");
    assert.deepEqual(await totals(),[]);
    await p.click("[type=reset]");
    assert.deepEqual(await totals(),[3924,6209,8536,6059].map(money));
    await p.goto(link);
    await p.waitForSelector("#loss-count");
    assert.deepEqual(await totals(), amounts);
    await p.reload();
    await p.waitForSelector("#loss-count");
    assert.deepEqual(await totals(), amounts);
    await p.selectOption("#preset","601");
    assert.deepEqual(await totals(), [3924,6059].map(money));
    await p.fill("[name=years]","10");
    await p.fill("[name=delay]","1");
    await p.check("[name=older]");
    assert.deepEqual(await totals(), [4949,7436].map(money));
    await p.check("[name=keep]");
    assert.deepEqual(await totals(), [4949,7567].map(money));
    await p.fill("[name=own]","101");
    assert.deepEqual(await totals(), []);
    assert.ok(await p.isDisabled("#share"));
  });
}

async function briefPreview(page,lang,name,width) {
  await page.setViewportSize({width,height:900});
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PENSION_PREVIEWS) await page.screenshot({
    path:process.env.PENSION_PREVIEWS+"/"+lang+"-"+name+"-"+width+".png",fullPage:true});
}

for (const lang of ["he","en"]) {
  test(lang+" legislative impact and simulator agree",async t=>{
    const p=await open(t,lang,"index.html");
    await p.click('.examples a[href*="קצבת"]');
    const shortcut=p.locator('td.instrument .primary-tool[href="bills.html"]');
    await shortcut.waitFor();
    await p.setViewportSize({width:1170,height:820});
    const row=p.locator("tbody tr").first();
    assert.ok((await row.boundingBox()).height < 120);
    assert.equal(await row.locator("a:visible").count(),2); // title and one shortcut
    await shortcut.click();
    await p.waitForSelector(".pay");
    assert.equal(await p.innerText("#gap"),money(2327));
    await briefPreview(p,lang,"bills",1360);
    await briefPreview(p,lang,"bills",390);
    for(const [profile,gap] of [["solo",0],["family",2327],["couple",565]]) {
      await p.click('[data-profile="'+profile+'"]');
      assert.equal(await p.innerText("#gap"),money(gap));
    }
    await p.click('#comparison a[href$="#bill-381"]');
    await p.waitForSelector("#bill-381[open]");
    await p.click('[data-profile="solo"]');
    assert.equal(await p.innerText("#gap"),money(0));
    await p.goBack();
    await p.waitForSelector('[data-profile="couple"][aria-pressed=true]');
    assert.equal(await p.innerText("#gap"),money(565));
    await p.goForward();
    await p.waitForSelector('[data-profile="solo"][aria-pressed=true]');
    assert.equal(await p.innerText("#gap"),money(0));
    await p.goBack();
    await p.waitForSelector('[data-profile="couple"][aria-pressed=true]');
    await briefPreview(p,lang,"amendment",390);
    await p.reload();
    await p.waitForSelector("#bill-381[open]");
    assert.equal(await p.innerText("#gap"),money(565));
    const expected=await p.locator(".pay bdi:first-of-type").allTextContents();
    assert.deepEqual(expected,[2762,4667,5232,4131].map(money));
    await p.click("#simulator");
    await p.waitForSelector(".amount-row");
    assert.deepEqual(await p.locator(".amount-row .line:first-child bdi").allTextContents(),expected);
  });

  test(lang+" bill search and edited scenarios round trip through the amendment",async t=>{
    const p=await open(t,lang,"laws.html?q=381");
    await p.click('td.instrument .primary-tool[href="bills.html#bill-381"]');
    await p.waitForSelector("#bill-381[open]");
    const bill=JSON.parse(read("api/v1/pensions.json")).bills.find(b=>b.billNumber===381);
    const links=await p.locator("#bill-381 a").evaluateAll(nodes=>nodes.map(n=>n.href));
    assert.ok(links.includes(bill.pdf));
    assert.ok(links.some(url=>url.endsWith("/"+bill.sourceHead)));
    assert.ok((await p.innerText("#bill-381")).includes(String(bill.scan.tested)));
    await p.click("#simulator");
    await p.fill("[name=years]","11");
    await p.fill("[name=delay]","3");
    await p.selectOption("[name=kids]","1");
    await p.selectOption("[name=wage]","13566");
    await p.check("[name=older]");
    await p.check("[name=keep]");
    const amounts=await p.locator(".amount-row .line:first-child bdi").allTextContents();
    await p.click('.amount-row a[href*="bill-381"]');
    await p.waitForSelector("#bill-381[open]");
    assert.equal(new URL(p.url()).search,"");
    assert.deepEqual(await p.locator(".pay bdi:first-of-type").allTextContents(),amounts);
    await p.click("#simulator");
    await p.waitForSelector(".amount-row");
    assert.deepEqual(await p.locator(".amount-row .line:first-child bdi").allTextContents(),amounts);
    await p.goto(base+"bills.html#scenario&kids=-2");
    await p.waitForSelector("#scenario:not(:empty)");
    assert.equal(await p.isVisible(".brief-grid"),false);
  });
}

for(const lang of ["he","en"]) {
  test(lang+" claim evidence, direct links and reproducible example",async t=>{
    const p=await open(t,lang,"bills.html");
    await p.click(".check-cta");
    await p.waitForSelector("#evidence .stat");
    assert.equal(await p.innerText(".stat bdi"),money(2327));
    assert.deepEqual(await p.locator(".witness bdi").allTextContents(),[6209,8536].map(money));
    await briefPreview(p,lang,"claims",1360);
    await briefPreview(p,lang,"claims",390);
    await p.click('#checks a[href="#no-loss"]');
    await p.waitForSelector('#checks [href="#no-loss"][aria-current]');
    assert.equal(await p.innerText(".stat bdi"),"3 / 3");
    await briefPreview(p,lang,"guarantee",1360);
    await p.click('#checks a[href="#highest"]');
    await p.waitForSelector('#checks [href="#highest"][aria-current]');
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{
      value:{writeText:url=>{window.shared=url;}}}));
    await p.click("#copy-claim");
    assert.equal(await p.evaluate(()=>window.shared),base+"claims.html#highest");
    await p.reload();
    await p.waitForSelector("#evidence .stat");
    assert.deepEqual(await p.locator(".witness bdi").allTextContents(),[3442,3442,2754].map(money));
    await p.click('#evidence a[href*="household=solo"]');
    await p.waitForSelector(".pay");
    assert.equal(await p.innerText("#gap"),money(0));
  });

  test(lang+" keep personal scenarios separate from claim examples and shared links",async t=>{
    const p=await open(t,lang,"bills.html?household=couple");
    await p.click("#checks-link");
    await p.waitForSelector("#selected-scenario");
    assert.match(await p.innerText("#selected-scenario"),/565/);
    assert.equal(await p.innerText(".stat bdi"),money(2327));
    await p.click('#checks [href="#highest"]');
    await p.waitForSelector('#checks [href="#highest"][aria-current]');
    assert.ok(await p.locator("#checks [aria-current]").evaluate(a=>a===document.activeElement));
    await p.reload();
    await p.waitForSelector("#selected-scenario");
    await p.keyboard.press("Tab");
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(()=>document.activeElement.id),"main");
    assert.equal(new URL(p.url()).hash,"#highest");
    assert.equal(await p.innerText(".stat bdi"),money(3442));
    await p.click("#lang");
    assert.match(await p.innerText("#selected-scenario"),/565/);
    await p.click("#back-comparison");
    await p.waitForSelector('[data-profile="couple"][aria-pressed=true]');
    assert.equal(await p.innerText("#gap"),money(565));
    await p.click("#simulator");
    await p.selectOption("[name=wage]","13566");
    await p.fill("[name=years]","12");
    const expected=await p.locator(".amount-row .line:first-child bdi").allTextContents();
    await p.click('#distribution a[href*="claims.html"]');
    await p.waitForSelector('#checks [href^="#no-loss"][aria-current]');
    await p.click('#checks [href^="#highest"]');
    await p.waitForSelector('#checks [href^="#highest"][aria-current]');
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{
      value:{writeText:url=>{window.shared=url;}}}));
    await p.click("#copy-claim");
    assert.equal(await p.evaluate(()=>window.shared),base+"claims.html#highest");
    await p.click('[data-bill="381"]');
    await p.waitForSelector("#bill-381[open]");
    assert.deepEqual(await p.locator(".pay bdi:first-of-type").allTextContents(),expected);
  });

  test(lang+" claim checks connect to search and the human review question",async t=>{
    const p=await open(t,lang,"laws.html?q=pension");
    await p.waitForSelector(".primary-tool");
    assert.equal(await p.locator('a[href="claims.html"]:visible').count(),0);
    await p.locator(".law-toggle").first().press("Space");
    await p.locator('.law-tools a[href="claims.html"]').waitFor();
    await checkLayout(p);
    await p.click('.law-tools a[href="claims.html"]');
    await p.waitForSelector(".stat");
    await checkLayout(p);
    await p.click('.limits a[href="review.html#pension"]');
    await p.waitForSelector('#model-links a[href="claims.html"]',{state:"attached"});
    assert.equal(await p.inputValue("#question"),"pension");
    assert.equal(await p.locator('#model-links a[href="bills.html"]').count(),1);
  });
}

test("Live Knesset API matches the rendered comparison and catalog", async t=>{
  const page=await open(t,"en","impact.html");
  await page.waitForSelector(".amount-row");
  const estimates=await page.evaluate(async()=>{
    const {compare}=await import("./api/v1/pension.js");
    const root=new URL("./api/v1/",location.href);
    const {bills}=await (await fetch(new URL("pensions.json",root))).json();
    const results=[];
    for (const bill of bills) {
      const doc=await (await fetch(new URL(bill.href,root))).json();
      const data=compare(bill.billId,{older:false,partner:true,kids:2,years:0,delay:0});
      if (doc.pr!==data.pr || doc.billId!==bill.billId || doc.sourceHead!==data.sourceHead ||
          doc.modelRevision!==data.modelRevision || data.wage!==13769 ||
          !data.assumptions.seniorityOnChildren || !doc.examples.some(row=>
        row.proposedILS===data.proposedILS && row.todayILS===data.todayILS))
        throw new Error("API report and module disagree");
      results.push(data.proposedILS);
    }
    return results;
  });
  assert.deepEqual(await page.locator(".amount-row .line:first-child bdi").allTextContents(),
    [3924,...estimates].map(money));
  await page.fill("[name=years]","25");
  await page.selectOption("[name=kids]","0");
  const couple=await page.evaluate(async()=>{
    const {compare}=await import("./api/v1/pension.js");
    return compare(2246035,{older:false,partner:true,kids:0,years:25,delay:0});
  });
  const today=page.locator(".amount-row").first();
  assert.equal(await today.locator(".line:first-child bdi").innerText(),money(couple.todayILS));
  assert.equal(await today.locator(".alternative bdi").innerText(),
    money(couple.alternatives.withoutSeniorityOnDependants.todayILS));
});

for (const lang of ["he","en"]) {
  test(lang+" homepage thanks merged community authors and respects opt-outs",async t=>{
    const p=await open(t,lang,"index.html");
    const endpoint="https://api.github.com/repos/matanpaul/lean-israel-law/pulls?*";
    const entry=(number,login,extra={})=>({number,merged_at:"2026-12-13",base:{ref:"main"},
      user:{login,type:"User"},labels:[],...extra});
    let calls=0;
    await p.route(endpoint,route=>{
      calls++;
      return route.fulfill({headers:{"access-control-allow-origin":"*"},json:[
        entry(21,"author"),entry(22,"author"),entry(23,"other"),entry(24,"matanpaul"),
        entry(25,"ignored",{merged_at:null}),entry(26,"optout",{labels:[{name:"no-homepage-credit"}]}),
        entry(27,"bot",{user:{login:"bot",type:"Bot"}}),entry(28,"bad/path"),
        entry(29,"staged",{base:{ref:"dev"}})
      ]});
    });
    await p.setViewportSize({width:375,height:850});
    await p.reload();
    await p.waitForSelector("#community li");
    assert.deepEqual(await p.locator("#community li a").allTextContents(),["@author","#21","#22","@other","#23"]);
    assert.equal(await p.getAttribute("#community li a:nth-child(2)","href"),"https://github.com/matanpaul/lean-israel-law/pull/21");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await p.click("#lang");
    await p.reload();
    await p.waitForSelector("#community li");
    assert.equal(calls,1);
    await p.evaluate(()=>sessionStorage.clear());
    await p.route(endpoint,r=>r.fulfill({status:403,headers:{"access-control-allow-origin":"*"}}));
    await p.reload();
    assert.ok(await p.isVisible("#community > a"));
    assert.equal(await p.locator("#community li").count(),0);
  });
}

test("area of law narrows results, keeps their order and explains inherited areas", async t => {
  const page = await open(t, "he", "laws.html?q=" + encodeURIComponent("שכר"));
  const total = async () => {
    await page.waitForFunction(() => {
      const line = document.querySelector(".result-line");
      return line && !/מחפשים|Searching/.test(line.textContent);
    });
    return Number((await page.textContent(".result-line [role=status]")).match(/(?:מתוך|of) ([\d,]+)/)[1].replace(",", ""));
  };
  const all = await total();
  const label = await page.textContent("#area option[value='תעסוקה']");
  const count = Number(label.match(/\(([\d,]+)\)/)[1].replace(",", ""));
  await page.selectOption("#area", "תעסוקה");
  assert.equal(await total(), count);
  assert.ok(count > 0 && count < all);
  assert.equal(new URL(page.url()).searchParams.get("area"), "תעסוקה");

  // The choice survives a reload and a language change.
  await page.reload();
  assert.equal(await total(), count);
  await page.click("#lang");
  assert.match(await page.locator("#area option:checked").textContent(), /^Employment \(/);
  await page.click(".result-line button");
  assert.equal(await page.inputValue("#area"), "");
  assert.equal(new URL(page.url()).searchParams.get("area"), null);

  await page.fill("#q", "תקנות שעות עבודה בשמירה");
  await page.locator(".law-toggle").first().click();
  const areas = page.locator(".law-areas").first();
  assert.match(await areas.textContent(), /Employment.*inferred from an opening reference to חוק שעות עבודה ומנוחה/);
  await areas.locator("a").first().click();
  await page.waitForSelector(".tablebox");
  assert.equal(await page.inputValue("#area"), "תעסוקה");
});

test("the catalog explains authority, title and ambiguous area matches in both languages", async t => {
  const page = await open(t, "he", "laws.html");
  await page.waitForSelector("td.instrument");
  const titles = JSON.parse(read("data/laws.json")).map(row => row[0]);
  const examples = [
    ["הפסקת חברות בכנסת לפי הוראות סעיף 42ג", /פנסיה.*שירות הציבור.*פסקת ההסמכה.*חוק גמלאות/, /Public service.*inferred.*authority clause/],
    ["צו הטיס (הגבלות על הטיסה ואכרזת אזור אסור) (אזור הגדה המערבית)", /משוער לפי התאמת הכותרת.*חוק הטיס/, /inferred from a title match with חוק הטיס/],
    ["תקנות בתי המשפט (גישור)", /מוזכרים כמה חוקים/, /Several laws are mentioned.*inferred/],
  ];
  for (const [part, hebrew, english] of examples) {
    const title = titles.find(s => s.includes(part));
    assert.ok(title, part);
    await page.fill("#q", title);
    await page.locator(".law-toggle").first().click();
    const note = page.locator(".law-areas").first();
    assert.match(await note.textContent(), hebrew);
    await page.click("#lang");
    if (!await note.isVisible()) await page.locator(".law-toggle").first().click();
    assert.match(await note.textContent(), english);
    await page.click("#lang");
  }
});

test("search works without the areas file", async t => {
  const page = await open(t, "he", "index.html");
  await page.route("**/areas.json*", route => route.fulfill({ status: 404 }));
  await page.goto(base + "laws.html?area=" + encodeURIComponent("תעסוקה"));
  await page.waitForSelector(".tablebox");
  assert.equal(await page.locator("#area").isVisible(), false);
  assert.match(await page.textContent(".result-line"), /6,239/);
});

for (const language of ["he", "en"]) {
  test(language + " Z3 report connects the original gaps to the added examples", async t => {
    const p = await open(t, language, "discovery.html");
    await p.waitForSelector("#dc-report:not([hidden])");
    await checkLayout(p);
    const rules = p.locator("#dc-rules details");
    assert.equal(await rules.count(), 54);
    assert.equal(await p.locator("#dc-rules .dc-case").count(), 67);
    assert.equal(await p.locator("#dc-rules mark").count(), 80);
    assert.equal(await p.locator("#dc-interactions details").count(), 9);
    assert.deepEqual(await p.locator("#dc-comparison tbody tr:last-child td").allTextContents(), ["80", "0"]);
    assert.match(await p.getAttribute("a.dc-download", "href"), /^discovery-evidence\.zip/);
    await p.fill("#dc-query", "R2934042L109");
    assert.equal(await rules.count(), 1);
    await p.click("#dc-rules summary");
    assert.match(await p.innerText("#dc-rules .dc-case"), /acting = 2/);
    for (const width of [360, 900, 1280]) {
      await p.setViewportSize({width, height: 820});
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await p.click("#lang");
    assert.ok(await p.isVisible("#dc-rules .dc-case"));
    await p.click("#dc-clear");
    await p.selectOption("#dc-filter", "inactive");
    assert.equal(await rules.count(), 2);
    await p.selectOption("#dc-filter", "equivalent");
    assert.equal(await rules.count(), 1);
  });
}

for (const language of ["he", "en"]) {
  test(language + " numerical gap sources, intervals and filters", async t => {
    const p = await open(t, language, "consequences.html?gap=gap_R3098661L6024_1");
    const panel = p.locator("#audit-gap-list");
    await panel.locator("details[open]").first().waitFor();
    assert.match(await panel.innerText(),/band_gap_R3098661L6024_1/);
    assert.match(await panel.innerText(),/2500/);
    assert.ok(await panel.locator("li a").count() >= 2);
    await checkLayout(p);
    await p.locator("#audit-gap-reset").click();
    await p.locator("#audit-gap-filter").selectOption("open");
    assert.equal(await panel.locator(":scope > details").count(),2);
    await p.locator("#audit-gap-query").fill("R3082725L569");
    await panel.locator("summary").first().click();
    assert.match(await panel.innerText(),/31–45/);
    assert.match(await panel.innerText(), /DeepReview\.lean/);
    await checkLayout(p);
    await p.locator("#audit-gap-reset").click();
    await p.locator("#audit-gap-filter").selectOption("resolved");
    assert.equal(await panel.locator(":scope > details").count(),1);
    await panel.locator("summary").first().click();
    assert.match(await panel.innerText(),/R2996634L281/);
    assert.ok(await panel.locator(".audit-followup li a").count() >= 3);
    await checkLayout(p);
  });

  test(language + " follow-ups link to the three source reviews", async t => {
    const p = await open(t, language, "consequences.html#audit-followups");
    const box = p.locator("#audit-deep-list");
    await box.locator("article").first().waitFor();
    assert.equal(await box.locator("[data-decision=open]").count(),2);
    assert.equal(await box.locator("[data-decision=resolved]").count(),1);
    await checkLayout(p);
    await box.locator('a[href="?gap=gap_R3098661L6024_1"]').click();
    const detail = p.locator("#audit-gap-list .audit-followup");
    await detail.waitFor();
    assert.match(await detail.innerText(),/DeepReview\.lean/);
    assert.match(await detail.innerText(),/shopExceptionDelta/);
    const events = detail.locator(".audit-record time");
    assert.equal(await events.count(),4);
    assert.equal(await events.nth(2).innerText(),"2017-01-05");
    await detail.locator(".audit-record summary").click();
    assert.ok(await detail.locator(".audit-record li a").count() >= 3);
    await checkLayout(p);
    const sources = detail.locator(".audit-practice details");
    await sources.locator("summary").click();
    assert.ok(await sources.locator("li a").count() >= 4);
    await checkLayout(p);
    await p.locator("#audit-gap-query").fill("firstLateDisagreement");
    await p.locator("#audit-gap-list > details > summary").click();
    assert.match(await detail.innerText(),/PracticeReview\.lean/);
    assert.match(await detail.innerText(),/day 32/);
    assert.match(await detail.innerText(),/RecordReview\.lean/);
    assert.equal(await events.first().innerText(),"2013-11-22");
    assert.equal(await events.nth(5).innerText(),"2016-12-21");
    assert.equal(await events.last().innerText(),"2019-11-12");
    await checkLayout(p);
  });

  test(language + " risk report distinguishes witnesses from hypotheses", async t => {
    const p = await open(t, language, "consequences.html?risk=gapLiftEndpoint");
    const panel = p.locator("#audit-risk-cases");
    await panel.locator("details[open]").waitFor();
    assert.match(await panel.innerText(),/gapLiftBands/);
    assert.match(await p.innerText("#audit-risk-summary"),/146/);
    for (const [index,proof] of [[1,"leaseSecurityTotal"],[2,"shiftBounds"],[3,"cycleGrantElection"]]) {
      await p.locator("#audit-risk-tabs button").nth(index).click();
      assert.ok((await panel.innerText()).includes(proof));
    }
    await checkLayout(p);
    for (const [value,n] of [["riskFact","4,897"],["riskBack","496"],["riskCycle","655"],["riskDuty","1,522"],["riskSplit","3,456"],["riskGap","123"]]) {
      await p.selectOption("#audit-filter",value);
      assert.ok((await p.innerText("#audit-count")).endsWith(n));
    }
    await p.fill("#audit-search","R3098661L6024");
    await p.locator("#audit-list > details > summary").first().click();
    await p.locator("#audit-list pre").filter({hasText:"RiskGaps.lean"}).first().waitFor();
    assert.match(await p.innerText("#audit-list"),/2499 → 2500 → 2501/);
    await checkLayout(p);
  });

  test(language + " overlap decisions link to independent controls and priority witnesses", async t => {
    const p = await open(t, language, "consequences.html?overlap=1785");
    const panel = p.locator("#audit-overlap-list");
    await panel.locator("details[open]").waitFor();
    assert.match(await panel.innerText(), /wageAgreement/);
    await p.click("#audit-overlap-reset");
    assert.match(await p.innerText("#audit-overlap-count"), /671/);
    await p.selectOption("#audit-overlap-filter", "forced");
    assert.match(await p.innerText("#audit-overlap-count"), /342/);
    await p.selectOption("#audit-overlap-filter", "priority");
    assert.equal(await panel.locator("details").count(), 1);
    assert.match(await panel.innerText(), /4746/);
    await checkLayout(p);
    await panel.locator("button").first().click();
    await p.waitForSelector("#audit-list > details[open]");
    assert.match(await p.innerText("#audit-list"), /override1320/);
  });

  test(language + " second search distinguishes modeled pairs from suggestions", async t => {
    const p = await open(t, language, "consequences.html?view=second");
    await p.waitForSelector("#audit-list > details");
    assert.match(await p.innerText("#audit-count"), /141/);
    assert.match(await p.innerText("#audit-second-report"), /9,273/);
    await p.selectOption("#audit-filter", "unmapped");
    assert.match(await p.innerText("#audit-count"), /15,545/);
    await p.selectOption("#audit-filter", "investigated");
    assert.match(await p.innerText("#audit-count"), /9,425/);
    await p.fill("#audit-search", "R3073765L109");
    await p.locator("#audit-list > details > summary").first().click();
    await p.locator("#audit-list .audit-path pre").filter({hasText:"OpponentSearch.lean"}).first().waitFor();
    await checkLayout(p);
    await p.click("#audit-rescreen a[href*=R3073764L277]");
    await p.waitForSelector("#audit-list > details[open]");
    assert.match(await p.innerText("#audit-list"), /override13[0-9]{2}/);
  });

  test(language + " candidate review links scope tests and modeled priorities", async t => {
    const p = await open(t, language, "consequences.html?lead=27621");
    await p.waitForSelector("#audit-lead-panel[open]");
    const leads = p.locator("#audit-lead-list > details");
    assert.equal(await leads.count(), 1);
    assert.match(await leads.first().innerText(), /release01_27621/);
    await p.click("#audit-lead-reset");
    assert.match(await p.innerText("#audit-lead-count"), /1,338/);
    await p.selectOption("#audit-lead-filter", "priority");
    assert.equal(await leads.count(), 6);
    await leads.first().locator(":scope > summary").click();
    assert.match(await leads.first().innerText(), /Conversion.ownChangeOnly/);
    await leads.first().locator(".audit-shortcuts button").click();
    assert.match(await p.innerText("#audit-list"), /override1156|override115[789]|override116[01]/);
    await p.selectOption("#audit-lead-filter", "legal");
    assert.equal(await leads.count(), 2);
    await p.fill("#audit-lead-query", "#6061");
    await leads.first().locator(":scope > summary").click();
    assert.match(await leads.first().innerText(), /wageScope6061/);
    assert.match(await leads.first().innerText(), /singleAdvance6061/);
    assert.equal(await leads.first().locator(".audit-review li a").count(), 9);
    await p.fill("#audit-lead-query", "");
    await p.selectOption("#audit-lead-filter", "timing");
    assert.equal(await leads.count(), 1);
    await leads.first().locator(":scope > summary").click();
    assert.match(await leads.first().innerText(), /creditUnavailable30325/);
    assert.equal(await leads.first().locator(".audit-review li a").count(), 7);
    await p.setViewportSize({width:375,height:800});
    await checkLayout(p);
  });

  test(language + " current rule comparison links a witness and control", async t => {
    const p = await open(t, language, "consequences.html#audit-latest");
    await p.waitForSelector("#audit-results:not([hidden])");
    assert.match(await p.innerText("#audit-reach"),/17,054/);
    await p.click("#audit-screen-limits summary");
    assert.match(await p.innerText("#audit-ranked"),/55,549/);
    const result = await p.innerText("#audit-title");
    assert.match(result, /override[0-9]+/);
    await p.selectOption("#audit-network","ordinary");
    assert.ok((await p.innerText("#audit-title")).includes(result.match(/override[0-9]+/)[0].replace("override","control")));
    await p.click("#audit-wiring");
    assert.ok((await p.locator("#audit-list > details[open]").innerText()).includes("R3099028L1399"));
    for (const id of ["2","0","1","3"]) {
      await p.selectOption("#audit-council",id);
      assert.ok((await p.innerText("#audit-council-result")).includes("council"+id));
    }
    await p.click("#audit-committee-link");
    assert.match(await p.innerText("#audit-committee[open]"), /scope9/);
    await p.click("#audit-previous > summary");
    await p.click("#audit-sanction");
    const row = p.locator("#audit-list > details[open]");
    assert.match(await row.innerText(), /control1326/);
    assert.match(await row.innerText(), /override1326/);
    await p.click("#audit-added");
    await p.locator("#audit-list > details > summary").first().click();
    await row.locator(".audit-path pre").first().waitFor();
    assert.match(await row.innerText(), /Candidates\.lean/);
    await p.locator("#audit-trios summary").nth(8).click();
    assert.match(await p.innerText("#audit-trios"), /scope8/);
    await checkLayout(p);
  });

  test(language + " consequence audit traces conflicts to evidence and source drafts", async t => {
    const p = await open(t, language, "consequences.html");
    await p.waitForSelector("#audit-results:not([hidden])");
    const report = JSON.parse(read("consequences-data.json"));
    assert.match(await p.innerText("#audit-current-summary"), /15,545/);
    await p.click("#audit-previous > summary");
    await p.selectOption("#audit-filing","31");
    assert.match(await p.innerText("#audit-filing-result"), /31/);
    await p.selectOption("#audit-filing","30");
    assert.match(await p.innerText("#audit-filing-result"), /85/);
    const rows = p.locator("#audit-list details");
    assert.equal(await rows.count(), report.summary.baseline.open);
    await p.click("#audit-all");
    assert.match(await p.innerText("#audit-count"), /17,054/);
    await p.click("#audit-added");
    assert.match(await p.innerText("#audit-count"), /2,041/);
    await p.click("#audit-revised");
    assert.match(await p.innerText("#audit-count"), /14$/);
    await rows.first().locator(":scope > summary").click();
    await rows.first().locator(".audit-rule pre").first().waitFor();
    assert.match(await rows.first().innerText(), /Revisions30\.lean/);
    await p.click("#audit-wave");
    assert.ok((await p.innerText("#audit-count")).endsWith(String(report.wave.pairs.length)));
    await p.locator("#audit-trios summary").nth(5).click();
    assert.match(await p.innerText("#audit-trios"), /scope5/);
    await p.click("#audit-followup");
    assert.ok((await p.innerText("#audit-count")).endsWith(String(report.followup.pairs.length)));
    await p.click("#audit-cohort");
    assert.match(await p.innerText("#audit-count"), /6,950/);
    assert.match(await p.innerText("#audit-gap"), /transition_gap/);
    await p.click("#audit-extended");
    assert.ok((await p.innerText("#audit-count")).endsWith(String(report.extension.pairs.length)));
    await p.click("#audit-linked");
    assert.match(await p.innerText("#audit-count"), /139/);
    await p.locator("#audit-timing button").first().click();
    assert.match(await p.innerText("#R3099043L1005"), /duringDay_both/);
    assert.match(await p.innerText("#R3099043L1005"), /Candidates.lean/);
    await p.locator("#audit-trios summary").nth(2).click();
    assert.match(await p.innerText("#audit-trios"), /scope2/);
    await checkLayout(p);
    await p.click("#audit-batch-rules");
    assert.match(await p.innerText("#audit-count"), /1,628/);
    await p.click("#audit-repairs");
    assert.match(await p.innerText("#audit-count"), /100/);
    await p.click("#audit-batch-pairs");
    const batch = new Set(report.expansion.batch.added);
    const pairs = report.pairs.filter(item=>item.keys.some(k=>batch.has(k)));
    assert.ok((await p.innerText("#audit-count")).endsWith(String(pairs.length)));
    await p.click("#audit-expansion");
    assert.match(await p.innerText("#audit-count"), /78/);
    await p.locator("#audit-examples button").first().click();
    assert.match(await p.innerText("#pair-164"), /control164/);
    await p.locator("#audit-examples button").last().click();
    assert.match(await p.innerText("#pair-112"), /raw112/);
    await checkLayout(p);
    await p.click("#audit-scoped");
    assert.equal(await rows.count(), report.summary.firstReview.open);
    assert.equal(report.summary.results.open, 0);
    for (const [id,proof] of [[14,"noticeAndKnowledge"],[76,"grossAndPayable"]]) {
      const pair = p.locator("#pair-" + id);
      await pair.locator(":scope > summary").click();
      await pair.locator(".audit-review li").first().waitFor();
      assert.equal(await pair.locator(".audit-review li").count(), 4);
      assert.ok((await pair.innerText()).includes(proof));
      assert.ok((await pair.innerText()).includes("FirstReview.effective" + id));
      await checkLayout(p);
    }
    await p.selectOption("#audit-filter", "separate");
    assert.equal(await rows.count(), 2);
    await rows.first().locator("summary").click();
    await p.waitForSelector(".audit-review a");
    assert.match(await p.innerText(".audit-review"), /voucher_channel_satisfied/);
    await p.click("#audit-list details details summary");
    assert.match(await p.innerText("#audit-list details details"), /paidByProjectVoucher/);
    await p.click("#audit-reviewed");
    await p.fill("#audit-search","8068/11");
    assert.equal(await rows.count(), 1);
    await rows.first().locator("summary").click();
    await p.waitForSelector(".audit-review a");
    assert.match(await p.innerText("#audit-list"), /control13/);
    assert.equal(await p.locator(".audit-review a").count(), 2);
    await checkLayout(p);
    await p.click("#audit-new-pairs");
    assert.equal(await rows.count(), report.update.pairs.length);
    await p.click("#audit-new-rules");
    assert.equal(await rows.count(), 30);
    await p.fill("#audit-search","R2962156");
    assert.equal(await rows.count(), 10);
    await p.click("#audit-boundaries summary");
    assert.match(await p.innerText("#audit-boundaries"), /panicThreshold/);
    await p.locator("#audit-stories button").last().click();
    await p.waitForSelector("#audit-list details[open] blockquote");
    assert.match(await p.innerText("#audit-list details[open]"), /grossAndPayable/);
    await p.click("#audit-new-pairs");
    await p.click("#pair-77 > summary");
    await p.waitForSelector("#audit-list details[open] blockquote");
    assert.match(await p.innerText("#audit-list details[open]"), /effective\d+/);
    assert.equal(await p.locator("#audit-list details[open] blockquote").count(), 2);
    await p.click("#lang");
    assert.match(await p.innerText("#audit-list details[open]"), /coveredPersonalInterest/);
    await p.click("#audit-list details[open] a[href^='?pair=']");
    await p.waitForSelector("#audit-list details[open] blockquote");
    assert.match(await p.innerText("#audit-list details[open]"), /planning_member.cast_vote_on_matter/);
    await p.click("#audit-reset");
    await p.fill("#audit-search","R2935355L60");
    await rows.first().locator("summary").click();
    await p.waitForSelector("#audit-list details[open] blockquote");
    assert.match(await p.innerText("#audit-list details[open]"), /buyerKnewOfNonConformityAtConclusion/);
    await checkLayout(p);
    await p.click("#audit-reset");
    await p.selectOption("#audit-filter", "cross");
    assert.equal(await rows.count(), 30);
    await p.click("#audit-more");
    assert.equal(await rows.count(), report.summary.cross_revision);
    assert.equal(await p.locator("#audit-more").isVisible(), false);
    await p.selectOption("#audit-filter", "rules");
    await p.click("#audit-more");
    assert.equal(await rows.count(), 80);
    await p.fill("#audit-search","R3104344L122");
    assert.equal(await rows.count(), 1);
    await p.click("#audit-list summary");
    await p.click("#audit-list details button");
    assert.match(await p.innerText("#audit-list details[open]"), /employer.employ_overtime/);
  });
}

async function checkTranslationRows(page) {
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 800, 801, 1190]) {
    await page.setViewportSize({width, height:850});
    const rows = await page.locator("#tx-cases > details > summary, #tx-list > details > summary")
      .evaluateAll(summaries => summaries.map(summary => {
        const centers = [...summary.querySelectorAll("span, small")].map(cell => {
          const range = document.createRange();
          range.selectNodeContents(cell.firstChild);
          const {top, height} = range.getBoundingClientRect();
          return top + height / 2;
        });
        return [summary.parentElement.id, ...centers];
      }));
    for (const [row, title, id, status] of rows) {
      assert.ok(Math.abs(id - status) <= 1, row + " ID and status at " + width);
      if (width > 800) assert.ok(Math.abs(id - title) <= 1, row + " ID and title at " + width);
      else assert.ok(id > title, row + " metadata below title at " + width);
    }
  }
}

for (const language of ["he", "en"]) {
  test(language + " translation audit separates source issues from mutation gaps", async t => {
    const p = await open(t, language, "translation.html?case=R3023928L77");
    await p.waitForSelector("#tx-cases details[open] blockquote");
    assert.equal(await p.locator("#tx-cases details").count(), 48);
    assert.equal(await p.locator("#tx-cases summary .scope").count(), 42);
    assert.match(await p.innerText("#tx-cases details[open]"), /commissionDirections18YOr18YA/);
    assert.equal(await p.locator(".tx-outcomes > div").count(), 2);
    await checkTranslationRows(p);
    await checkLayout(p);
    await p.click("#lang");
    assert.match(await p.innerText("#tx-cases details[open]"), /Readings.lean/);
    await p.click('[data-kind="proposed"]');
    assert.equal(await p.locator("#tx-cases details").count(), 4);
    await p.click('[data-kind="all"]');
    await p.click('#tx-metrics a[href="?filter=open#tx-explore"]');
    await p.waitForSelector("#tx-list > details");
    assert.equal(await p.inputValue("#tx-filter"), "open");
    assert.equal(await p.locator("#tx-list > details").count(), 8);
    await p.selectOption("#tx-filter", "adopted");
    assert.equal(await p.locator("#tx-list > details").count(), 21);
    await p.selectOption("#tx-filter","all");
    await p.click("#tx-more");
    assert.equal(await p.locator("#tx-list details").count(), 75);
    await p.fill("#tx-query","R3008074L52");
    await p.click("#tx-list summary");
    await p.waitForSelector("#tx-list blockquote");
    assert.match(await p.innerText("#tx-list"), /difference0/);
    await checkLayout(p);
    await p.click("#tx-list .tx-fact summary >> nth=0");
    assert.match(await p.innerText("#tx-list .tx-fact[open]"), /change0_0/);
    await p.click("#case-R3099043L44 summary");
    await p.click('a[href="?rule=R3099043L1397"]');
    await p.waitForSelector("#rule-R3099043L1397[open] blockquote");
    assert.match(await p.innerText("#tx-list"),/bankingCorporation/);
    await p.fill("#tx-query","");
    await p.selectOption("#tx-filter","review");
    assert.ok(await p.locator("#tx-list details").count() > 0);
  });
}
