(() => {
  "use strict";

  const WIDGET_ID = "qms-iqc-one-click-post";
  const ROW_SELECTOR = "tr, [role='row'], .el-table__row, .ant-table-row, .ivu-table-row";
  const GRID_SELECTOR = "table, [role='table'], .el-table, .ant-table, .ivu-table";
  const OUTCOME_SELECTOR = "label, button, [role='radio'], .el-radio, .ant-radio-wrapper, [aria-label]";
  const NORMALIZE = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const NORMALIZE_COMPACT = (value) => NORMALIZE(value).replace(/[：:]/g, "").replace(/\s/g, "");

  let widget;
  let actionButton;
  let statusLine;
  let busy = false;
  let batchRunning = false;
  let attemptLocked = false;
  let activeFormKey = "";
  let updateQueued = false;

  function visible(element) {
    if (!(element instanceof HTMLElement) || !element.isConnected) return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity || "1") > 0 && element.getClientRects().length > 0;
  }

  function exactOutcomeControls(row, outcome) {
    return [...row.querySelectorAll(OUTCOME_SELECTOR)].filter((element) => {
      const accessibleName = element.getAttribute("aria-label");
      return NORMALIZE(accessibleName || element.innerText || element.textContent).toUpperCase() === outcome;
    });
  }

  function inspectionRows() {
    const rows = [...document.querySelectorAll(ROW_SELECTOR)].filter((row) => {
      if (!visible(row)) return false;
      return exactOutcomeControls(row, "PASS").length > 0 && exactOutcomeControls(row, "FAIL").length > 0;
    });

    // Prefer the smallest table row when a library exposes nested row containers.
    return rows.filter((row) => !rows.some((other) => other !== row && row.contains(other)));
  }

  function findNextStepControl() {
    const labels = [...document.querySelectorAll("label, span, div, p, strong, b")]
      .filter(visible)
      .filter((element) => ["下一步处理", "*下一步处理", "下一步处理:", "*下一步处理:"].includes(NORMALIZE_COMPACT(element.innerText || element.textContent)));

    for (const label of labels) {
      let scope = label;
      for (let depth = 0; scope && scope !== document.body && depth < 7; depth += 1, scope = scope.parentElement) {
        const wrappers = [...scope.querySelectorAll("select, .el-select, .ant-select, .ivu-select")].filter(visible);
        const controls = wrappers.length > 0
          ? wrappers.filter((control) => !wrappers.some((other) => other !== control && other.contains(control)))
          : [...scope.querySelectorAll("[role='combobox'], [aria-haspopup='listbox']")].filter(visible);
        if (controls.length === 1) return { label, scope, control: controls[0] };
      }
    }
    return null;
  }

  function findSubmitButton() {
    const candidates = [...document.querySelectorAll("button, [role='button'], .el-button, .ant-btn")]
      .filter(visible)
      .filter((element) => ["提交", "提交任务", "提交检验"].includes(NORMALIZE_COMPACT(element.innerText || element.textContent)));
    return candidates.length === 1 ? candidates[0] : null;
  }

  function formKey(rows = inspectionRows()) {
    if (rows.length === 0) return "";
    const rowSignature = rows.map((row) => NORMALIZE(row.innerText || row.textContent)).join("|").slice(0, 1200);
    return `${location.pathname}${location.search}|${rows.length}|${rowSignature}`;
  }

  function currentForm() {
    const rows = inspectionRows();
    const nextStep = findNextStepControl();
    const submit = findSubmitButton();
    if (rows.length === 0 || !nextStep || !submit) return null;
    return { kind: "iqc", rows, nextStep, submit, key: formKey(rows) };
  }

  function environmentGrid() {
    const candidates = [...document.querySelectorAll(GRID_SELECTOR)].filter((element) => {
      if (!visible(element)) return false;
      const text = NORMALIZE_COMPACT(element.innerText || element.textContent);
      return text.includes("项目名称") && text.includes("检测值") && text.includes("检测结果");
    });
    const withData = candidates.filter((element) => [...element.querySelectorAll(ROW_SELECTOR)].some((row) => environmentMeasurementControl(row)));
    return withData.sort((a, b) => (a.querySelectorAll(ROW_SELECTOR).length - b.querySelectorAll(ROW_SELECTOR).length))[0] || null;
  }

  function environmentMeasurementControl(row) {
    const wrappers = [...row.querySelectorAll("select, .el-select, .ant-select, .ivu-select")].filter(visible);
    const candidates = wrappers.length > 0
      ? wrappers
      : [...row.querySelectorAll("[role='combobox'], [aria-haspopup='listbox']")].filter(visible);
    return candidates.find((candidate) => !candidates.some((other) => other !== candidate && other.contains(candidate))) || null;
  }

  function environmentRows(grid) {
    if (!grid) return [];
    const candidates = [...grid.querySelectorAll(ROW_SELECTOR)].filter((row) => {
      if (!visible(row) || !environmentMeasurementControl(row)) return false;
      return NORMALIZE(row.innerText || row.textContent).length > 0;
    });
    return candidates.filter((row) => !candidates.some((other) => other !== row && row.contains(other)));
  }

  function requiredEnvironmentDate() {
    const matchesDateLabel = (element) =>
      visible(element) && NORMALIZE_COMPACT(element.innerText || element.textContent).replace(/^\*/, "") === "环保检测日期";
    const formLabels = [...document.querySelectorAll("label")].filter(matchesDateLabel);
    const labels = formLabels.length > 0
      ? formLabels
      : [...document.querySelectorAll("span, div, p, strong, b")].filter(matchesDateLabel);
    for (const label of labels) {
      const linkedId = label.getAttribute("for");
      if (linkedId) {
        const linked = document.getElementById(linkedId);
        if (linked instanceof HTMLInputElement) return linked;
      }
      const formItem = label.closest(".el-form-item, .ant-form-item, .ivu-form-item");
      const formInput = [...(formItem?.querySelectorAll("input:not([type='hidden'])") || [])].find(visible);
      if (formInput) return formInput;
      let scope = label;
      for (let depth = 0; scope && scope !== document.body && depth < 6; depth += 1, scope = scope.parentElement) {
        const inputs = [...scope.querySelectorAll("input:not([type='hidden'])")].filter(visible);
        if (inputs.length === 1) return inputs[0];
      }
    }
    return null;
  }

  function environmentForm() {
    const grid = environmentGrid();
    const nextStep = findNextStepControl();
    const submit = findSubmitButton();
    if (!grid || !nextStep || !submit || !NORMALIZE_COMPACT(document.body?.innerText).includes("环保检测")) return null;
    const rows = environmentRows(grid);
    const qc = NORMALIZE(document.body?.innerText).match(/[A-Z0-9]{2,}-\d{6,}/i)?.[0]?.toUpperCase() || "";
    const rowSignature = rows.map((row) => NORMALIZE(row.innerText || row.textContent)).join("|").slice(0, 1200);
    return { kind: "environment", grid, rows, date: requiredEnvironmentDate(), nextStep, submit, key: `${location.pathname}${location.search}|${qc}|${rows.length}|${rowSignature}` };
  }

  function currentTaskForm() {
    return currentForm() || environmentForm();
  }

  function taskListSnapshot() {
    if (currentTaskForm()) return null;
    const hasQcHeader = [...document.querySelectorAll("th, [role='columnheader'], td, div, span")]
      .some((element) => visible(element) && NORMALIZE_COMPACT(element.innerText || element.textContent) === "QC单号");
    if (!hasQcHeader || !NORMALIZE(document.body?.innerText).includes("我的任务")) return null;

    const candidates = [...document.querySelectorAll(ROW_SELECTOR)].filter((row) => {
      if (!visible(row)) return false;
      const text = NORMALIZE(row.innerText || row.textContent);
      return text.includes("IQC检验") || text.includes("环保检测");
    });
    const leafRows = candidates.filter((row) => !candidates.some((other) => other !== row && row.contains(other)));
    const mappedRows = leafRows.map((row) => {
      const text = NORMALIZE(row.innerText || row.textContent);
      const key = text.match(/[A-Z0-9]{2,}-\d{6,}/i)?.[0]?.toUpperCase();
      const hasIqc = text.includes("IQC检验");
      const hasEnvironment = text.includes("环保检测");
      const activity = hasIqc === hasEnvironment ? "" : hasIqc ? "IQC检验" : "环保检测";
      return key && activity ? { key, row, activity } : null;
    });
    const invalidCount = mappedRows.filter((task) => !task).length;
    const rows = mappedRows.filter(Boolean);

    const activePage = [...document.querySelectorAll(
      ".el-pagination .number.active, [aria-current='page'], .ant-pagination-item-active, .ivu-page-item-active"
    )].filter(visible).map((element) => NORMALIZE(element.innerText || element.textContent)).join(",");
    return { rows, invalidCount, signature: `${activePage}|${rows.map((task) => `${task.activity}:${task.key}`).join(",")}|${invalidCount}` };
  }

  function findNextQueuePageButton() {
    const candidates = [...document.querySelectorAll(
      ".el-pagination .btn-next, .ant-pagination-next, .ivu-page-next, [aria-label='Next Page'], [aria-label='下一页'], button[title='下一页']"
    )].filter(visible);

    for (const candidate of candidates) {
      const button = candidate.matches("button") ? candidate : candidate.querySelector("button") || candidate;
      const disabled = button.disabled ||
        button.getAttribute("aria-disabled") === "true" ||
        candidate.getAttribute("aria-disabled") === "true" ||
        candidate.classList.contains("is-disabled") ||
        candidate.classList.contains("ant-pagination-disabled") ||
        candidate.classList.contains("ivu-page-disabled");
      if (!disabled) return button;
    }
    return null;
  }

  function findInPageReturnTarget() {
    const candidates = [...document.querySelectorAll("button, [role='button'], a, span, div")]
      .filter((element) => visible(element) && NORMALIZE(element.innerText || element.textContent) === "返回")
      .filter((element) => element.getBoundingClientRect().top < 240)
      .sort((a, b) => {
        const rectA = a.getBoundingClientRect();
        const rectB = b.getBoundingClientRect();
        return (rectA.width * rectA.height) - (rectB.width * rectB.height);
      });
    const target = candidates[0];
    return target?.closest("button, [role='button'], a") || target || null;
  }

  async function returnToTaskList() {
    const current = taskListSnapshot();
    if (current && !currentTaskForm()) return current;

    const back = findInPageReturnTarget();
    if (!back) return null;
    back.click();
    return await waitFor(() => {
      const snapshot = taskListSnapshot();
      return snapshot && !currentTaskForm() ? snapshot : null;
    }, 8000);
  }

  function setStatus(message, kind = "info") {
    if (!statusLine) return;
    statusLine.textContent = message;
    statusLine.dataset.kind = kind;
  }

  function selected(control) {
    const input = control.matches("input[type='radio']") ? control : control.querySelector("input[type='radio']");
    if (input?.checked) return true;
    if (control.getAttribute("aria-checked") === "true") return true;
    if (control.classList.contains("is-checked") || control.classList.contains("ant-radio-wrapper-checked")) return true;
    if (control.querySelector(".is-checked, .ant-radio-checked, input[type='radio']:checked")) return true;
    return false;
  }

  async function waitFor(predicate, timeoutMs = 1800) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const result = predicate();
      if (result) return result;
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    return null;
  }

  function optionText(option) {
    return NORMALIZE(option.innerText || option.textContent);
  }

  function visibleOptions() {
    return [...document.querySelectorAll(
      "option, [role='option'], .el-select-dropdown__item, .ant-select-item-option, .ivu-select-item"
    )].filter(visible);
  }

  function dispatchSelectChange(select) {
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function disabledOption(option) {
    return option.hasAttribute("disabled") ||
      option.getAttribute("aria-disabled") === "true" ||
      option.classList.contains("is-disabled") ||
      option.classList.contains("ant-select-item-option-disabled");
  }

  async function chooseNextStep(nextStep, kind = "iqc") {
    const allowed = kind === "environment" ? ["组长确认"] : ["组长确认", "环保检测"];
    const control = nextStep.control;
    if (control instanceof HTMLSelectElement) {
      const enabledOptions = [...control.options].filter((option) => !disabledOption(option));
      const available = enabledOptions.map((option) => NORMALIZE(option.textContent));
      const choice = allowed.find((candidate) => available.includes(candidate)) || "";
      if (!choice) throw new Error(kind === "environment"
        ? "环保检测单没有“组长确认”选项，已暂停，未提交。"
        : "下一步处理选项中没有“组长确认”或“环保检测”，已停止。");
      const target = enabledOptions.find((option) => NORMALIZE(option.textContent) === choice);
      control.value = target.value;
      dispatchSelectChange(control);
      const confirmed = await waitFor(() => [...control.options].some((option) => option.selected && NORMALIZE(option.textContent) === choice));
      if (!confirmed) throw new Error(`未能确认下一步处理已选择“${choice}”。`);
      return choice;
    }

    const trigger = control.matches("input, button, [role='combobox']")
      ? control
      : control.querySelector("input, button, [role='combobox'], .el-input__inner") || control;
    trigger.click();

    const options = await waitFor(() => {
      const found = visibleOptions();
      return found.length > 0 ? found : null;
    });
    if (!options || options.length === 0) throw new Error("未能读取下一步处理选项，已停止。");

    const enabledOptions = options.filter((option) => !disabledOption(option));
    const available = enabledOptions.map(optionText);
    const choice = allowed.find((candidate) => available.includes(candidate)) || "";
    if (!choice) throw new Error(kind === "environment"
      ? "环保检测单没有“组长确认”选项，已暂停，未提交。"
      : "下一步处理选项中没有“组长确认”或“环保检测”，已停止。");

    const option = enabledOptions.find((candidate) => optionText(candidate) === choice);
    option.click();
    const valueUpdated = await waitFor(() => {
      const value = control.matches("input") ? control.value : control.querySelector("input")?.value;
      const text = NORMALIZE(control.innerText || control.textContent);
      return value === choice || text.includes(choice);
    });
    if (!valueUpdated) throw new Error(`未能确认下一步处理已选择“${choice}”。`);
    return choice;
  }

  async function setAllPass(rows) {
    let changed = 0;
    for (const row of rows) {
      const controls = exactOutcomeControls(row, "PASS");
      const passControl = controls[0];
      if (!passControl) throw new Error("有检验项目缺少 PASS 选项，已停止。");
      if (!selected(passControl)) {
        passControl.click();
        changed += 1;
        const checked = await waitFor(() => selected(passControl));
        if (!checked) throw new Error("有检验项目无法切换为 PASS，已停止提交。");
      }
    }
    return { total: rows.length, changed };
  }

  function environmentHeaderIndex(grid, title) {
    const headers = [...grid.querySelectorAll("th, [role='columnheader']")]
      .filter((element) => !element.querySelector("th, [role='columnheader']"));
    const index = headers.findIndex((header) => NORMALIZE_COMPACT(header.innerText || header.textContent) === title);
    return index >= 0 ? index : -1;
  }

  function directCellTexts(row) {
    const cells = [...row.children].filter((child) => child.matches(
      "td, [role='cell'], .el-table__cell, .ant-table-cell, .ivu-table-cell"
    ));
    return cells.map((cell) => NORMALIZE(cell.innerText || cell.textContent));
  }

  function selectedEnvironmentValue(control) {
    if (control instanceof HTMLSelectElement) {
      const option = control.selectedOptions[0];
      return NORMALIZE(option?.textContent || control.value);
    }
    const valueElement = control.matches("input")
      ? control
      : control.querySelector("input:not([type='hidden']), .el-select__selected-item, .ant-select-selection-item, .ivu-select-selected-value, [role='combobox']");
    const value = valueElement instanceof HTMLInputElement ? valueElement.value : valueElement?.getAttribute("aria-valuetext") || valueElement?.innerText || valueElement?.textContent;
    const rendered = NORMALIZE(value || control.innerText || control.textContent);
    return /^(请选择|select|--|)$/.test(rendered) ? "" : rendered;
  }

  function environmentDataError(message) {
    const error = new Error(message);
    error.name = "EnvironmentDataError";
    return error;
  }

  async function validateEnvironmentForm(form) {
    const readState = () => {
      const grid = environmentGrid() || form.grid;
      const date = requiredEnvironmentDate();
      const rows = environmentRows(grid);
      const resultIndex = environmentHeaderIndex(grid, "检测结果");
      const items = rows.map((row) => {
        const control = environmentMeasurementControl(row);
        const value = selectedEnvironmentValue(control);
        const cells = directCellTexts(row);
        const result = NORMALIZE_COMPACT(resultIndex >= 0 ? cells[resultIndex] : cells.at(-1) || "");
        return { value, result };
      });
      return { grid, date, rows, items };
    };

    // QMS can render the detail shell before its date and dropdown values finish loading.
    const ready = await waitFor(() => {
      const state = readState();
      return state.date && NORMALIZE(state.date.value) && state.rows.length > 0 &&
        state.items.every((item) => item.value && item.result === "PASS") ? state : null;
    }, 10000);
    const state = ready || readState();
    if (!state.date || !NORMALIZE(state.date.value)) throw environmentDataError("环保检测日期为空，未提交该单。");
    if (state.rows.length === 0) throw environmentDataError("未识别到环保检测项目，未提交该单。");
    for (const [index, item] of state.items.entries()) {
      if (!item.value) {
        const name = directCellTexts(state.rows[index])[0] || `第 ${index + 1} 项`;
        throw environmentDataError(`环保检测项目 ${name} 没有已有检测值，未提交该单。`);
      }
      if (item.result !== "PASS") {
        const name = directCellTexts(state.rows[index])[0] || `第 ${index + 1} 项`;
        throw environmentDataError(`环保检测项目 ${name} 结果不是 PASS（检测值：${item.value}），未提交该单。`);
      }
    }
    return { total: state.rows.length };
  }

  function submissionDialog() {
    const dialogs = [...document.querySelectorAll("[role='dialog'], .el-message-box, .ant-modal, .ivu-modal")].filter(visible);
    for (const dialog of dialogs) {
      const text = NORMALIZE_COMPACT(dialog.innerText || dialog.textContent);
      if (!/提交|过账/.test(text) || !/确认|是否/.test(text)) continue;
      const confirm = [...dialog.querySelectorAll("button, [role='button'], .el-button, .ant-btn")]
        .filter(visible)
        .find((button) => ["确定", "确认", "是"].includes(NORMALIZE_COMPACT(button.innerText || button.textContent)));
      if (confirm) return confirm;
    }
    return null;
  }

  function successFeedback() {
    return [...document.querySelectorAll(".el-message--success, .ant-message-success, .ivu-message-success, [role='alert']")]
      .filter(visible)
      .some((element) => /提交成功|处理成功|操作成功/.test(NORMALIZE_COMPACT(element.innerText || element.textContent)));
  }

  async function submitCurrentForm(taskKey = "", expectedActivity = "") {
    const form = currentTaskForm();
    if (!form) throw new Error("当前页面不是可识别的 IQC 或环保检测单，或缺少必需控件。");
    const activity = form.kind === "environment" ? "环保检测" : "IQC检验";
    if (expectedActivity && expectedActivity !== activity) {
      throw new Error(`待办类型为“${expectedActivity}”，打开的页面却是“${activity}”，已暂停。`);
    }

    const passResult = form.kind === "environment" ? await validateEnvironmentForm(form) : await setAllPass(form.rows);
    const selectedStep = await chooseNextStep(form.nextStep, form.kind);

    const submit = findSubmitButton();
    if (!submit) throw new Error("未找到唯一的“提交”按钮，已停止。");

    attemptLocked = true;
    submit.click();

    const qmsConfirm = await waitFor(() => submissionDialog(), 900);
    if (qmsConfirm) {
      qmsConfirm.click();
    }

    setStatus(`已提交 ${taskKey || "当前单据"}：等待 QMS 结果…`, "pending");
    const outcome = await waitFor(() => {
      if (successFeedback()) return "success-message";
      const list = taskListSnapshot();
      if (taskKey && list && !currentTaskForm() && !list.rows.some((task) => task.key === taskKey && task.activity === activity)) {
        const emptyState = /暂无数据|没有待办|无待办/.test(NORMALIZE(document.body?.innerText));
        if (list.rows.length > 0 || emptyState) return "task-left-list";
      }
      return null;
    }, 12000);

    if (!outcome) {
      attemptLocked = true;
      throw new Error(`没有收到 ${taskKey || "当前单据"} 的明确成功反馈；已暂停，避免重复提交。`);
    }

    setStatus(`QMS 已确认 ${taskKey || "当前单据"} 提交成功（${passResult.total} 项 PASS · ${selectedStep}）`, "success");
    return { taskKey, selectedStep, passCount: passResult.total, activity, outcome };
  }

  async function runBatch() {
    if (busy) return;
    busy = true;
    batchRunning = true;
    actionButton.disabled = true;
    actionButton.textContent = "正在逐单过账…";

    let completed = 0;
    let handled = 0;
    const processed = new Set();
    const skipped = [];
    const counts = { "IQC检验": 0, "环保检测": 0 };
    const maxTasks = 300;
    let activityOrder = [];

    try {
      let list = taskListSnapshot();
      if (!list) {
        const openForm = currentTaskForm();
        if (!openForm) throw new Error("请在 QMS 待办列表、IQC 检验单或环保检测单页面启动自动过账。");
        activityOrder = openForm.kind === "environment" ? ["环保检测", "IQC检验"] : ["IQC检验", "环保检测"];
        if (openForm.kind === "environment") {
          const currentKey = NORMALIZE(document.body?.innerText).match(/[A-Z0-9]{2,}-\d{6,}/i)?.[0]?.toUpperCase() || "";
          let currentSubmitted = false;
          setStatus(`正在校验并提交当前环保检测单${currentKey ? `：${currentKey}` : ""}…`, "pending");
          try {
            await submitCurrentForm(currentKey, "环保检测");
            currentSubmitted = true;
            completed += 1;
            handled += 1;
            counts["环保检测"] += 1;
          } catch (error) {
            if (!(error instanceof Error) || error.name !== "EnvironmentDataError") throw error;
            skipped.push({ key: currentKey || "当前环保检测单", reason: error.message });
            handled += 1;
            setStatus(`跳过 ${currentKey || "当前环保检测单"}：${error.message} 正在继续后续待办…`, "pending");
          }
          if (currentKey) processed.add(`环保检测:${currentKey}`);
          const returned = currentSubmitted ? await waitFor(() => {
            const snapshot = taskListSnapshot();
            return snapshot && !currentTaskForm() ? snapshot : null;
          }, 5000) : null;
          list = returned || await returnToTaskList();
          if (!list) throw new Error("当前环保检测单已提交，但无法返回待办列表继续处理。");
          attemptLocked = false;
        } else {
          setStatus("正在返回待办列表…", "pending");
          list = await returnToTaskList();
          if (!list) throw new Error("未能返回 QMS 待办列表，尚未开始处理。");
        }
      }

      if (activityOrder.length === 0) activityOrder = list.rows.some((task) => task.activity === "IQC检验")
        ? ["IQC检验", "环保检测"]
        : ["环保检测", "IQC检验"];
      if (list.invalidCount > 0) throw new Error("有 IQC 或环保检测待办无法识别 QC 单号，已停止以免漏单。");
      if (handled === 0 && list.rows.length === 0 && !findNextQueuePageButton()) {
        throw new Error("当前列表没有可识别的 IQC 或环保检测待办。");
      }

      let finished = false;
      for (let step = 0; step < maxTasks * 2 + 20; step += 1) {
        list = taskListSnapshot();
        if (!list) throw new Error("处理过程中无法读取待办列表，已暂停。");
        if (list.invalidCount > 0) throw new Error("有 IQC 或环保检测待办无法识别 QC 单号，已停止以免漏单。");

        let task = null;
        for (const activity of activityOrder) {
          task = list.rows.find((candidate) => candidate.activity === activity && !processed.has(`${candidate.activity}:${candidate.key}`));
          if (task) break;
        }
        if (task) {
          if (handled >= maxTasks) throw new Error(`已达到单次 ${maxTasks} 张的安全上限。`);
          setStatus(`正在打开第 ${handled + 1} 张：${task.key}（${task.activity}）`, "pending");
          task.row.click();

          const openedForm = await waitFor(() => {
            const form = currentTaskForm();
            return form && (form.kind === "environment" ? "环保检测" : "IQC检验") === task.activity ? form : null;
          }, 10000);
          if (!openedForm) throw new Error(`未能打开 ${task.key} 的“${task.activity}”单据，已暂停。`);

          setStatus(task.activity === "IQC检验"
            ? `正在处理 ${task.key}：填写 PASS 并选择下一步…`
            : `正在处理 ${task.key}：校验已有检测值和 PASS 并选择组长确认…`, "pending");
          let result;
          try {
            result = await submitCurrentForm(task.key, task.activity);
            completed += 1;
            handled += 1;
            counts[task.activity] += 1;
          } catch (error) {
            if (task.activity !== "环保检测" || !(error instanceof Error) || error.name !== "EnvironmentDataError") throw error;
            skipped.push({ key: task.key, reason: error.message });
            handled += 1;
            processed.add(`${task.activity}:${task.key}`);
            const recoveredList = await returnToTaskList();
            if (!recoveredList) throw new Error(`${task.key} 缺少环保检测数据，已跳过；但无法返回待办列表继续处理。`);
            attemptLocked = false;
            setStatus(`已跳过 ${task.key}：${error.message} 正在继续后续待办…`, "pending");
            continue;
          }
          processed.add(`${task.activity}:${task.key}`);

          const returnedList = await waitFor(() => {
            const snapshot = taskListSnapshot();
            return snapshot && !currentTaskForm() ? snapshot : null;
          }, 5000);
          if (!returnedList) {
            const recoveredList = await returnToTaskList();
            if (!recoveredList) throw new Error(`${task.key} 已提交成功，但无法返回待办列表继续处理。`);
          }

          attemptLocked = false;
          setStatus(`已完成 ${completed} 张 ${task.activity}：${task.key}（PASS · ${result.selectedStep}）`, "success");
          continue;
        }

        const nextPage = findNextQueuePageButton();
        if (!nextPage) {
          finished = true;
          break;
        }
        if (handled >= maxTasks) throw new Error(`已达到单次 ${maxTasks} 张的安全上限。`);

        const oldSignature = list.signature;
        setStatus(`当前页已处理，正在读取下一页…`, "pending");
        nextPage.click();
        const changedPage = await waitFor(() => {
          const snapshot = taskListSnapshot();
          return snapshot && snapshot.signature !== oldSignature ? snapshot : null;
        }, 6000);
        if (!changedPage) throw new Error("QMS 下一页切换未确认，已暂停。");
      }

      if (!finished) throw new Error("待办列表变化过多，批量处理已暂停。");
      if (handled >= maxTasks && (taskListSnapshot()?.rows.some((task) => !processed.has(`${task.activity}:${task.key}`)) || findNextQueuePageButton())) {
        throw new Error(`已达到单次 ${maxTasks} 张的安全上限。`);
      }
      attemptLocked = false;
      const skippedSummary = skipped.length > 0
        ? `；跳过 ${skipped.length} 张待补数据：${skipped.slice(0, 4).map((item) => `${item.key}（${item.reason}）`).join("；")}${skipped.length > 4 ? "；其余见对应单据" : ""}`
        : "";
      setStatus(`自动过账完成：IQC ${counts["IQC检验"]} 张，环保检测 ${counts["环保检测"]} 张（成功提交 ${completed} 张）${skippedSummary}。`, skipped.length > 0 ? "error" : "success");
    } catch (error) {
      setStatus(`${error instanceof Error ? error.message : "自动过账失败。"} 已提交 ${completed} 张，跳过 ${skipped.length} 张；请核对当前单据后再继续。`, "error");
    } finally {
      batchRunning = false;
      busy = false;
      actionButton.disabled = attemptLocked;
      scheduleUpdate();
    }
  }

  function createWidget() {
    widget = document.createElement("div");
    widget.id = WIDGET_ID;
    widget.style.cssText = "position:fixed;top:96px;right:20px;z-index:2147483647;display:none";
    const shadow = widget.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; font-family: "Microsoft YaHei", "Noto Sans SC", sans-serif; }
        .card { width: 218px; box-sizing: border-box; padding: 12px; border: 1px solid #d8e1f0; border-radius: 10px; background: #fff; box-shadow: 0 8px 24px rgba(24, 55, 110, .18); color: #22324a; }
        button { width: 100%; min-height: 40px; border: 0; border-radius: 7px; background: #3d63f5; color: #fff; font-size: 15px; font-weight: 700; cursor: pointer; }
        button:hover:not(:disabled) { background: #2f52dd; }
        button:disabled { background: #9aa8c7; cursor: wait; }
        small { display: block; margin: 8px 2px 0; color: #5f6e82; font-size: 12px; line-height: 1.5; }
        .status { display: none; padding: 8px 2px 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
        .status[data-kind="pending"] { display: block; color: #795700; }
        .status[data-kind="success"] { display: block; color: #137547; }
        .status[data-kind="error"] { display: block; color: #a42828; }
      </style>
      <div class="card">
        <button type="button" title="点击一次后自动打开、处理并提交下一条待办；收到成功反馈后继续">自动逐单过账</button>
        <small>环保检测沿队列逐条处理；缺值、非 PASS 或没有组长确认时暂停</small>
        <div class="status" aria-live="polite"></div>
      </div>`;
    document.documentElement.appendChild(widget);
    actionButton = shadow.querySelector("button");
    statusLine = shadow.querySelector(".status");
    actionButton.addEventListener("click", async () => {
      if (busy || attemptLocked) return;
      await runBatch();
    });
  }

  function scheduleUpdate() {
    if (updateQueued) return;
    updateQueued = true;
    window.setTimeout(() => {
      updateQueued = false;
      updateWidget();
    }, 180);
  }

  function updateWidget() {
    if (!widget) createWidget();
    const form = currentTaskForm();
    const list = taskListSnapshot();
    if (!form && !list) {
      const display = batchRunning || attemptLocked ? "block" : "none";
      if (widget.style.display !== display) widget.style.display = display;
      return;
    }

    if (form && form.key !== activeFormKey) {
      activeFormKey = form.key;
      if (!batchRunning) {
        attemptLocked = false;
        busy = false;
        actionButton.disabled = false;
        statusLine.textContent = "";
        delete statusLine.dataset.kind;
      }
    }
    const iqcCount = list?.rows.filter((task) => task.activity === "IQC检验").length || 0;
    const environmentCount = list?.rows.filter((task) => task.activity === "环保检测").length || 0;
    if (batchRunning) actionButton.textContent = "正在逐单过账…";
    else if (form?.kind === "environment") actionButton.textContent = "环保检测逐单过账";
    else if (list && iqcCount > 0 && environmentCount > 0) actionButton.textContent = `自动过账全部（IQC ${iqcCount} · 环保 ${environmentCount}）`;
    else if (list && environmentCount > 0) actionButton.textContent = `环保检测逐单过账（${environmentCount}）`;
    else if (list) actionButton.textContent = `自动过账 IQC（${iqcCount}）`;
    else actionButton.textContent = "自动过账全部待办";
    if (widget.style.display !== "block") widget.style.display = "block";
  }

  async function startWorkbenchAutostart() {
    const params = new URLSearchParams(location.search);
    const storageKey = "qms-workbench-auto-post";
    try {
      if (params.get("qmsWorkbenchAuto") === "post") sessionStorage.setItem(storageKey, "1");
      if (sessionStorage.getItem(storageKey) !== "1") return;
    } catch {
      if (params.get("qmsWorkbenchAuto") !== "post") return;
    }

    if (!widget) createWidget();
    setStatus("工作台已启动，正在等待 QMS 登录和待办加载…", "pending");
    const ready = await waitFor(() => {
      const form = currentTaskForm();
      if (form) return form;
      const list = taskListSnapshot();
      const hasEmptyState = /暂无数据|没有待办|无待办/.test(NORMALIZE(document.body?.innerText));
      return list && (list.rows.length > 0 || list.invalidCount > 0 || hasEmptyState) ? list : null;
    }, 600000);

    if (!ready) {
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be unavailable in restricted contexts. */ }
      setStatus("等待 QMS 待办超时。请登录后回到工作台重新启动。", "error");
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be unavailable in restricted contexts. */ }
    if (!busy && !attemptLocked) await runBatch();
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
