'use strict';

(function () {
  const el = {
    panel: document.getElementById('panel'),
    counts: document.getElementById('counts'),
    explanation: document.getElementById('explanation'),
    steps: document.getElementById('steps'),
    empty: document.getElementById('empty'),
    hiddenNote: document.getElementById('hidden-note'),
    fullPlanBtn: document.getElementById('full-plan-btn'),
    collapseBtn: document.getElementById('collapse-btn')
  };

  const POLL_INTERVAL_MS = 700;

  function buildStep(item) {
    const li = document.createElement('li');
    li.className = 'step';
    li.dataset.status = item.status;

    const marker = document.createElement('span');
    marker.className = 'marker';
    marker.setAttribute('aria-hidden', 'true');
    li.appendChild(marker);

    const text = document.createElement('span');
    text.className = 'step-text';
    text.textContent = item.step;
    li.appendChild(text);

    if (item.status === 'completed') li.setAttribute('aria-label', `${item.step}（已完成）`);
    else if (item.status === 'inProgress') li.setAttribute('aria-label', `${item.step}（进行中）`);
    return li;
  }

  function render(data) {
    const hasPlan = Boolean(data && data.plan && data.plan.length);
    el.panel.classList.toggle('has-content', hasPlan);

    if (!hasPlan) {
      el.steps.innerHTML = '';
      el.counts.textContent = '0/0 已完成';
      el.empty.hidden = false;
      el.explanation.hidden = true;
      el.hiddenNote.hidden = true;
      el.fullPlanBtn.disabled = true;
      return;
    }

    const counts = data.counts || { completed: 0, total: data.plan.length };
    el.counts.textContent = `${counts.completed}/${counts.total} 已完成`;
    el.empty.hidden = true;

    if (data.explanation) {
      el.explanation.textContent = data.explanation;
      el.explanation.hidden = false;
    } else {
      el.explanation.hidden = true;
    }

    el.steps.innerHTML = '';
    for (const item of data.display || []) el.steps.appendChild(buildStep(item));

    const hiddenParts = [];
    if (data.hiddenCompleted) hiddenParts.push(`${data.hiddenCompleted} 个已完成步骤`);
    if (data.hiddenPending) hiddenParts.push(`${data.hiddenPending} 个待执行步骤`);
    if (hiddenParts.length) {
      el.hiddenNote.textContent = `另有 ${hiddenParts.join('、')}`;
      el.hiddenNote.hidden = false;
    } else {
      el.hiddenNote.hidden = true;
    }

    el.fullPlanBtn.disabled = false;
  }

  async function refresh() {
    try {
      const response = await fetch('/api/state', { cache: 'no-store' });
      if (!response.ok) return;
      render(await response.json());
    } catch {
      // The server may be restarting; the next poll will recover.
    }
  }

  async function openFullPlan() {
    el.fullPlanBtn.disabled = true;
    try {
      const response = await fetch('/api/open-full-plan', { method: 'POST' });
      const result = await response.json();

      // When the app cannot open the tab itself, fall back to a link the user
      // can click; the Codex file manager renders the Markdown as a document.
      if (!result.opened && result.documentPath) {
        showDocumentLink(result.documentPath);
      }
    } catch {
      // Ignore: the user can retry with another click.
    }
    setTimeout(() => {
      el.fullPlanBtn.disabled = false;
    }, 1200);
  }

  function showDocumentLink(documentPath) {
    let existing = document.getElementById('document-link');
    if (!existing) {
      existing = document.createElement('a');
      existing.id = 'document-link';
      existing.className = 'document-link';
      existing.textContent = '打开完整计划';
      existing.target = '_blank';
      el.fullPlanBtn.parentNode.insertBefore(existing, el.fullPlanBtn.nextSibling);
    }
    existing.href = `file:///${String(documentPath).replace(/\\/g, '/')}`;
    existing.hidden = false;
  }

  el.collapseBtn.addEventListener('click', () => {
    const collapsed = el.panel.classList.toggle('collapsed');
    el.collapseBtn.setAttribute('aria-label', collapsed ? '展开' : '折叠');
    el.collapseBtn.title = collapsed ? '展开' : '折叠';
  });

  el.fullPlanBtn.addEventListener('click', openFullPlan);

  refresh();
  setInterval(refresh, POLL_INTERVAL_MS);
})();
