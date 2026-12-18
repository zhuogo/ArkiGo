// Ordinary arkigo/2 notes and edges, shared with the offline viewer.
export const lessonTitle = '经验 · 验证方法';
export const reviewTitles = { pending: '时效 · 待核实', stale: '时效 · 过时' };
export const knowledgeLabels = {
  current: '有效', pending: '待核实', stale: '过时', conflict: '冲突', superseded: '被取代',
  proposed: '提议', retired: '已作废', open: '未决'
};

export function lessonOf(item) {
  return item.type === 'rule' && Array.isArray(item.notes) && item.notes.find(note => note?.title === lessonTitle);
}

export function knowledgeIndex(design, evidence = () => []) {
  const states = new Map(), questions = new Map(), conflicts = [];
  for (const item of design.objects) {
    const review = item.notes?.find(note => Object.values(reviewTitles).includes(note.title));
    const state = item.status === 'retired' ? 'retired'
      : review?.title === reviewTitles.stale ? 'stale'
      : review ? 'pending'
      : item.type === 'decision' && item.body.chosen == null ? 'open'
      : item.status !== 'accepted' ? 'proposed'
      : ['code', 'doc'].includes(item.origin) && !item.sources?.length ? 'pending'
      : evidence(item).some(row => ['missing', 'changed'].includes(row.state) &&
          (row.of === 'source' || (row.of === 'implementation' && item.origin === 'code'))) ? 'stale'
      : 'current';
    states.set(item.id, { state, ...(review && { reason: review.text }) });
  }
  for (const { type, label, from, to } of design.relations) {
    if (type !== 'relates') continue;
    if (label === '取代') states.set(to, { state: 'superseded', replacedBy: from });
    if (label === '冲突') conflicts.push([from, to]);
  }
  for (const item of design.objects) {
    if (item.type !== 'decision' || states.get(item.id).state !== 'current') continue;
    const key = item.parent + '\0' + item.body.question.normalize('NFKC').toLowerCase().replace(/[\s？?]/g, '');
    const answer = item.body.options[item.body.chosen].title;
    if (!questions.has(key)) questions.set(key, new Map());
    const group = questions.get(key);
    for (const [id, value] of group) if (answer !== value) conflicts.push([id, item.id]);
    group.set(item.id, answer);
  }
  for (const [a, b] of conflicts) {
    if (![a, b].every(id => ['current', 'conflict'].includes(states.get(id)?.state))) continue;
    for (const id of [a, b]) {
      const entry = states.get(id);
      entry.state = 'conflict';
      const other = id === a ? b : a;
      if (!(entry.conflicts ??= []).includes(other)) entry.conflicts.push(other);
    }
  }
  return states;
}
