'use strict';

// Renders the plan as a Markdown document.
//
// The document is what the Codex display-tab file viewer opens. Codex renders
// .md files with the markdown viewer (reading mode) rather than as raw source,
// so the plan shows as a formatted document with a title, a completion summary
// and a checklist.

const STATUS_LABEL = {
  completed: '已完成',
  inProgress: '进行中',
  pending: '待执行'
};

function escapeInline(text) {
  return String(text).replace(/([\\`*_{}[\]()#+\-!|>])/g, '\\$1');
}

function renderPlan(entry) {
  if (!entry || !entry.plan || !entry.plan.length) {
    return '# 当前任务\n\n暂无任务。\n';
  }

  const counts = entry.plan.reduce(
    (acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1;
      return acc;
    },
    { completed: 0, inProgress: 0, pending: 0 }
  );

  const lines = [];
  lines.push('# 当前任务');
  lines.push('');
  lines.push(`**进度** ${counts.completed}/${entry.plan.length} 已完成`);

  if (entry.explanation) {
    lines.push('');
    lines.push(escapeInline(entry.explanation));
  }

  lines.push('');
  lines.push('## 步骤');
  lines.push('');

  for (const item of entry.plan) {
    const checkbox = item.status === 'completed' ? '[x]' : '[ ]';
    const marker = item.status === 'inProgress' ? ' ← 进行中' : '';
    lines.push(`- ${checkbox} ${escapeInline(item.step)}${marker}`);
  }

  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(`更新于 ${entry.updatedAt || ''}`);
  lines.push('');

  return lines.join('\n');
}

module.exports = { renderPlan, STATUS_LABEL, escapeInline };
