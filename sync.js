(() => {
  "use strict";

  const WIDGET_ID = "qms-t100-batch-sync";
  const FACTORY_VALUE = "泰国协创";
  const NODE_VALUE = "同步T100";
  const MAX_ITEMS = 2000;
  const ROW_SELECTOR = "tr.el-table__row, .el-table__row";
  const normalize = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const compact = (value) => normalize(value).replace(/[：:]/g, "").replace(/\s/g, "");

  let widget;
  let actionButton;
  let statusLine;
  let busy = false;
  let updateQueued = false;

  function visible(element) {
    if (!(element instanceof HTMLElement) || !element.isConnected) return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" &&
      Number(style.opacity || "1") > 0 && element.getClientRects().length > 0;
  }

  function tableContext() {
    const roots = [...document.querySelectorAll(".el-table")].filter(visible);
    for (const root of roots) {
      const body = [...root.querySelectorAll(".el-table__body-wrapper")]
        .find((candidate) => !candidate.classList.contains("el-table__fixed-body-wrapper") &&
          candidate.querySelector(ROW_SELECTOR));
      const header = root.querySelector(".el-table__header-wrapper:not(.el-table__fixed-header-wrapper)");
      const headerRow = header?.querySelector("thead tr");
      const headers = headerRow ? [...headerRow.querySelectorAll("th")].map((cell) => compact(cell.innerText || cell.textContent)) : [];
      if (!body || !headers.includes("QC单号") || !headers.includes("收料工厂") || !headers.includes("流程节点")) continue;
      return {
        root,
        body,
        selectionBodies: [...root.querySelectorAll(".el-table__fixed-body-wrapper")],
        headers,
        indexes: {
          qc: headers.indexOf("QC单号"),
          factory: headers.indexOf("收料工厂"),
          stage: headers.indexOf("流程节点")
        }
      };
    }
    return null;
  }

  function checkboxFor(row) {
    return row.querySelector("input.el-checkbox__original[type='checkbox'], input[type='checkbox']");
  }

  function rowValues(row) {
    const cells = [...row.children].filter((child) => child.matches("td, [role='cell']"));
    return cells.map((cell) => normalize(cell.innerText || cell.textContent));
  }

  function selectionRowFor(context, qc, fallbackRow) {
    const clones = context.selectionBodies.flatMap((body) =>
      [...body.querySelectorAll(ROW_SELECTOR)].filter(visible)
    );
    for (const row of clones) {
      const values = rowValues(row);
      if (values[context.indexes.qc] !== qc) continue;
      const checkbox = checkboxFor(row);
      const label = checkbox?.closest("label.el-checkbox, label");
      if (checkbox && label && visible(label)) return row;
    }
    return fallbackRow;
  }

  function readRows(context = tableContext()) {
    if (!context) return [];
    const rows = [...context.body.querySelectorAll(ROW_SELECTOR)].filter(visible);
    return rows.map((row) => {
      const values = rowValues(row);
      const qc = values[context.indexes.qc] || "";
      const selectionRow = qc ? selectionRowFor(context, qc, row) : row;
      const checkbox = checkboxFor(selectionRow);
      return {
        row,
        selectionRow,
        qc,
        factory: values[context.indexes.factory] || "",
        stage: values[context.indexes.stage] || "",
        values,
        checkbox
      };
    }).filter((item) => item.qc);
  }

  function isEligible(item) {
    const factory = compact(item.factory);
    return factory.includes("协创") && factory.includes("泰国") && compact(item.stage) === compact(NODE_VALUE);
  }

  function activePage() {
    return [...document.querySelectorAll(
      ".el-pagination .number.active, .el-pagination .el-pager .active, [aria-current='page']"
    )].filter(visible).map((element) => compact(element.innerText || element.textContent)).join(",");
  }

  function pageSignature(context = tableContext()) {
    const keys = readRows(context).map((item) => item.qc).join(",");
    return activePage() + "|" + keys;
  }

  function findFilterInput(placeholder) {
    return [...document.querySelectorAll("input.el-input__inner, input")]
      .find((input) => visible(input) && input.placeholder === placeholder) || null;
  }

  function visibleDropdownOptions() {
    return [...document.querySelectorAll(
      ".el-select-dropdown__item, [role='option'], [role='listbox'] [role='option']"
    )].filter(visible);
  }

  async function waitFor(predicate, timeoutMs = 2500) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const result = predicate();
      if (result) return result;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    return null;
  }

  async function waitForStableList(timeoutMs = 5000) {
    let signature = "";
    let stableSince = 0;
    return await waitFor(() => {
      if (isLoading()) {
        signature = "";
        stableSince = 0;
        return null;
      }
      const current = pageSignature();
      if (!current) return null;
      if (current !== signature) {
        signature = current;
        stableSince = Date.now();
        return null;
      }
      return Date.now() - stableSince >= 700 ? current : null;
    }, timeoutMs);
  }

  async function ensureFilter(placeholder, expectedValue) {
    const input = findFilterInput(placeholder);
    if (!input) throw new Error("找不到筛选项“" + placeholder + "”。");
    if (normalize(input.value) === expectedValue) return;

    input.click();
    const option = await waitFor(() => visibleDropdownOptions().find(
      (item) => normalize(item.innerText || item.textContent) === expectedValue
    ));
    if (!option) throw new Error("筛选菜单中没有“" + expectedValue + "”，已停止。");
    option.click();
    const updated = await waitFor(() => normalize(input.value) === expectedValue);
    if (!updated) throw new Error("筛选项未能确认设置为“" + expectedValue + "”。");
  }

  function findButton(text) {
    const matches = [...document.querySelectorAll("button, [role='button'], .el-button")]
      .filter(visible)
      .filter((element) => compact(element.innerText || element.textContent) === compact(text));
    return matches.length === 1 ? matches[0] : null;
  }

  function isLoading() {
    return [...document.querySelectorAll(".el-loading-mask, .el-loading-spinner")]
      .some(visible);
  }

  async function refreshList() {
    const query = findButton("查询");
    if (!query) throw new Error("找不到“查询”按钮，已暂停。");
    query.click();
    const startedLoading = await waitFor(isLoading, 1200);
    if (startedLoading) {
      const finished = await waitFor(() => !isLoading(), 15000);
      if (!finished) throw new Error("刷新同步T100列表超时，已暂停。");
    } else {
      // Some QMS versions do not show a loading mask for unchanged results.
      await new Promise((resolve) => window.setTimeout(resolve, 900));
    }
    if (!tableContext()) throw new Error("刷新后未能识别同步T100列表，已暂停。");
    if (!await waitForStableList()) throw new Error("刷新列表后状态不稳定，已暂停。");
  }

  function selected(item) {
    const input = item.checkbox;
    if (input?.checked) return true;
    return Boolean(input?.closest("label")?.classList.contains("is-checked"));
  }

  async function setSelected(item, checked) {
    const input = item.checkbox;
    if (!input) throw new Error("单据 " + item.qc + " 没有可用复选框。");
    if (selected(item) === checked) return;
    const label = input.closest("label.el-checkbox, label") || input.parentElement;
    if (!label || !visible(label)) throw new Error("无法操作单据 " + item.qc + " 的复选框。");
    label.click();
    const changed = await waitFor(() => selected(item) === checked);
    if (!changed) throw new Error("单据 " + item.qc + " 的勾选状态未确认。");
  }

  async function clearVisibleSelection() {
    for (const item of readRows()) {
      if (selected(item)) await setSelected(item, false);
    }
    if (readRows().some(selected)) throw new Error("无法清除页面上已有的勾选，已停止。");
  }

  async function selectKeys(keys) {
    await clearVisibleSelection();
    for (const key of keys) {
      const item = readRows().find((candidate) => candidate.qc === key && isEligible(candidate));
      if (!item) throw new Error("单据 " + key + " 已不在当前“同步T100”列表，未提交。");
      await setSelected(item, true);
    }
    const selectedKeys = readRows().filter(selected).map((item) => item.qc).sort();
    const expected = [...keys].sort();
    if (selectedKeys.length !== expected.length || selectedKeys.some((key, index) => key !== expected[index])) {
      throw new Error("勾选数量与本批次不一致，已停止，未点击同步。");
    }
  }

  function findNextPageButton() {
    const candidates = [...document.querySelectorAll(
      ".el-pagination .btn-next, .el-pagination button[aria-label='下一页'], .el-pagination button[title='下一页']"
    )].filter(visible);
    for (const candidate of candidates) {
      if (!candidate.disabled && candidate.getAttribute("aria-disabled") !== "true" &&
          !candidate.classList.contains("is-disabled")) return candidate;
    }
    return null;
  }

  function feedbackNodes() {
    return [...document.querySelectorAll(
      ".el-message, .el-notification, .el-message-box, .el-dialog, [role='alert']"
    )].filter(visible).filter((element) => normalize(element.innerText || element.textContent));
  }

  function feedbackOutcome(text) {
    const value = compact(text);
    if (!value) return null;
    const zeroFailure = /失败\s*[:：]?\s*0(?:条|个|笔|项)?/.test(normalize(text));
    if (/失败|错误|异常|error/i.test(value) && !zeroFailure) return "failure";
    if (/同步.*成功|成功.*同步|同步.*完成|操作成功|处理成功/.test(value)) return "success";
    if (zeroFailure && /成功|完成/.test(value)) return "success";
    if (/失败|错误|异常|error/i.test(value)) return "failure";
    return null;
  }

  function syncConfirmationDialog() {
    const dialogs = [...document.querySelectorAll(".el-message-box, .el-dialog, [role='dialog']")].filter(visible);
    for (const dialog of dialogs) {
      const text = compact(dialog.innerText || dialog.textContent);
      if (!/同步|T100/.test(text) || !/确认|确定|是否/.test(text)) continue;
      const button = [...dialog.querySelectorAll("button, [role='button'], .el-button")]
        .filter(visible)
        .find((candidate) => ["确定", "确认", "是"].includes(compact(candidate.innerText || candidate.textContent)));
      if (button) return button;
    }
    return null;
  }

  function rowStillAtSyncNode(key) {
    const item = readRows().find((candidate) => candidate.qc === key);
    return Boolean(item && isEligible(item));
  }

  async function waitSyncResult(keys, beforeMessages) {
    let noPendingSince = 0;
    let partialSince = 0;
    return await waitFor(() => {
      const messages = feedbackNodes();
      for (const element of messages) {
        const text = normalize(element.innerText || element.textContent);
        const prior = beforeMessages.get(element);
        if (prior === text) continue;
        const outcome = feedbackOutcome(text);
        if (outcome) return { outcome, text };
      }

      if (isLoading()) {
        noPendingSince = 0;
        partialSince = 0;
        return null;
      }
      const stillPending = keys.filter(rowStillAtSyncNode).length;
      if (stillPending === 0) {
        partialSince = 0;
        if (!noPendingSince) noPendingSince = Date.now();
        if (Date.now() - noPendingSince >= 900) {
          return { outcome: "success", text: "所有单据已离开同步T100节点。" };
        }
        return null;
      }
      noPendingSince = 0;
      if (stillPending < keys.length) {
        if (!partialSince) partialSince = Date.now();
        if (Date.now() - partialSince >= 1500) {
          return { outcome: "partial", text: "部分单据仍停留在同步T100节点。" };
        }
      } else {
        partialSince = 0;
      }
      return null;
    }, 25000);
  }

  async function clickSync(keys) {
    const sync = findButton("同步结果");
    if (!sync) throw new Error("找不到“同步结果”按钮，已停止。");

    const cleared = await waitFor(() => feedbackNodes().every((element) =>
      !feedbackOutcome(element.innerText || element.textContent)
    ), 5000);
    if (!cleared) throw new Error("页面仍显示上一次同步结果，已暂停以免误判新结果。");
    const beforeMessages = new Map(feedbackNodes().map((element) => [element,
      normalize(element.innerText || element.textContent)]));
    sync.click();
    await new Promise((resolve) => window.setTimeout(resolve, 250));
    const confirmation = syncConfirmationDialog();
    if (confirmation) confirmation.click();
    const result = await waitSyncResult(keys, beforeMessages);
    return result || { outcome: "unknown", text: "" };
  }

  function setStatus(message, kind = "info") {
    if (!statusLine) return;
    statusLine.textContent = message;
    statusLine.dataset.kind = kind;
  }

  function setSummary(successful, skipped) {
    const skippedText = skipped.length
      ? "；跳过 " + skipped.length + " 条：" + skipped.slice(0, 8).map((item) => item.qc + "（" + item.reason + "）").join("；") +
        (skipped.length > 8 ? "；其余请查看列表" : "")
      : "";
    setStatus("T100分批同步完成：已同步 " + successful + " 条" + skippedText + "。", skipped.length ? "error" : "success");
  }

  async function runBatch() {
    if (busy) return;
    busy = true;
    actionButton.disabled = true;
    actionButton.textContent = "正在逐批同步…";

    const processed = new Set();
    const skipped = [];
    let successful = 0;
    let resolved = 0;
    const maxSteps = MAX_ITEMS * 8;

    try {
      await ensureFilter("请选择收料工厂", FACTORY_VALUE);
      await ensureFilter("请选择流程节点", NODE_VALUE);
      setStatus("已筛选泰国协创 / 同步T100，正在读取列表…", "pending");
      await refreshList();
      await clearVisibleSelection();

      const firstPage = readRows();
      if (firstPage.length === 0) throw new Error("当前筛选下没有可识别的单据。");

      let finished = false;
      for (let step = 0; step < maxSteps; step += 1) {
        const rows = readRows();
        const candidates = rows.filter((item) => isEligible(item) && !processed.has(item.qc));
        if (candidates.length > 0) {
          if (resolved >= MAX_ITEMS) throw new Error("已达到单次同步上限 " + MAX_ITEMS + " 条。");
          const batch = candidates.slice(0, Math.min(5, MAX_ITEMS - resolved));
          const keys = batch.map((item) => item.qc);
          setStatus("正在同步第 " + (resolved + 1) + " 至 " + (resolved + batch.length) + " 条，共 " + batch.length + " 条…", "pending");
          await selectKeys(keys);

          const batchResult = await clickSync(keys);
          if (batchResult.outcome === "unknown") {
            throw new Error("未收到同步成功或失败结果，已暂停，避免重复同步。");
          }

          if (batchResult.outcome === "success") {
            keys.forEach((key) => processed.add(key));
            successful += keys.length;
            resolved += keys.length;
            setStatus("本批 " + keys.length + " 条同步成功，继续下一批…", "success");
            continue;
          }

          await clearVisibleSelection();
          await refreshList();
          setStatus("本批未全部成功，正在逐条重试并跳过失败单据…", "pending");
          for (const key of keys) {
            const item = readRows().find((candidate) => candidate.qc === key && isEligible(candidate));
            if (!item) {
              processed.add(key);
              successful += 1;
              resolved += 1;
              continue;
            }
            await selectKeys([key]);
            const singleResult = await clickSync([key]);
            if (singleResult.outcome === "unknown") {
              throw new Error("单条 " + key + " 未收到明确同步结果，已暂停，避免重复同步。");
            }
            processed.add(key);
            resolved += 1;
            if (singleResult.outcome === "success" || singleResult.outcome === "partial" && !rowStillAtSyncNode(key)) {
              successful += 1;
              setStatus("单条 " + key + " 同步成功，继续…", "pending");
            } else {
              skipped.push({ qc: key, reason: singleResult.text || "单条同步失败" });
              setStatus("单条 " + key + " 同步失败，已记下并继续…", "pending");
            }
            await clearVisibleSelection();
          }
          continue;
        }

        const nextPage = findNextPageButton();
        if (!nextPage) {
          finished = true;
          break;
        }
        const oldSignature = pageSignature();
        setStatus("当前页已处理，正在打开下一页…", "pending");
        nextPage.click();
        const changed = await waitFor(() => {
          const signature = pageSignature();
          return signature && signature !== oldSignature ? signature : null;
        }, 8000);
        if (!changed) throw new Error("未能确认列表翻页，已暂停。");
      }

      if (!finished) throw new Error("列表变化过多，已暂停。");
      setSummary(successful, skipped);
    } catch (error) {
      setStatus((error instanceof Error ? error.message : "同步失败。") +
        " 已同步 " + successful + " 条，跳过 " + skipped.length + " 条。", "error");
    } finally {
      busy = false;
      actionButton.disabled = false;
      actionButton.textContent = "一键同步T100";
      scheduleUpdate();
    }
  }

  function createWidget() {
    widget = document.createElement("div");
    widget.id = WIDGET_ID;
    widget.style.cssText = "position:fixed;top:96px;right:20px;z-index:2147483647;display:none";
    const shadow = widget.attachShadow({ mode: "open" });
    shadow.innerHTML = '<style>' +
      ':host{all:initial;font-family:"Microsoft YaHei","Noto Sans SC",sans-serif}' +
      '.card{width:238px;box-sizing:border-box;padding:12px;border:1px solid #d8e1f0;border-radius:10px;background:#fff;box-shadow:0 8px 24px rgba(24,55,110,.18);color:#22324a}' +
      'button{width:100%;min-height:40px;border:0;border-radius:7px;background:#3d63f5;color:#fff;font-size:15px;font-weight:700;cursor:pointer}' +
      'button:hover:not(:disabled){background:#2f52dd}button:disabled{background:#9aa8c7;cursor:wait}' +
      'small{display:block;margin:8px 2px 0;color:#5f6e82;font-size:12px;line-height:1.5}' +
      '.status{display:none;padding:8px 2px 0;font-size:12px;line-height:1.5;overflow-wrap:anywhere}' +
      '.status[data-kind="pending"]{display:block;color:#795700}.status[data-kind="success"]{display:block;color:#137547}.status[data-kind="error"]{display:block;color:#a42828}' +
      '</style><div class="card"><button type="button" title="按泰国协创和同步T100筛选，每批最多5条；失败批次逐条重试">一键同步T100</button>' +
      '<small>每批最多5条；失败记录逐条重试并汇总</small><div class="status" aria-live="polite"></div></div>';
    document.documentElement.appendChild(widget);
    actionButton = shadow.querySelector("button");
    statusLine = shadow.querySelector(".status");
    actionButton.addEventListener("click", runBatch);
  }

  function scheduleUpdate() {
    if (updateQueued) return;
    updateQueued = true;
    window.setTimeout(() => {
      updateQueued = false;
      updateWidget();
    }, 200);
  }

  function updateWidget() {
    if (!widget) createWidget();
    const context = tableContext();
    const onTargetPage = location.pathname.startsWith("/qms-front/iqc/iqcDocuments");
    if (!onTargetPage || !context || !findButton("同步结果")) {
      if (widget.style.display !== "none") widget.style.display = "none";
      return;
    }
    const count = readRows(context).filter(isEligible).length;
    if (!busy) actionButton.textContent = "一键同步T100（" + count + "）";
    if (widget.style.display !== "block") widget.style.display = "block";
  }

  async function startWorkbenchAutostart() {
    const params = new URLSearchParams(location.search);
    const storageKey = "qms-workbench-auto-sync";
    try {
      if (params.get("qmsWorkbenchAuto") === "sync") sessionStorage.setItem(storageKey, "1");
      if (sessionStorage.getItem(storageKey) !== "1") return;
    } catch {
      if (params.get("qmsWorkbenchAuto") !== "sync") return;
    }

    if (!widget) createWidget();
    setStatus("工作台已启动，正在等待 QMS 登录和同步T100列表…", "pending");
    const ready = await waitFor(() => {
      if (!location.pathname.startsWith("/qms-front/iqc/iqcDocuments")) return null;
      const context = tableContext();
      return context && findButton("查询") && findButton("同步结果") ? context : null;
    }, 600000);

    if (!ready) {
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be unavailable in restricted contexts. */ }
      setStatus("等待同步T100列表超时。请登录后回到工作台重新启动。", "error");
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be unavailable in restricted contexts. */ }
    if (!busy) await runBatch();
  }

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "aria-checked", "aria-disabled", "disabled"]
  });
  window.addEventListener("popstate", scheduleUpdate);
  window.addEventListener("hashchange", scheduleUpdate);
  window.setInterval(scheduleUpdate, 1200);
  scheduleUpdate();
  window.setTimeout(startWorkbenchAutostart, 650);
})();
